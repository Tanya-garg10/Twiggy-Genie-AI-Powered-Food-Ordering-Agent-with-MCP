# Twiggy Genie: Architecture

## 1. System overview

```mermaid
flowchart LR
  subgraph Client
    UI[Next.js Genie web app]
    EXT[External MCP clients<br/>MCP Inspector, Claude Desktop]
  end
  subgraph Backend["Node.js / Express (one deployable)"]
    REST["REST API<br/>/api/auth /api/restaurants /api/cart /api/orders /api/eval/token"]
    AGENT["Genie agent<br/>POST /api/agent/chat (SSE)"]
    MCP["MCP server (Streamable HTTP)<br/>POST /mcp"]
    SVC["Service layer<br/>catalog · cart · orders · guardrails"]
    SIM[Order status simulator]
  end
  DB[(MongoDB)]
  GEM[Gemini API]

  UI -->|Bearer token| REST
  UI -->|SSE| AGENT
  EXT -->|Bearer token| MCP
  AGENT -->|function calling| GEM
  AGENT -->|MCP client, user's own token| MCP
  REST --> SVC
  MCP --> SVC
  SVC --> DB
  SIM --> DB
```

Key point: REST and MCP are thin adapters over the same service layer, so a rule enforced once (for example the allergen check) holds for the web app, the agent and any external assistant. The agent does not call the services directly. It calls `/mcp` through a real MCP client with the end user's bearer token, which is exactly the path an external assistant uses.

## 2. Repository layout

```
backend/
  data/                 official dataset (restaurants, dishes, intents)
  src/config.ts         env-driven settings
  src/models.ts         Mongoose schemas
  src/db.ts             connection + idempotent dataset import
  src/services/         auth, catalog (search/menu/ETA), cart, orders (+simulator), guardrails
  src/mcp/              MCP server, tool schemas (zod input + output)
  src/agent/            Gemini loop, MCP client, system prompt
  src/routes/           REST + agent SSE routes
  src/scripts/          eval.ts (evaluation), chat.ts (CLI)
  tests/                vitest: API, guardrails, MCP
frontend/               Next.js 16 + Tailwind 4
```

## 3. Database schema (MongoDB)

| Collection | Key fields | Notes |
|---|---|---|
| `users` | `email` (unique), `passwordHash`, `isEval`, `profile{diet, allergens[], city, budget, address{text,lat,lng}}` | Eval users have no password |
| `tokens` | `tokenHash` (SHA-256), `userId`, `expiresAt` (TTL index), `kind` | Opaque bearer tokens; only the hash is stored |
| `restaurants` | `_id` = `R001`…, name, city, cuisine, description, lat, lng, rating, open_hours, `is_open`, price_band | Imported unchanged |
| `dishes` | `_id` = `D0001`…, `restaurant_id`, name, veg_type, jain_friendly, spice_level 0-5, allergens[], price, prep_minutes, rating | Imported unchanged |
| `carts` | `userId` (unique), `restaurantId`, `items[{dishId, quantity}]` | Only ids and quantities are stored; prices are re-read from `dishes` |
| `confirmations` | `_id` = `CNF-<128-bit hex>`, `userId`, `cartFingerprint`, `total`, `highValue`, `expiresAt`, `usedAt`, `supersededAt`, `orderId` | Single-use, expiring |
| `orders` | `_id` = `ORD-…`, `userId`, item snapshots, totals, `etaMinutes`, `address`, `status`, `history[]`, `nextTransitionAt` | Snapshots keep history stable if the catalog changes |
| `conversations` | `userId`, Gemini `contents[]`, `previewedConfirmations[]`, `turn` | Used for multi-turn context and the confirmation gate |

## 4. REST API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | Account + bearer token |
| POST | `/api/eval/token` | Evaluation contract: fresh user from `{diet, allergens, city, budget}`, returns `{token}` |
| GET/PUT | `/api/me` | Profile, diet, allergens, budget, city, address |
| GET | `/api/restaurants` | Filters: `query, cuisine, max_price, min_rating, max_eta_minutes, min_spice, max_spice, sort_by` |
| GET | `/api/restaurants/:id`, `/api/restaurants/:id/menu` | Restaurant and menu (menu is filtered to the user's profile) |
| GET/POST | `/api/cart`, `/api/cart/items` | View/change cart |
| POST | `/api/orders/preview`, `/api/orders` | Preview then place (needs `confirmation_id`) |
| GET | `/api/orders`, `/api/orders/:id` | History and live tracking |
| POST | `/api/orders/:id/cancel` | Cancel while PLACED/ACCEPTED |
| POST | `/api/agent/chat` | Genie agent, Server-Sent Events |
| GET | `/health`, POST `/mcp` | Liveness, MCP endpoint |

Errors have one shape: `{ "error": { "code": "BUDGET_EXCEEDED", "message": "...", "details": {} } }`.

## 5. MCP workflow

Transport: Streamable HTTP at `POST /mcp`, stateless (a new `McpServer` and transport per request, all state in MongoDB). `GET /mcp` returns 405. Missing or invalid bearer tokens get HTTP 401 with `WWW-Authenticate`.

Tools (zod input and output schemas, output validated before it is returned):
`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

There is no `user_id` argument anywhere. Each request builds the server with the authenticated user in a closure, so a client cannot address another user's data. Tool failures return `isError: true` with a JSON `{error:{code,message}}`; a failure is never reported as success.

```mermaid
sequenceDiagram
  participant U as User
  participant G as Genie agent
  participant M as MCP /mcp
  participant S as Services + MongoDB
  U->>G: "spicy veg under ₹300, no peanuts"
  G->>M: search_restaurants(max_price, min_spice, max_eta_minutes)
  M->>S: filter by diet + allergens + open + city
  G->>M: add_to_cart(dish_id)
  M->>S: re-check allergen, diet, closed, budget
  G->>M: preview_order()
  M->>S: revalidate, create CNF id (expires)
  G-->>U: preview + question "confirm?"
  U->>G: "yes" (new turn)
  G->>M: place_order(confirmation_id)
  M->>S: id valid? unused? unexpired? cart unchanged? then atomic claim
  M-->>G: order PLACED
```

## 6. Security and guardrail decisions

| Requirement | Where it is enforced |
|---|---|
| Never serve allergen dishes | `guardrails.dishViolation`: used by search and menu (dishes hidden), add_to_cart (rejected), preview and place (revalidated). |
| Never violate diet | Same function. `veg` = veg only; `egg` = veg + egg; `jain` = veg and `jain_friendly`; `nonveg` = all. |
| Budget | `assertWithinBudget` at add_to_cart and preview/place. Effective budget = min(profile budget, optional `max_total` from the request); a request can only tighten, never loosen. |
| >₹2,000 needs more confirmation | Preview sets `requires_high_value_ack`. `place_order` returns `HIGH_VALUE_CONFIRMATION_REQUIRED` unless `high_value_ack=true`, and the agent runtime only allows that flag after a first attempt in an earlier turn, so it needs a second user message. |
| Closed restaurants | Checked at add_to_cart, preview and place (a restaurant that closes between preview and place is still rejected). |
| Confirmation IDs | 128-bit random, bound to user and cart fingerprint, expire (default 300 s), single use via atomic `findOneAndUpdate` on `usedAt: null`, superseded by a newer preview. Missing, unknown, expired, reused, superseded or stale (cart changed) ids are rejected with distinct codes. |
| No order without explicit user confirmation | Backend: `place_order` needs a valid `confirmation_id` from `preview_order`. Agent runtime: a `place_order` call is blocked unless that id was previewed in an earlier turn (`agent.ts: gate`). This does not depend on the prompt. |
| User isolation | No user id in any tool input. Every query filters on `userId`. Other users' orders return 404, not 403, to avoid leaking existence. |
| Prompt injection | Restaurant text is sanitised on output (`lib/text.ts`: instruction-like sentences are removed and `description_flagged` is set). The delivery address has no tool or API path from chat. The system prompt tells the model to treat tool output as data. Tool results are wrapped in a `note` saying so. |
| Input/output validation | zod on every REST body and MCP tool input; MCP outputs parsed with zod before return. |
| Secrets | Env vars only. Tokens stored as SHA-256 hashes. Passwords with bcrypt. `.env` is git-ignored. |
| Abuse | Helmet, rate limits on auth, eval-token and agent routes, 100 kB body limit, CORS allow-list for the REST API. |

## 7. ETA model

`ETA = max(prep_minutes of items) + ceil(distance_km / 25 km/h × 60) + 5 min handoff`, where distance is the haversine distance from the restaurant's `lat/lng` to the user's address (default: the city centre). Speed and handoff are configurable.

## 8. Order lifecycle

`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, plus `CANCELLED` (only from PLACED or ACCEPTED). The simulator advances an order every `SIM_STAGE_SECONDS`. It runs in two ways: a background ticker, and lazily whenever an order is read, so tracking is correct even if the ticker is down. Transitions use a compare-and-set on the current status, so a cancel and a tick cannot both win.

## 9. Trade-offs and known limits

- **Stateless MCP, no sessions.** Simple and horizontally scalable; no server-initiated notifications.
- **Opaque tokens, not JWT.** Revocable and checked in the database on each request, at the cost of one lookup.
- **Address is the city centre by default.** The dataset has no user addresses. Distance and ETA are straight-line estimates, not road routing.
- **Delivery fee is ₹0 by default** and there are no taxes, so totals equal item subtotals and match the intents' `max_total` checks. `DELIVERY_FEE` can change this.
- **Cross-city orders are rejected** (`NOT_DELIVERABLE`). A user whose profile city is Mumbai cannot order from a Bengaluru restaurant.
- **`is_open` only.** The dataset's `open_hours` strings are returned for display, but are not compared with the clock, because the dataset's own rule is "`is_open: false` must not take orders".
- **Injection filtering is heuristic.** It catches the patterns in the dataset and common variants, so it is defence in depth. The hard guarantees come from the backend having no tools that can be steered by text (no address tool, confirmation gate in code).
- **The confirmation gate proves a new user message arrived, not what it said.** A hostile user message is the user's own intent; a hostile restaurant description cannot create one.
- **No payments.** Placing an order records it only.
- **Single Gemini model, no response caching.** Cost per request is dominated by repeated tool-result tokens in history.


---

# v2 additions

## 10. New backend modules

| Module | Role |
|---|---|
| `services/safeorder.ts` | One report of every safety rule: diet, allergen, budget (+ high-value warning), restaurant availability, ETA, duplicate, confirmation state. Attached to `view_cart`, `add_to_cart` and `preview_order`. The same rules block the action; the report explains it |
| `services/guardrails.ts` | `dishViolation`: allergen metadata, **missing allergen array = unsafe** for users with allergies, name keyword hints (peanut, almond, prawn, egg, soy…), diet rules |
| `services/scoring.ts` | Rule-based dish scoring. Each point added is paired with a human reason, so `why[]` is the real explanation |
| `services/recommend.ts` | Recommendations by mood, substitutes, cheaper alternatives, price comparison, combo builder, discovery |
| `services/memory.ts` | Memory derived from the user's own orders and settings. Forget a dish, delete favourites, reset all (`memoryResetAt` hides earlier orders from memory without deleting them) |
| `services/insights.ts` | Budget Guardian: daily/weekly totals, alerts, spend by cuisine, cheaper swaps |
| `services/groups.ts` | Group ordering (see 13) |
| `services/demo.ts` | Isolated demo accounts, personas, cleanup |
| `services/toolLog.ts` | Persistent MCP call log |
| `lib/fingerprint.ts` | Hash of "what is being bought", used by confirmations and duplicate detection |

## 11. Database changes

| Collection | Change |
|---|---|
| `users` | `isDemo`, `favourites[]`, `forgottenDishes[]`, `memoryResetAt`, `profile.spice`, `profile.cuisines[]`, `profile.dailyBudget`, `profile.weeklyBudget` |
| `orders` | `cartFingerprint` (indexed), `restaurantCuisine`, `synthetic` (demo/eval orders, excluded from public "trending"). New indexes: `{userId, placedAt}`, `{userId, status}`, `{status, nextTransitionAt}` |
| `confirmations` | `allowDuplicate`; index `{userId, usedAt, supersededAt}` |
| `toollogs` (new) | `userId, requestId, tool, args, ok, errorCode, resultPreview, ms, at`. TTL 7 days |
| `groups` (new) | `_id` = 8-char code, `ownerId`, `city`, `restaurantId`, `participants[{pid, secretHash, name, diet, allergens}]`, `items[{dishId, quantity, pid, name}]`, TTL 24 h |
| `restaurants`, `dishes` | Indexes `{city, is_open}`, `{restaurant_id, price}` |

## 12. API additions (REST; the 8 MCP tool names are unchanged)

| Path | Purpose |
|---|---|
| `GET /api/recommendations?mood=&max_price=` | Ranked safe dishes with `why[]` |
| `GET /api/recommendations/combo?budget=&people=` | One-restaurant combo, 404 `NO_COMBO` if nothing fits |
| `GET /api/dishes/:id/alternatives?mode=budget\|substitute&max_spice=` | Cheaper or similar safe dishes |
| `GET /api/price-compare?q=` | Same dish across restaurants, cheapest first |
| `GET /api/discover` | Popular restaurants, trending dishes with an honest `trending_basis` |
| `GET /api/insights` | Budget Guardian |
| `GET/DELETE /api/memory`, `DELETE /api/memory/dishes/:id`, `PUT/DELETE /api/favourites/:id` | Memory controls |
| `GET /api/tool-logs` | The caller's own MCP call log |
| `GET /api/orders/stream` | SSE, event `orders`, pushes when any order status changes |
| `GET /api/demo/personas`, `POST /api/demo/session` | Demo mode |
| `POST /api/groups`, `GET /api/groups/:code`, `POST …/join`, `GET …/menu`, `POST …/items`, `POST …/checkout` | Group ordering |

MCP tool inputs gained **optional** fields only (`veg`, `mood`, `similar_to`, `sort_by=recommended` on search; `max_eta_minutes`, `allow_duplicate` on preview), so existing clients keep working.

## 13. Group ordering design

```mermaid
sequenceDiagram
  participant H as Host (account)
  participant F as Friend (no account)
  participant API as Backend
  H->>API: POST /api/groups (restaurant)
  H-->>F: share link /group/CODE
  F->>API: join {name, diet, allergens}
  API-->>F: participant id + secret (hash stored)
  F->>API: add item (header x-participant)
  API->>API: validate against the FRIEND's diet/allergens, open, city
  H->>API: checkout
  API->>API: re-validate each item against the HOST's rules + budget
  API-->>H: items copied to host's normal cart + rejected list
  H->>API: preview_order, then place_order (normal flow, normal confirmation)
```

Group checkout never places an order. It only fills the host's cart; the standard preview and confirmation then apply. Friends' allergies are never returned by any endpoint.

## 14. Agent changes

- The prompt now includes mood handling, `similar_to` substitution, duplicate handling, quantity edits and a **memory block** built from the user's real orders and settings (`memoryForPrompt`).
- New SSE events: `retry` (provider rate limit, with the wait), `decision` (a deterministic summary built from the tool trace, no extra model call), `fallback` (keyword matches when the provider fails).
- If the provider fails after retries, the agent returns keyword results (`fallbackParams` extracts only explicit numbers and obvious words with regexes), an explicit `AI_UNAVAILABLE` error, and orders nothing. A failed turn does not store partial model history, but earlier previews stay known to the confirmation gate.
- The confirmation gate is unchanged and still enforced in code (`agent.ts: gate`).

## 15. Security decisions added

| Concern | Decision |
|---|---|
| Missing allergen data | Treated as unsafe when the user has allergies. Limit: the dataset cannot tell "none" from "unknown" |
| Duplicate orders | Fingerprint + 60 s window on active orders; cancelled orders do not count; explicit `allow_duplicate` override |
| Confirmation reuse | Always rejected; the error carries the original `order_id` so a retrying client recovers without a second order. Atomic claim handles concurrent double submits |
| Demo accounts | `isDemo` users: separate email domain, token kind `demo`, orders flagged `synthetic`, automatic deletion of the user and all their data after the TTL. Same safety path, no special permissions |
| Group participants | Random secret per participant, stored hashed, compared per request; rate-limited public endpoints; allergies never exposed; host-only checkout |
| Tool logs | Per-user, inputs and a truncated output preview only, 7-day TTL. Tokens are never logged |
| Voice | Browser-only speech recognition; only the resulting text reaches the server, through the normal chat path |
| SSE | Authenticated with the bearer header (fetch streaming); per-connection DB polling every 2 s, capped at 30 min |

## 16. Trade-offs added

- **Recommendations are rules, not ML.** Transparent and testable, but not learned. With few orders the memory signal is weak.
- **Trending** uses real orders from the last 7 days across non-demo, non-eval users; with fewer than 3 such dishes it falls back to "top rated" and says so.
- **SSE polls the database per connection.** Fine at demo scale; a change stream or pub/sub would replace it at scale.
- **Reused confirmation is an error, not an idempotent replay**, to satisfy the contract that reused ids are rejected.
- **Budget Guardian limits only alert.** Only the per-order budget is enforced, to avoid surprising failures in hidden tests.
- **The scripted-model agent tests** verify our loop and gate, not Gemini's judgement.
