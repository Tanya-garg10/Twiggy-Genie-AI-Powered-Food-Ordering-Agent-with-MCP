import type { Cart, Discover, Dish, GroupView, Insights, Memory, Order, Persona, Preview, Profile, RecoDish, Restaurant, SearchRestaurant, ToolLogRow, User } from "./types";

export const API = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");
const KEY = "tg_token";

export const getToken = () => (typeof window === "undefined" ? null : localStorage.getItem(KEY));
export const setToken = (t: string | null) => (t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY));

export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number) {
    super(message);
  }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(API + path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(body?.error?.code ?? "ERROR", body?.error?.message ?? "Request failed", res.status);
  }
  return body as T;
}

const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => v !== undefined && v !== "" && v !== null && p.set(k, String(v)));
  const s = p.toString();
  return s ? `?${s}` : "";
};

export const api = {
  register: (b: { email: string; password: string; name?: string; profile?: Partial<Profile> & { address_text?: string } }) =>
    req<{ token: string; user: User }>("/api/auth/register", { method: "POST", body: JSON.stringify(b) }),
  login: (email: string, password: string) =>
    req<{ token: string; user: User }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  me: () => req<{ user: User }>("/api/me"),
  updateMe: (b: Record<string, unknown>) => req<{ user: User }>("/api/me", { method: "PUT", body: JSON.stringify(b) }),
  search: (p: Record<string, unknown>) =>
    req<{ city: string; total_matches: number; restaurants: SearchRestaurant[] }>(`/api/restaurants${qs(p)}`),
  menu: (id: string) =>
    req<{ restaurant: Restaurant; deliverable: boolean; dishes: Dish[]; hidden_for_your_profile: number }>(
      `/api/restaurants/${id}/menu`
    ),
  cart: () => req<Cart>("/api/cart"),
  addToCart: (b: { dish_id: string; quantity: number; mode?: "add" | "set"; replace_cart?: boolean }) =>
    req<Cart>("/api/cart/items", { method: "POST", body: JSON.stringify(b) }),
  orders: () => req<{ orders: Order[] }>("/api/orders"),
  cancel: (id: string) => req<Order>(`/api/orders/${id}/cancel`, { method: "POST" }),
  preview: (b: { allow_duplicate?: boolean } = {}) => req<Preview>("/api/orders/preview", { method: "POST", body: JSON.stringify(b) }),
  placeOrder: (confirmation_id: string, high_value_ack?: boolean) =>
    req<Order>("/api/orders", { method: "POST", body: JSON.stringify({ confirmation_id, high_value_ack }) }),
  personas: () => req<{ enabled: boolean; personas: Persona[] }>("/api/demo/personas"),
  demoSession: (persona: string) =>
    req<{ token: string; user: User; sample_prompts: string[] }>("/api/demo/session", { method: "POST", body: JSON.stringify({ persona }) }),
  discover: () => req<Discover>("/api/discover"),
  recommend: (p: Record<string, unknown>) =>
    req<{ mood: string | null; recommendations: RecoDish[] }>(`/api/recommendations${qs(p)}`),
  combo: (p: Record<string, unknown>) => req<any>(`/api/recommendations/combo${qs(p)}`),
  alternatives: (id: string, mode: "budget" | "substitute", p: Record<string, unknown> = {}) =>
    req<{ reference: RecoDish; alternatives: (RecoDish & { why: string[] })[] }>(`/api/dishes/${id}/alternatives${qs({ mode, ...p })}`),
  priceCompare: (q: string) => req<{ results: (RecoDish & { extra_vs_cheapest: number })[] }>(`/api/price-compare${qs({ q })}`),
  insights: () => req<Insights>("/api/insights"),
  memory: () => req<Memory>("/api/memory"),
  resetMemory: () => req<Memory>("/api/memory", { method: "DELETE" }),
  forgetDish: (id: string) => req<Memory>(`/api/memory/dishes/${id}`, { method: "DELETE" }),
  favourite: (id: string, on: boolean) => req<{ favourites: string[] }>(`/api/favourites/${id}`, { method: on ? "PUT" : "DELETE" }),
  toolLogs: (limit = 60) => req<{ logs: ToolLogRow[] }>(`/api/tool-logs${qs({ limit })}`),
  createGroup: (restaurant_id?: string) => req<GroupView>("/api/groups", { method: "POST", body: JSON.stringify({ restaurant_id }) }),
  groupCheckout: (code: string) => req<{ added: any[]; rejected: { dish_id: string; code: string; reason: string }[]; next: string }>(`/api/groups/${code}/checkout`, { method: "POST" }),
};

/** Public group endpoints: no account needed, participants authenticate with their own secret. */
export const groupApi = {
  view: (code: string) => req<GroupView>(`/api/groups/${code}`),
  join: (code: string, b: { name: string; diet: string; allergens: string[] }) =>
    req<{ participant_id: string; participant_secret: string }>(`/api/groups/${code}/join`, { method: "POST", body: JSON.stringify(b) }),
  menu: (code: string, participant: string) =>
    req<{ restaurant: Restaurant; dishes: Dish[]; hidden_for_your_profile: number }>(`/api/groups/${code}/menu`, { headers: { "x-participant": participant } }),
  setItem: (code: string, participant: string, dish_id: string, quantity: number) =>
    req<GroupView>(`/api/groups/${code}/items`, { method: "POST", headers: { "x-participant": participant }, body: JSON.stringify({ dish_id, quantity }) }),
};

/** Live order updates (SSE over fetch so the Authorization header can be sent). Returns a stop function. */
export function streamOrders(onOrders: (o: Order[]) => void, onError: () => void): () => void {
  const ctrl = new AbortController();
  (async () => {
    try {
      const res = await fetch(`${API}/api/orders/stream`, { headers: { Authorization: `Bearer ${getToken()}` }, signal: ctrl.signal });
      if (!res.ok || !res.body) throw new Error("stream");
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (; ;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (/^event: orders/m.test(block) && data) onOrders(JSON.parse(data).orders);
        }
      }
      if (!ctrl.signal.aborted) onError();
    } catch {
      if (!ctrl.signal.aborted) onError();
    }
  })();
  return () => ctrl.abort();
}

export type ChatEvent =
  | { type: "conversation"; conversation_id: string }
  | { type: "text"; delta: string }
  | { type: "tool_call"; id: string; name: string; args: any }
  | { type: "tool_result"; id: string; name: string; ok: boolean; result: any; ms: number }
  | { type: "usage"; input_tokens: number; output_tokens: number; cost_usd: number }
  | { type: "retry"; attempt: number; wait_seconds: number; reason: string }
  | { type: "decision"; summary: string[] }
  | { type: "fallback"; reason: string; results: { restaurants: SearchRestaurant[] } }
  | { type: "done" }
  | { type: "error"; message: string };

/** POST + SSE stream (EventSource cannot send a body or an Authorization header). */
export async function streamChat(
  message: string,
  conversationId: string | undefined,
  onEvent: (e: ChatEvent) => void,
  signal?: AbortSignal
) {
  const res = await fetch(`${API}/api/agent/chat`, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ message, conversation_id: conversationId }),
  });
  if (!res.ok || !res.body) {
    const b = await res.json().catch(() => ({}));
    throw new ApiError(b?.error?.code ?? "ERROR", b?.error?.message ?? "Chat failed", res.status);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (; ;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const line = buf.slice(0, i).replace(/^data: /, "");
      buf = buf.slice(i + 2);
      try {
        onEvent(JSON.parse(line));
      } catch {
        /* ignore malformed frame */
      }
    }
  }
}

