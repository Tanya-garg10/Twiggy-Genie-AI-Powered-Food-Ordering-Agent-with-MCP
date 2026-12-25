import crypto from "node:crypto";
import { CITY_CENTERS, config } from "../config";
import { AppError } from "../lib/errors";
import { Cart, Confirmation, Conversation, Group, Order, Token, ToolLog, User } from "../models";
import { issueToken, publicUser } from "./auth";

export const PERSONAS = {
  veg_spicy: {
    label: "Aarav: spicy vegetarian, peanut allergy (Bengaluru)",
    profile: { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500, spice: 4, cuisines: ["South Indian", "Street Food"] },
    prompts: [
      "Order something spicy under ₹300 that arrives within 30 minutes. I'm vegetarian and allergic to peanuts.",
      "Mujhe 250 rupaye ke andar kuch spicy veg khana suggest karo",
      "Suggest a quick comfort meal for tonight",
      "Show me a dessert under ₹150",
    ],
  },
  jain_mumbai: {
    label: "Meera: Jain, mild food (Mumbai)",
    profile: { diet: "jain", allergens: [], city: "Mumbai", budget: 600, spice: 1, cuisines: ["North Indian"] },
    prompts: [
      "Get me a light Jain lunch under ₹400",
      "Something healthy for dinner, not spicy",
      "Build me a combo for 2 people under ₹600",
    ],
  },
  nonveg_hyderabad: {
    label: "Kabir: non-veg, shellfish allergy (Hyderabad)",
    profile: { diet: "nonveg", allergens: ["shellfish"], city: "Hyderabad", budget: 900, spice: 3, cuisines: ["Biryani"] },
    prompts: [
      "Chicken biryani for two",
      "I want prawn curry",
      "Something for a late-night craving under ₹300",
    ],
  },
} as const;
export type PersonaId = keyof typeof PERSONAS;

/** Creates an isolated demo account. It uses the same auth, MCP and safety paths as any user. */
export async function createDemoSession(persona: string) {
  if (!config.demoEnabled) throw new AppError("DISABLED", "Demo mode is disabled", 404);
  const p = PERSONAS[persona as PersonaId];
  if (!p) throw new AppError("VALIDATION_ERROR", `Unknown persona. Use one of: ${Object.keys(PERSONAS).join(", ")}`, 400);
  const id = crypto.randomBytes(6).toString("hex");
  const user: any = await User.create({
    email: `demo-${id}@demo.twiggy.local`,
    name: p.label.split(":")[0],
    isDemo: true,
    profile: {
      diet: p.profile.diet,
      allergens: [...p.profile.allergens],
      city: p.profile.city,
      budget: p.profile.budget,
      spice: p.profile.spice,
      cuisines: [...p.profile.cuisines],
      address: { label: "Home", text: `${p.profile.city} city centre`, ...cityCenter(p.profile.city) },
    },
  });
  const token = await issueToken(user._id, config.demoTtlHours, "demo");
  return { token, persona, sample_prompts: [...p.prompts], expires_in_hours: config.demoTtlHours, user: publicUser(user) };
}

const cityCenter = (c: string) => CITY_CENTERS[c];

/** Deletes demo accounts and all their data once they are older than the demo TTL. */
export async function cleanupDemo(now = new Date()) {
  const cutoff = new Date(now.getTime() - config.demoTtlHours * 3600_000);
  const users: any[] = await User.find({ isDemo: true, createdAt: { $lt: cutoff } }, { _id: 1 }).lean();
  if (!users.length) return 0;
  const ids = users.map((u) => u._id);
  await Promise.all([
    Cart.deleteMany({ userId: { $in: ids } }),
    Order.deleteMany({ userId: { $in: ids } }),
    Confirmation.deleteMany({ userId: { $in: ids } }),
    Conversation.deleteMany({ userId: { $in: ids } }),
    ToolLog.deleteMany({ userId: { $in: ids } }),
    Token.deleteMany({ userId: { $in: ids } }),
    Group.deleteMany({ ownerId: { $in: ids } }),
  ]);
  await User.deleteMany({ _id: { $in: ids } });
  return ids.length;
}

