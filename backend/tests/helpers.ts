import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { AddressInfo } from "node:net";
import { Server } from "node:http";
import request from "supertest";
import { createApp } from "../src/app";
import { connectDb, disconnectDb, seedCatalog } from "../src/db";
import fs from "node:fs";
import path from "node:path";

export const dishes: any[] = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../data/dishes.json"), "utf8"));
export const restaurants: any[] = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../data/restaurants.json"), "utf8")
);

export interface Ctx {
  app: ReturnType<typeof createApp>;
  server: Server;
  baseUrl: string;
}

export async function setup(): Promise<Ctx> {
  await connectDb();
  await seedCatalog();
  const app = createApp();
  const server = await new Promise<Server>((res) => {
    const s = app.listen(0, () => res(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { app, server, baseUrl };
}

export async function teardown(ctx: Ctx) {
  await new Promise((r) => ctx.server.close(r));
  await disconnectDb();
}

export async function evalToken(
  app: any,
  body: { diet: string; allergens?: string[]; city: string; budget?: number | null }
): Promise<string> {
  const res = await request(app).post("/api/eval/token").send({ allergens: [], ...body });
  if (res.status !== 200) throw new Error("eval token failed " + JSON.stringify(res.body));
  return res.body.token;
}

export async function mcpClient(baseUrl: string, token?: string) {
  const client = new Client({ name: "test", version: "1" });
  const transport = new StreamableHTTPClientTransport(new URL(baseUrl + "/mcp"), {
    requestInit: token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
  });
  await client.connect(transport);
  return client;
}

export async function call(client: Client, name: string, args: any = {}) {
  const r: any = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? "";
  return { isError: !!r.isError, data: r.structuredContent ?? JSON.parse(text), raw: r };
}

export const restById = (id: string) => restaurants.find((r) => r.id === id);
/** A safe, open-restaurant dish for a city that matches a predicate. */
export const findDish = (city: string, pred: (d: any) => boolean) =>
  dishes.find((d) => {
    const r = restById(d.restaurant_id);
    return r.city === city && r.is_open && pred(d);
  });
