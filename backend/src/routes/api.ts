import { NextFunction, Request, Response, Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { config } from "../config";
import { AppError } from "../lib/errors";
import { Order, Restaurant } from "../models";
import {
  authenticate,
  bearerFrom,
  createEvalUser,
  evalTokenInput,
  login,
  profileInput,
  publicUser,
  register,
  registerInput,
  updateProfile,
} from "../services/auth";
import { addToCart, viewCart } from "../services/cart";
import { getMenu, publicRestaurant, searchRestaurants } from "../services/catalog";
import { cleanupDemo, createDemoSession, PERSONAS } from "../services/demo";
import { addGroupItem, checkoutGroup, createGroup, groupLink, groupMenu, groupView, joinGroup } from "../services/groups";
import { getInsights } from "../services/insights";
import { forgetDish, getMemory, resetMemory, toggleFavourite } from "../services/memory";
import { alternatives, buildCombo, discover, priceCompare, recommend } from "../services/recommend";
import { MOODS } from "../services/scoring";
import { DIETS } from "../models";
import { normalizeDiet } from "../lib/text";
import { listToolLogs } from "../services/toolLog";
import { advanceOrder, publicOrder, cancelOrder, listOrders, placeOrder, previewOrder, trackOrder } from "../services/orders";

export interface AuthedRequest extends Request {
  user?: any;
}

export const wrap =
  (fn: (req: AuthedRequest, res: Response) => Promise<unknown>) =>
    (req: Request, res: Response, next: NextFunction) =>
      fn(req as AuthedRequest, res).catch(next);

const authed = (fn: (req: AuthedRequest, res: Response) => Promise<unknown>) => [
  (req: Request, res: Response, next: NextFunction) =>
    authenticate(bearerFrom(req.header("authorization")))
      .then((u) => {
        (req as AuthedRequest).user = u;
        next();
      })
      .catch(next),
  wrap(fn),
];

const parse = <T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> => {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new AppError("VALIDATION_ERROR", r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "), 400);
  }
  return r.data;
};

export function apiRouter(): Router {
  const r = Router();
  const authLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false });
  const evalLimiter = rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false });

  r.post(
    "/auth/register",
    authLimiter,
    wrap(async (req, res) => {
      res.status(201).json(await register(parse(registerInput, req.body)));
    })
  );
  r.post(
    "/auth/login",
    authLimiter,
    wrap(async (req, res) => {
      const b = parse(z.object({ email: z.string().email(), password: z.string().min(1) }), req.body);
      res.json(await login(b.email, b.password));
    })
  );

  // Required evaluation contract: fresh isolated user + bearer token usable on /mcp.
  r.post(
    "/eval/token",
    evalLimiter,
    wrap(async (req, res) => {
      if (!config.evalTokenEnabled) throw new AppError("DISABLED", "Eval tokens are disabled", 404);
      const b = parse(evalTokenInput, req.body);
      res.json({ token: await createEvalUser(b) });
    })
  );

  r.get("/me", ...authed(async (req, res) => void res.json({ user: publicUser(req.user) })));
  r.put(
    "/me",
    ...authed(async (req, res) => {
      const body = parse(profileInput.extend({ name: z.string().min(1).max(60).optional() }), req.body);
      res.json({ user: await updateProfile(req.user, body) });
    })
  );

  r.get(
    "/restaurants",
    ...authed(async (req, res) => {
      const q = req.query;
      const n = (v: unknown) => (v === undefined || v === "" ? undefined : Number(v));
      const params = parse(
        z.object({
          query: z.string().max(100).optional(),
          city: z.string().max(40).optional(),
          cuisine: z.string().max(40).optional(),
          max_price: z.number().positive().optional(),
          min_rating: z.number().min(0).max(5).optional(),
          max_eta_minutes: z.number().positive().optional(),
          min_spice: z.number().int().min(0).max(5).optional(),
          max_spice: z.number().int().min(0).max(5).optional(),
          sort_by: z.enum(["relevance", "rating", "eta", "price", "recommended"]).optional(),
          mood: z.enum(["comfort", "healthy", "celebration", "late_night", "quick"]).optional(),
          similar_to: z.string().max(20).optional(),
          veg: z.boolean().optional(),
          limit: z.number().int().min(1).max(50).optional(),
        }),
        {
          query: q.query,
          city: q.city,
          cuisine: q.cuisine,
          max_price: n(q.max_price),
          min_rating: n(q.min_rating),
          max_eta_minutes: n(q.max_eta_minutes),
          min_spice: n(q.min_spice),
          max_spice: n(q.max_spice),
          sort_by: q.sort_by,
          mood: q.mood || undefined,
          similar_to: q.similar_to || undefined,
          veg: q.veg === undefined ? undefined : q.veg === "true",
          limit: n(q.limit),
        }
      );
      res.json(await searchRestaurants(req.user, params));
    })
  );
  r.get(
    "/restaurants/:id",
    ...authed(async (req, res) => {
      const rest: any = await Restaurant.findById(req.params.id).lean();
      if (!rest) throw new AppError("RESTAURANT_NOT_FOUND", "Restaurant not found", 404);
      res.json({ restaurant: publicRestaurant(rest, req.user) });
    })
  );
  r.get("/restaurants/:id/menu", ...authed(async (req, res) => void res.json(await getMenu(req.user, req.params.id))));

  // ---- demo mode: isolated accounts for judges (same auth, MCP and safety paths) ----
  const publicLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });
  r.get("/demo/personas", wrap(async (_req, res) => void res.json({
    enabled: config.demoEnabled,
    personas: Object.entries(PERSONAS).map(([id, p]) => ({ id, label: p.label, profile: p.profile, sample_prompts: p.prompts })),
  })));
  r.post("/demo/session", authLimiter, wrap(async (req, res) => {
    const b = parse(z.object({ persona: z.string().max(40).default("veg_spicy") }), req.body ?? {});
    res.status(201).json(await createDemoSession(b.persona));
  }));

  // ---- group ordering (separate from the single-user flow) ----
  const pHeader = (req: AuthedRequest) => req.header("x-participant");
  r.post("/groups", ...authed(async (req, res) => {
    const b = parse(z.object({ restaurant_id: z.string().max(20).optional() }), req.body ?? {});
    const c = await createGroup(req.user, b.restaurant_id);
    res.status(201).json({ ...(await groupView(c)), share_path: groupLink(c) });
  }));
  r.get("/groups/:code", publicLimiter, wrap(async (req, res) => void res.json(await groupView(req.params.code))));
  r.post("/groups/:code/join", publicLimiter, wrap(async (req, res) => {
    const b = parse(z.object({ name: z.string().min(1).max(40), diet: z.preprocess(normalizeDiet, z.enum(DIETS)), allergens: z.array(z.string().max(40)).max(20).optional() }), req.body);
    res.status(201).json(await joinGroup(req.params.code, b as any));
  }));
  r.get("/groups/:code/menu", publicLimiter, wrap(async (req, res) => void res.json(await groupMenu(req.params.code, pHeader(req)))));
  r.post("/groups/:code/items", publicLimiter, wrap(async (req, res) => {
    const b = parse(z.object({ dish_id: z.string().min(1).max(20), quantity: z.number().int().min(0).max(25) }), req.body);
    res.json(await addGroupItem(req.params.code, pHeader(req), b));
  }));
  r.post("/groups/:code/checkout", ...authed(async (req, res) => void res.json(await checkoutGroup(req.user, req.params.code))));

  // ---- live order updates over Server-Sent Events ----
  r.get("/orders/stream", ...authed(async (req, res) => {
    res.status(200).set({ "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.flushHeaders();
    let last = "";
    let closed = false;
    req.on("close", () => (closed = true));
    const started = Date.now();
    const push = async () => {
      const orders: any[] = await Order.find({ userId: req.user._id }).sort({ placedAt: -1 }).limit(20);
      const fresh = (await Promise.all(orders.map((o) => advanceOrder(o)))).map(publicOrder);
      const snap = JSON.stringify(fresh.map((o) => [o.order_id, o.status]));
      if (snap !== last) {
        last = snap;
        res.write(`event: orders\ndata: ${JSON.stringify({ orders: fresh })}\n\n`);
      } else res.write(": keep-alive\n\n");
    };
    while (!closed && Date.now() - started < 30 * 60_000) {
      try { await push(); } catch { break; }
      await new Promise((r) => setTimeout(r, 2000));
    }
    res.end();
  }));

  const moodQ = z.enum(MOODS).optional();
  const numQ = (v: unknown) => (v === undefined || v === "" ? undefined : Number(v));

  r.get(
    "/recommendations",
    ...authed(async (req, res) => {
      const q = parse(z.object({ mood: moodQ, max_price: z.number().positive().optional(), limit: z.number().int().min(1).max(20).optional() }), {
        mood: req.query.mood || undefined, max_price: numQ(req.query.max_price), limit: numQ(req.query.limit),
      });
      res.json(await recommend(req.user, q));
    })
  );
  r.get(
    "/recommendations/combo",
    ...authed(async (req, res) => {
      const q = parse(z.object({ budget: z.number().positive().optional(), people: z.number().int().min(1).max(10).optional(), mood: moodQ }), {
        budget: numQ(req.query.budget), people: numQ(req.query.people), mood: req.query.mood || undefined,
      });
      res.json(await buildCombo(req.user, q));
    })
  );
  r.get(
    "/dishes/:id/alternatives",
    ...authed(async (req, res) => {
      const q = parse(z.object({ mode: z.enum(["budget", "substitute"]).default("substitute"), max_spice: z.number().int().min(0).max(5).optional(), max_price: z.number().positive().optional() }), {
        mode: req.query.mode || undefined, max_spice: numQ(req.query.max_spice), max_price: numQ(req.query.max_price),
      });
      res.json(await alternatives(req.user, req.params.id, q.mode, q));
    })
  );
  r.get("/price-compare", ...authed(async (req, res) => void res.json(await priceCompare(req.user, String(req.query.q ?? "")))));
  r.get("/discover", ...authed(async (req, res) => void res.json(await discover(req.user))));
  r.get("/insights", ...authed(async (req, res) => void res.json(await getInsights(req.user))));

  r.get("/memory", ...authed(async (req, res) => void res.json(await getMemory(req.user))));
  r.delete("/memory", ...authed(async (req, res) => { await resetMemory(req.user); res.json(await getMemory(req.user)); }));
  r.delete("/memory/dishes/:id", ...authed(async (req, res) => { await forgetDish(req.user, req.params.id); res.json(await getMemory(req.user)); }));
  r.put("/favourites/:id", ...authed(async (req, res) => {
    const ok = await toggleFavourite(req.user, req.params.id, true);
    if (!ok) throw new AppError("DISH_NOT_FOUND", "Dish not found", 404);
    res.json({ favourites: ok });
  }));
  r.delete("/favourites/:id", ...authed(async (req, res) => void res.json({ favourites: (await toggleFavourite(req.user, req.params.id, false)) ?? [] })));

  r.get("/tool-logs", ...authed(async (req, res) => void res.json({ logs: await listToolLogs(req.user, Number(req.query.limit) || 50) })));

  r.get("/cart", ...authed(async (req, res) => void res.json(await viewCart(req.user))));
  r.post(
    "/cart/items",
    ...authed(async (req, res) => {
      const b = parse(
        z.object({
          dish_id: z.string().min(1).max(20),
          quantity: z.number().int().min(0).max(25).default(1),
          mode: z.enum(["add", "set"]).optional(),
          replace_cart: z.boolean().optional(),
        }),
        req.body
      );
      res.json(await addToCart(req.user, b));
    })
  );

  r.post(
    "/orders/preview",
    ...authed(async (req, res) => {
      const b = parse(z.object({ max_total: z.number().positive().optional(), max_eta_minutes: z.number().positive().optional(), allow_duplicate: z.boolean().optional() }), req.body ?? {});
      res.json(await previewOrder(req.user, b));
    })
  );
  r.post(
    "/orders",
    ...authed(async (req, res) => {
      const b = parse(
        z.object({ confirmation_id: z.string().max(80).optional(), high_value_ack: z.boolean().optional() }),
        req.body ?? {}
      );
      res.status(201).json(await placeOrder(req.user, b));
    })
  );
  r.get("/orders", ...authed(async (req, res) => void res.json({ orders: await listOrders(req.user) })));
  r.get("/orders/:id", ...authed(async (req, res) => void res.json(await trackOrder(req.user, req.params.id))));
  r.post("/orders/:id/cancel", ...authed(async (req, res) => void res.json(await cancelOrder(req.user, req.params.id))));

  return r;
}

export { authed, parse };







