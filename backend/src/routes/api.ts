import { NextFunction, Request, Response, Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { config } from "../config";
import { AppError } from "../lib/errors";
import { Restaurant } from "../models";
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
import { cancelOrder, listOrders, placeOrder, previewOrder, trackOrder } from "../services/orders";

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
          sort_by: z.enum(["relevance", "rating", "eta", "price"]).optional(),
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
      const b = parse(z.object({ max_total: z.number().positive().optional() }), req.body ?? {});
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


