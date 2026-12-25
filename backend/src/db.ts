import mongoose from "mongoose";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config";
import { Dish, Restaurant, User } from "./models";
import { register } from "./services/auth";

let memoryServer: { stop: () => Promise<boolean> } | null = null;

export async function connectDb(uri?: string): Promise<string> {
  let target = uri || config.mongoUri;
  if (!target) {
    if (!config.allowMemoryDb) throw new Error("MONGODB_URI is required");
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    const m = await MongoMemoryServer.create();
    memoryServer = m;
    target = m.getUri();
    console.warn("[db] MONGODB_URI not set: using an in-memory MongoDB (data is lost on restart).");
  }
  await mongoose.connect(target, { dbName: process.env.MONGODB_DB || "twiggy_genie" });
  return target;
}

export async function disconnectDb() {
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
  memoryServer = null;
}

/** Import the official dataset. Idempotent: re-running upserts by id. */
export async function seedCatalog(dir = config.dataDir) {
  const restaurants = JSON.parse(fs.readFileSync(path.join(dir, "restaurants.json"), "utf8"));
  const dishes = JSON.parse(fs.readFileSync(path.join(dir, "dishes.json"), "utf8"));
  await Restaurant.bulkWrite(
    restaurants.map((r: any) => ({
      replaceOne: { filter: { _id: r.id }, replacement: { _id: r.id, ...stripId(r) }, upsert: true },
    }))
  );
  await Dish.bulkWrite(
    dishes.map((d: any) => ({
      replaceOne: { filter: { _id: d.id }, replacement: { _id: d.id, ...stripId(d) }, upsert: true },
    }))
  );
  return { restaurants: restaurants.length, dishes: dishes.length };
}

const stripId = ({ id, ...rest }: any) => rest;

/** Creates the documented demo account (a real user document) if it does not exist. */
export async function ensureDemoUser() {
  const email = process.env.DEMO_EMAIL || "demo@twiggy.dev";
  if (await User.findOne({ email })) return;
  await register({
    email,
    password: process.env.DEMO_PASSWORD || "Genie@12345",
    name: "Demo Foodie",
    profile: { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 1500 },
  });
  console.log(`[seed] demo user ${email} created`);
}

export async function ensureSeeded() {
  const [r, d] = await Promise.all([Restaurant.estimatedDocumentCount(), Dish.estimatedDocumentCount()]);
  if (r < 120 || d < 3000) {
    const res = await seedCatalog();
    console.log(`[seed] imported ${res.restaurants} restaurants, ${res.dishes} dishes`);
  }
}

