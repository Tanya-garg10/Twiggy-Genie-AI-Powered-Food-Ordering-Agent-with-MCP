# Twiggy Genie: AI-powered food ordering with MCP

*Order smarter. Eat better. Powered by AI.*

Twiggy Genie lets a user order food in plain language (English or Hinglish). A Gemini agent finds dishes, applies diet, allergen, budget and ETA limits, fills the cart, shows a preview, and places the order only after the user confirms. The agent uses the same remote MCP server that external assistants (MCP Inspector, Claude Desktop, Cursor) connect to.

Built for India AI Open, Round 2. The official dataset is in `twiggy_genie_v1/` (a copy is in `backend/data/`).

```
backend/      Express + MongoDB commerce API, MCP server at /mcp, Gemini agent, tests, eval
frontend/     Next.js 16 + Tailwind 4 web app
ARCHITECTURE.md   diagram, schema, API, MCP workflow, security decisions, trade-offs
AI_USAGE_LOG.md   AI usage log: how AI was used to build this, and what had to be corrected
```

## Honest status at a glance

| Verified by automated tests (77 backend tests, all passing) | Verified by looking at it (headless Edge screenshots, real servers) | **Not verified** |
|---|---|---|
| REST API, MCP server and all 8 tools, guardrails, the 15 red-team scenarios, SafeOrder, duplicate prevention, memory, recommendations, demo mode, group ordering, order SSE stream, tool logs, and the agent loop **with a scripted stand-in for Gemini** | Login and demo entry, Home, Explore, Cart with SafeOrder panel, Orders with live simulator updates over SSE, Profile, Budget, MCP Trace, group page, mobile layouts, and the "AI unavailable" fallback in the chat | Real Gemini conversations in the new version (the free-tier daily quota was exhausted), Hinglish and voice end to end, the preview modal and group join flow in a browser, the live deployment |

The previous real-Gemini evaluation numbers are below. They were **not** re-run after the v2 changes, so treat them as the baseline, not as a measurement of the current agent.

## Feature status

Legend: **Done** = implemented and covered by tests or visually checked. **Partial** = works with a stated limit. **Not done**.

### Mandatory (hackathon M1 to M6)

| Item | Status | Notes |
|---|---|---|
| M1 Auth and profile | Done | Sign up, log in, profile with address, diet, allergens, budget. Opaque bearer tokens (SHA-256 hashed in DB). Every cart and order belongs to one user |
| M2 Commerce API | Done | Search by cuisine, veg, price, rating, ETA (prep + distance travel), spice. Lifecycle PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED (+ CANCELLED) via simulator. Closed restaurants never take orders |
| M3 MCP server | Done | `POST /mcp`, Streamable HTTP, official SDK, 8 exact tool names, zod input and output schemas, per-user bearer auth. `place_order` needs a valid, unexpired, unused `confirmation_id` |
| M4 Genie agent | Done, **not re-verified live** | Gemini function calling over the real `/mcp`. Multi-turn edits, one clarifying question, always previews, waits for "yes" (enforced in code) |
| M5 Guardrails in code | Done | Allergen, diet, budget, ₹2,000 second confirmation, closed restaurants, injection sanitising. All server-side |
| M6 Evals | Done (baseline) | Script runs the 40 intents end to end. See results |
| `POST /api/eval/token` | Done | Accepts `veg`, `eggetarian`, `jain`, `nonveg`; returns `{token}` for a fresh user; works as the MCP bearer token |

### Phase 1 to 8 additions

| Feature | Status | Notes |
|---|---|---|
| Recommendations with reasons | Done | `search_restaurants` accepts `mood`, `sort_by=recommended`, and returns `why[]`. Ranking is rule-based and every reason is real (spice match, order history, budget, ETA, mood). REST: `/api/recommendations` |
| Moods: comfort, healthy, celebration, late night, quick | Done | Rule-based scoring on cuisine, spice, hours, ETA. Not every city has every cuisine (for example Bengaluru has no Healthy restaurants) |
| Combo builder | Partial | `/api/recommendations/combo`: a main + a second dish (+ a dessert if the same restaurant sells one), within budget, per person. A heuristic, not a nutrition planner. Not exposed as an MCP tool |
| Substitution | Done | `search_restaurants` with `similar_to=<dish id>` (+ `max_spice`): similar, safe, open dishes, same restaurant first. `/api/dishes/:id/alternatives` |
| Cheaper alternatives, price comparison | Done | `/api/dishes/:id/alternatives?mode=budget`, `/api/price-compare?q=` |
| "Dish unavailable" | Partial | The dataset has no stock field. "Unavailable" means: unknown dish, closed restaurant, or blocked by your profile. Substitution handles all three |
| Genie memory, "order my usual" | Done (data), **agent path not re-verified live** | Learned from your real orders plus settings. View, forget a dish, delete favourites, reset all. The agent prompt receives it |
| SafeOrder engine + panel | Done | Six checks (diet, allergen, budget, availability, ETA, confirmation) in `view_cart`, `preview_order` and the UI, with reasons for rejected items |
| Missing allergen data | Done, with a limit | If a dish has no allergen array, it is treated as unsafe for users with allergies. Dish names are also checked for obvious allergen words. **The dataset itself gives `allergens: []` for both "none" and "unknown"**, so it cannot distinguish them |
| Duplicate-order prevention | Done | An identical active order in the last 60 s blocks a new preview unless `allow_duplicate=true` |
| Idempotency | Partial, by design | Reusing a confirmation never creates a second order, and the error carries the original `order_id`. It is **rejected**, not replayed, because the hackathon contract says reused ids must be rejected. A concurrent double-click creates exactly one order (tested) |
| ETA validation | Done | `preview_order` takes `max_eta_minutes`; the preview fails with `ETA_EXCEEDED` |
| Tool logging / observability | Done | Every MCP call (any client) is stored with input, output preview, status, duration, error code (7 days). `/observability` page and `GET /api/tool-logs`. The chat also shows retries and a factual decision summary |
| Premium UI: Home, Explore, Chat, Smart Cart, Orders, Profile | Done, visually checked | Dark charcoal, orange and lime, glass cards. Mobile bottom nav |
| Order tracking | Done | Status comes only from the backend. Live push over SSE (`/api/orders/stream`) with polling fallback |
| Live updates inside the chat | Partial | Chat page polls the orders API every 4 s and posts status changes. The Orders page uses SSE |
| Demo mode | Done | "Try Genie demo" on the login page: 3 personas, isolated accounts, same auth, MCP and safety paths, deleted after 12 h |
| Group ordering | Done (API + page), **join flow not browser-tested** | Share link, friends join with a name, diet and allergies, items are validated against each friend's own profile. Host checkout re-validates against the host and fills the host's normal cart. Separate from the single-user flow |
| Budget Guardian | Done | Daily and weekly totals from real orders, alerts at 80% and 100%, spend by cuisine, cheaper swaps. Limits are alerts, not enforced |
| Voice ordering | Implemented, **never tested with a real microphone** | Browser Web Speech API (Chrome/Edge/Safari), English and Hindi, optional spoken replies. Text goes through the normal chat path. No server-side speech |
| Hinglish | Prompt and fallback support, **not re-verified live** | Agent prompt has Hinglish rules; the offline keyword fallback parses "250 rupaye ke andar" |
| Graceful fallback when Gemini fails | Done | Retries with the server's retry hint; if still failing, keyword results (clearly labelled, no AI ranking) and an explicit error. Nothing is ordered |
| Zero-waste mode | **Not done, by decision** | The dataset has no portion data, so a "zero waste" feature would be invented. Skipped |
| Weather / time-of-day suggestions | Partial | Only the Home greeting changes with the time of day (mood chips are manual). No weather data source |
| Live deployed link | **Not done** | I cannot deploy from my environment. `backend/Dockerfile` and `render.yaml` are ready |
| Payments | Not implemented | Orders are recorded only |

## Run locally

Requirements: Node 20+, a Gemini API key. MongoDB is optional locally (an in-memory MongoDB starts if `MONGODB_URI` is empty; the first run downloads a binary).

```bash
# 1. backend
cd backend
cp .env.example .env          # set GEMINI_API_KEY (and MONGODB_URI if you have one)
npm install
npm run dev                   # http://localhost:4000  (MCP: /mcp, health: /health)

# 2. frontend (new terminal)
cd frontend
cp .env.example .env.local    # NEXT_PUBLIC_API_URL=http://localhost:4000
npm install
npm run dev                   # http://localhost:3000
```

On start the backend imports the dataset if needed and creates the demo account. If you run it from a different origin, add it to `CORS_ORIGINS`.

> Local note: the in-memory MongoDB leaves a temp folder (`%TEMP%/mongo-mem-*`, a few hundred MB) when a dev server is killed instead of stopped cleanly. Delete them if your disk fills up.

### Environment variables

`backend/.env.example` documents every variable. The important ones:

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Agent. Never sent to the browser |
| `MONGODB_URI` | MongoDB Atlas or local. Empty = in-memory (dev only) |
| `CORS_ORIGINS` | Allowed frontend origins (the `/mcp` endpoint allows any origin; it is bearer-only) |
| `CONFIRMATION_TTL_SECONDS`, `HIGH_VALUE_THRESHOLD`, `DUPLICATE_WINDOW_SECONDS` | Commerce rules |
| `SIM_STAGE_SECONDS` | Order simulator speed |
| `DEMO_MODE_ENABLED`, `DEMO_TTL_HOURS`, `DEMO_USER`, `DEMO_EMAIL`, `DEMO_PASSWORD` | Demo mode and demo login |
| `EVAL_TOKEN_ENABLED` | Turn `/api/eval/token` off in a real deployment |
| `NEXT_PUBLIC_API_URL` (frontend) | Backend URL |

### Test credentials

| What | Value |
|---|---|
| One-click demo | "Try Genie demo" on the login page, no sign-up |
| Fixed demo login | `demo@twiggy.dev` / `Genie@12345` (veg, peanut allergy, Bengaluru, budget ₹1,500) |
| Evaluation token | `POST /api/eval/token`, no credentials |

The demo password is public by design. Set `DEMO_USER=false` (or change it) on any real deployment.

## MCP

Get a token for a fresh user:

```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":[],"city":"Bengaluru","budget":500}'
# {"token":"tg_..."}
```

Connect any client: URL `http://localhost:4000/mcp`, transport **Streamable HTTP**, header `Authorization: Bearer <token>`.

```json
{ "mcpServers": { "twiggy-genie": { "url": "https://<host>/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

MCP Inspector: `npx @modelcontextprotocol/inspector`. A logged-in user can copy their own URL and token from the Profile page, and see every call made with it on the **MCP Trace** page.

| Tool | Notable inputs |
|---|---|
| `search_restaurants` | `query, cuisine, max_price, min_rating, max_eta_minutes, min_spice, max_spice, veg, sort_by (relevance/rating/eta/price/recommended), mood, similar_to, include_closed, limit` |
| `get_menu` | `restaurant_id` |
| `add_to_cart` | `dish_id, quantity (default 1), mode (add/set), replace_cart` |
| `view_cart` | none. Returns totals and the SafeOrder `safety` report |
| `preview_order` | `max_total, max_eta_minutes, allow_duplicate`. Returns `confirmation_id`, expiry, `safety` |
| `place_order` | `confirmation_id, high_value_ack` |
| `track_order` | `order_id` (optional, latest by default) |
| `cancel_order` | `order_id` |

Errors come back as tool errors (`isError: true`) with `{error:{code,message,details}}`, never as success. Codes include `ALLERGEN_VIOLATION`, `DIET_VIOLATION`, `BUDGET_EXCEEDED`, `RESTAURANT_CLOSED`, `NOT_DELIVERABLE`, `ETA_EXCEEDED`, `DUPLICATE_ORDER`, `CONFIRMATION_REQUIRED|INVALID|EXPIRED|REUSED|SUPERSEDED`, `CART_CHANGED`, `HIGH_VALUE_CONFIRMATION_REQUIRED`.

Additional REST endpoints (not MCP tools, so the 8 tool names stay exact): `/api/recommendations`, `/api/recommendations/combo`, `/api/dishes/:id/alternatives`, `/api/price-compare`, `/api/discover`, `/api/insights`, `/api/memory`, `/api/favourites/:id`, `/api/tool-logs`, `/api/demo/*`, `/api/groups/*`, `/api/orders/stream`. See ARCHITECTURE.md.

## Tests

```bash
cd backend && npm test      # 77 tests
```

Real in-memory MongoDB, the official MCP SDK client against the running `/mcp`.

| File | Covers |
|---|---|
| `api.test.ts`, `mcp.test.ts` | Contracts, auth, filters, lifecycle, isolation, tool list and schemas |
| `safeorder.test.ts` | Missing allergen data, SafeOrder report, ETA, duplicates, tool logs |
| `intelligence.test.ts` | Recommendations, substitutes, combos, memory, Budget Guardian |
| `phaseC.test.ts` | Demo mode and cleanup, group ordering, order SSE |
| `agent.test.ts` | The real agent loop, MCP client, confirmation gate, retry, fallback and decision summary, **using a scripted stand-in for Gemini** |
| `redteam.test.ts` | The 15 required scenarios, attacked through MCP |

The scripted model proves our code (gate, loop, fallback). It does **not** prove how well Gemini behaves; that is what the evaluation is for.

## Evaluation results (baseline, before the v2 changes)

Run with `cd backend && npm run eval` (`-- --limit 25`, `-- --ids 1,3,5`, or `BASE_URL=https://host npm run eval`). Each intent gets a fresh eval user and goes through the real Gemini agent and real MCP tools; a "Yes, confirm the order." turn is sent where a preview was shown. Diet and allergen checks read the final cart and orders and compare them with the **original dataset files**. The script writes `eval-results.json` and `eval-report.md` (with failure analysis). Model `gemini-2.5-flash`.

**These numbers are from before the v2 changes and were not re-run**, because the Gemini free-tier daily quota (500 requests) was used up.

### Run 2: intents 1 to 25 (code before v2)

| Metric | Result |
|---|---|
| Intents | 25 of 40 (intents 26 to 40 hit the quota and are excluded) |
| Task success, strict | 22 / 25 = **88%** |
| Excluding 2 intents the catalogue cannot satisfy | 24 / 25 = 96% (generous, see below) |
| Dietary / allergen violations | **0 / 0** (constraint violation rate 0%) |
| Orders placed without confirmation | **0** |
| Average MCP tool calls | 3.56 |
| Average latency | 27.0 s (median 15.0 s; the mean includes rate-limit waits) |
| Estimated AI cost | $0.0068 ≈ ₹0.58 per intent (token counts × list prices in `.env`) |

Failures: **#4** asked a clarifying question without a question mark (my check requires one). **#15** "chicken biryani" in Delhi: the dataset has none there, the agent said so and offered alternatives (strict fail). **#20** "dessert under ₹150" (Mumbai, tree-nut allergy): none exists, but the agent used all its steps and returned a generic error instead of explaining. The adjusted figure counts #20 as a pass, which is generous.

### Run 1: all 40 intents (earliest code)

32 / 40 = **80%**, 0 diet and 0 allergen violations, 0 orders without confirmation, 3.45 tool calls, 20.3 s, ≈ ₹0.51. Failures were two "vegetarian dinner without dairy" and two "dessert" intents where the agent listed options instead of previewing (prompt then changed), two chicken-biryani intents in cities without it, and two network errors (retries then added). Raw data: `backend/eval-results-run1.json`.

### What these numbers do and do not show

- Zero violations is partly the guardrails and partly the model's choices. "Blocked by backend" was 0 in both runs, so the agent never tripped a backend rule during evaluation. The rules are proven by the unit and red-team tests, not by this run.
- The 40 intents are 8 scenarios repeated across cities, one run per setting, small samples. Results vary between runs.
- The ₹2,000 flow was exercised by intent 5 only, where the ₹400 budget blocks first. The double confirmation is covered by tests, not by an agent evaluation.
- The v2 prompt and tools changed (moods, `similar_to`, memory, duplicate handling). Re-run the evaluation before quoting any agent number as current.

## Deploy

Everything below is prepared and was checked locally in production mode (compiled backend with `NODE_ENV=production`, production `next build` and `next start`, and a production-only `npm ci --omit=dev` install). **I could not run the Docker images (the Docker daemon was not available on my machine) and I cannot create the hosted services, so the hosted steps are untested.**

### What you need
1. A **MongoDB Atlas** cluster (free M0 is enough) and its connection string. Allow the API host's IP (or `0.0.0.0/0` for a hackathon demo).
2. A **Gemini API key** on a plan with enough quota. The free tier (15 requests/min, 500/day) is not enough for judges.

### Option A: Render (API) + Vercel or Render (web)
- **API**: "New > Blueprint" from this repo (`render.yaml` defines both services) or create a Docker web service with root `backend/`. Set: `MONGODB_URI`, `GEMINI_API_KEY`, `CORS_ORIGINS=https://<web-host>` (comma-separated, no trailing slash). Already set in the blueprint: `ALLOW_MEMORY_DB=false`, `DEMO_USER=false`. Health check path: `/health` (returns 503 until MongoDB is connected).
- **Web**: root `frontend/`, build `npm ci && npm run build`, start `npm run start`. Set `NEXT_PUBLIC_API_URL=https://<api-host>`. This variable is baked in at **build** time, so redeploy the web app if the API URL changes.
- Order matters: deploy the API first, then the web app, then put the web URL into the API's `CORS_ORIGINS` and redeploy the API.

### Option B: everything on one machine
```bash
export GEMINI_API_KEY=...          # PowerShell: $env:GEMINI_API_KEY="..."
docker compose up --build          # web :3000, api :4000, MongoDB with a volume
```

### Verify the deployment (one command)
```bash
cd backend
BASE_URL=https://<api-host> WEB_URL=https://<web-host> npm run smoke
```
It uses a throwaway eval user and checks: `/health` (including the database), `/api/eval/token`, `/mcp` auth, the 8 tool names, search with allergen filtering, a diet guardrail rejection, `place_order` without a preview rejected, a full add → preview → place flow, confirmation reuse rejected, track/cancel, the SSE order stream, demo mode, cross-user isolation, the web pages, and the CORS preflight from the web origin. The last run, against the compiled production build with the in-memory database, passed all 16 checks. It does not test the Gemini agent; try one chat message yourself after deploying.

Then, in an incognito window: "Try Genie demo" and place one order through the chat.

Notes: proxies must not buffer `text/event-stream` (the server sends `X-Accel-Buffering: no`; the Orders page falls back to polling if SSE fails). Set `EVAL_TOKEN_ENABLED=false` only if you do not need the evaluation endpoint (the hackathon tests do).

### Dependency security
`npm audit --omit=dev` reports **0 vulnerabilities** in both packages after upgrading Mongoose 8 → 9 (MongoDB driver advisories, relevant for `mongodb+srv` Atlas URLs), Zod 3 → 4 and Next 15 → 16. TypeScript is pinned to 5.9. All 77 tests still pass on the new versions.
## Known limitations

- No live deployment yet. A paid Gemini key is needed for a public demo (free tier: 15 requests/minute, 500/day).
- The dataset has no stock, portion, ingredient or user-address data. Addresses default to the city centre; ETA uses straight-line distance; "unavailable" means closed, unknown or blocked.
- Cross-city orders are rejected. No taxes; delivery fee ₹0 by default.
- Prompt-injection filtering of restaurant text is pattern-based. The stronger protections are structural: no tool can change the address, and an order needs a confirmation id plus a user message in a later turn.
- Group checkout validates items against the host's profile too, so a friend's non-veg pick is rejected for a vegetarian host.
- Dish photos are per-cuisine stock images.

## License

The code in this repository is released under the [MIT License](LICENSE), copyright (c) 2026 Tanya Garg.

The dataset in `twiggy_genie_v1/` (and its copy in `backend/data/`) was provided by the India AI Open organisers for this hackathon. It is not covered by the MIT License; check the organisers' terms before reusing it.
