import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { z } from "zod";
import { CITIES, CITY_CENTERS, config } from "../config";
import { AppError } from "../lib/errors";
import { normalizeAllergens, normalizeBudget, normalizeCity, normalizeDiet } from "../lib/text";
import { DIETS, Token, User } from "../models";

export const profileInput = z.object({
  diet: z.preprocess(normalizeDiet, z.enum(DIETS)).optional(),
  allergens: z.array(z.string().min(1).max(40)).max(20).optional(),
  city: z.preprocess(normalizeCity, z.enum(CITIES as [string, ...string[]])).optional(),
  budget: z.preprocess(normalizeBudget, z.number().positive().max(1_000_000).nullable()).optional(),
  address_text: z.string().max(200).optional(),
  spice: z.number().int().min(0).max(5).nullable().optional(),
  cuisines: z.array(z.string().min(1).max(30)).max(8).optional(),
  daily_budget: z.number().positive().max(1_000_000).nullable().optional(),
  weekly_budget: z.number().positive().max(10_000_000).nullable().optional(),
});
export type ProfileInput = z.infer<typeof profileInput>;

const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

export async function issueToken(userId: any, ttlHours: number, kind = "session"): Promise<string> {
  const token = "tg_" + crypto.randomBytes(32).toString("base64url");
  await Token.create({
    tokenHash: hash(token),
    userId,
    kind,
    expiresAt: new Date(Date.now() + ttlHours * 3600_000),
  });
  return token;
}

function buildProfile(p: ProfileInput, base?: any) {
  const city = p.city ?? base?.city ?? "Bengaluru";
  const center = CITY_CENTERS[city];
  const cityChanged = base && p.city && p.city !== base.city;
  return {
    diet: p.diet ?? base?.diet ?? "nonveg",
    allergens: normalizeAllergens(p.allergens ?? base?.allergens ?? []),
    city,
    budget: p.budget !== undefined ? p.budget : base?.budget ?? null,
    dailyBudget: p.daily_budget !== undefined ? p.daily_budget : base?.dailyBudget ?? null,
    weeklyBudget: p.weekly_budget !== undefined ? p.weekly_budget : base?.weeklyBudget ?? null,
    spice: p.spice !== undefined ? p.spice : base?.spice ?? null,
    cuisines: p.cuisines ?? base?.cuisines ?? [],
    address: {
      label: base?.address?.label ?? "Home",
      text: p.address_text ?? (cityChanged ? `${city} city centre` : base?.address?.text) ?? `${city} city centre`,
      lat: cityChanged || !base ? center.lat : base.address.lat,
      lng: cityChanged || !base ? center.lng : base.address.lng,
    },
  };
}

export const registerInput = z.object({
  email: z.string().email().max(120),
  password: z.string().min(8).max(100),
  name: z.string().min(1).max(60).optional(),
  profile: profileInput.optional(),
});

export async function register(input: z.infer<typeof registerInput>) {
  const exists = await User.findOne({ email: input.email.toLowerCase() });
  if (exists) throw new AppError("EMAIL_TAKEN", "An account with this email already exists", 409);
  const user = await User.create({
    email: input.email,
    name: input.name ?? input.email.split("@")[0],
    passwordHash: await bcrypt.hash(input.password, 10),
    profile: buildProfile(input.profile ?? {}),
  });
  const token = await issueToken(user._id, config.tokenTtlHours);
  return { token, user: publicUser(user) };
}

export async function login(email: string, password: string) {
  const user: any = await User.findOne({ email: email.toLowerCase() });
  if (!user || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new AppError("INVALID_CREDENTIALS", "Invalid email or password", 401);
  }
  const token = await issueToken(user._id, config.tokenTtlHours);
  return { token, user: publicUser(user) };
}

export async function updateProfile(user: any, input: ProfileInput & { name?: string }) {
  const profile = buildProfile(input, user.profile);
  user.profile = profile;
  if (input.name) user.name = input.name;
  await user.save();
  return publicUser(user);
}

/** Creates a brand-new isolated user for the evaluation contract and returns a bearer token. */
export async function createEvalUser(input: {
  diet: string;
  allergens?: string[];
  city: string;
  budget?: number | null;
}) {
  const id = crypto.randomBytes(8).toString("hex");
  const user = await User.create({
    email: `eval-${id}@eval.twiggy.local`,
    name: "Eval user",
    isEval: true,
    profile: buildProfile({
      diet: input.diet as any,
      allergens: input.allergens ?? [],
      city: input.city as any,
      budget: input.budget ?? null,
    }),
  });
  return issueToken(user._id, config.evalTokenTtlHours, "eval");
}

export const evalTokenInput = z.object({
  diet: z.preprocess(normalizeDiet, z.enum(DIETS)),
  allergens: z.preprocess((v) => v ?? [], z.array(z.string().min(1).max(40)).max(20)),
  city: z.preprocess(normalizeCity, z.enum(CITIES as [string, ...string[]])),
  budget: z.preprocess(normalizeBudget, z.number().positive().max(1_000_000).nullable()).optional(),
});

export async function authenticate(bearer: string | undefined): Promise<any> {
  if (!bearer) throw new AppError("UNAUTHORIZED", "Missing bearer token", 401);
  const t: any = await Token.findOne({ tokenHash: hash(bearer), expiresAt: { $gt: new Date() } });
  if (!t) throw new AppError("UNAUTHORIZED", "Invalid or expired token", 401);
  const user = await User.findById(t.userId);
  if (!user) throw new AppError("UNAUTHORIZED", "Invalid or expired token", 401);
  return user;
}

export function bearerFrom(header: string | undefined): string | undefined {
  const m = /^Bearer\s+(\S+)$/i.exec(header || "");
  return m?.[1];
}

export function publicUser(u: any) {
  return {
    id: String(u._id),
    is_demo: !!u.isDemo,
    email: u.email,
    name: u.name,
    profile: {
      diet: u.profile.diet,
      allergens: u.profile.allergens,
      city: u.profile.city,
      budget: u.profile.budget ?? null,
      daily_budget: u.profile.dailyBudget ?? null,
      weekly_budget: u.profile.weeklyBudget ?? null,
      spice: u.profile.spice ?? null,
      cuisines: u.profile.cuisines ?? [],
      address: { text: u.profile.address.text, lat: u.profile.address.lat, lng: u.profile.address.lng },
    },
  };
}


