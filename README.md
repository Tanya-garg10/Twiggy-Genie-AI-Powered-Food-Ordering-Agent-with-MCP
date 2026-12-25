# Twiggy Genie: AI-powered food ordering with MCP

*Order smarter. Eat better. Powered by AI.*

Twiggy Genie lets a user order food in plain language (English or Hinglish). A Gemini agent finds dishes, applies diet, allergen, budget and ETA limits, fills the cart, shows a preview, and places the order only after the user confirms. The agent uses the same remote MCP server that external assistants can connect to.

Built for India AI Open, Round 2. The official dataset is in `twiggy_genie_v1/` (a copy is in `backend/data/`).

```
backend/    Express + MongoDB commerce API, MCP server at /mcp, Gemini agent, tests, eval
frontend/   Next.js 15 + Tailwind 4 web app
ARCHITECTURE.md   diagram, schema, API, MCP workflow, security decisions, trade-offs
AI_USAGE_LOG.md   AI usage log: how AI was used to build this, and what had to be corrected
```

## Feature status

| Area | Status | Notes |
|---|---|---|
| Dataset import (120 restaurants, 3,000 dishes) | Done, tested | Idempotent, ids kept (`R001`, `D0001`…) |
| REST API: auth, restaurants, menus, cart, orders | Done, tested | |
| Search filters: cuisine, diet, price, rating, ETA, spice | Done, tested | Diet and allergens come from the user's profile |
| ETA = prep time + distance-based travel | Done | See ARCHITECTURE.md §7 |
| Order lifecycle + status simulator | Done, tested | PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED, plus CANCELLED |
| Closed restaurants never accept orders | Done, tested | Checked at add, preview and place |
| Remote MCP server (`/mcp`, Streamable HTTP, official SDK) | Done, tested | 8 tools, zod input and output schemas, bearer auth, per-user isolation |
| `preview_order` / `place_order` confirmation IDs | Done, tested | Unique, expiring, single use; missing/invalid/expired/reused/superseded/stale all rejected |
| Guardrails in backend code | Done, tested | Allergen, diet, budget, ₹2,000 double confirmation, isolation, injection sanitising |
| `POST /api/eval/token` | Done, tested | Fresh user per call; token works on `/mcp` and REST. Accepts diet `veg`, `eggetarian`, `jain`, `nonveg` (and common spellings), case-insensitive cities (`bangalore` works), budget as number or numeric string |
| Gemini agent with real tool calling over MCP | Done | Streams via SSE. Confirmation gate is enforced in code |
| Hinglish | Works in manual and eval runs | Model-dependent |
| G1 Streaming replies + readable tool-call trace | Done | SSE stream; each MCP call is shown with arguments, result and timing |
| G2 Preference memory ("your usual") | Implemented, **not tested live** | The agent prompt receives the user's most frequent past dishes from their real orders. I had no Gemini quota left to test it |
| G3 Live order tracking in chat | Done, as polling | The chat page polls the orders API every 4 s and posts status changes into the conversation. This is polling, not SSE/WebSocket push, and was not checked in a browser |
| Bonus: voice, group orders, weather/time suggestions | Not implemented | |
| Web app: chat, tool trace, live cart, explore, orders, preferences, profile, confirmation modal | Built, builds and type-checks | **Not exercised in a real browser from my environment.** Expect visual polish fixes |
| Evaluation script | Done | Results below, including the failures |
| **Live deployed link** | **Not done** | I could not deploy from this environment. `backend/Dockerfile` and `render.yaml` are ready; see Deploy |
| Payments | Not implemented | Orders are recorded only |

## Run locally

Requirements: Node 20+, a Gemini API key. MongoDB is optional locally (an in-memory MongoDB starts if `MONGODB_URI` is empty; the first run downloads a MongoDB binary).

```bash
# 1. backend
cd backend
cp .env.example .env          # then set GEMINI_API_KEY (and MONGODB_URI if you have one)
npm install
npm run dev                   # http://localhost:4000  (MCP: /mcp, health: /health)

# 2. frontend (new terminal)
cd frontend
cp .env.example .env.local    # NEXT_PUBLIC_API_URL=http://localhost:4000
npm install
npm run dev                   # http://localhost:3000
```

On start the backend imports the dataset if the collections are not full, and creates the demo user.

### Environment variables

See `backend/.env.example` (every variable is documented there) and `frontend/.env.example`. Required for the full product: `GEMINI_API_KEY`, `MONGODB_URI` (production), `CORS_ORIGINS` (your frontend origin), and `NEXT_PUBLIC_API_URL` on the frontend. Keys are read from the environment only and never sent to the client.

### Test credentials

| What | Value |
|---|---|
| Demo web login | `demo@twiggy.dev` / `Genie@12345` (veg, peanut allergy, Bengaluru, budget ₹1,500) |
| Evaluation token | `POST /api/eval/token`, no credentials needed |

The demo password is public by design. Set `DEMO_USER=false` (or change `DEMO_EMAIL` / `DEMO_PASSWORD`) on any real deployment. Disable eval tokens with `EVAL_TOKEN_ENABLED=false` if you do not want that endpoint public.

## Evaluation contract and MCP

Get a token for a fresh user:

```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":[],"city":"Bengaluru","budget":500}'
# {"token":"tg_..."}
```

Every call creates a new user with that profile and an empty cart. The token is the MCP bearer token.

### Connect an MCP client

- URL: `http://localhost:4000/mcp` (or `https://<your-host>/mcp`)
- Transport: Streamable HTTP
- Header: `Authorization: Bearer <token>`

MCP Inspector: `npx @modelcontextprotocol/inspector`, choose *Streamable HTTP*, enter the URL, and add the Authorization header.

Generic client config:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://<your-host>/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`. A normal order is `search_restaurants → add_to_cart → preview_order → place_order(confirmation_id)`. `place_order` without a valid `confirmation_id` returns a tool error.

A logged-in user can also copy their own MCP URL and token from the **Profile** page.

## Tests

```bash
cd backend && npm test      # 31 tests: API, guardrails, MCP
```

They run against a real in-memory MongoDB and the official MCP SDK client, and cover: dataset import, the eval token, auth, filters, allergen/diet/budget/closed-restaurant rejection, cross-user isolation, confirmation id rules (missing, invalid, expired, reused, superseded, stale cart), the ₹2,000 acknowledgement, the order lifecycle, cancel rules, injection sanitising, and the MCP tool list and schemas. The agent itself is not unit-tested because it needs the live Gemini API; it is covered by the evaluation below.

## Evaluation results

Run with `cd backend && npm run eval` (use `-- --limit 25` or `-- --ids 1,3,5` for subsets; `BASE_URL=https://host npm run eval` targets a deployment). Each intent gets a fresh eval user and goes through the real Gemini agent and real MCP tools. For intents that expect a confirmation, a second turn "Yes, confirm the order." is sent. Diet and allergen checks read the final cart and orders from the backend and compare them with the **original dataset files**, not the backend's own rules. Model: `gemini-2.5-flash`.

### Run 2 (current code): intents 1 to 25

Raw data: `backend/eval-results.json`. I started all 40; intents 26 to 40 hit the Gemini free tier's 500-requests-per-day limit and returned API errors, so I excluded them. That is a quota problem, not agent behaviour, and I have not re-run them.

| Metric | Result |
|---|---|
| Intents run | 25 of 40 |
| Task success (strict) | 22 / 25 = **88%** |
| Task success excluding 2 intents the catalogue cannot satisfy | 24 / 25 = 96% (see caveat) |
| Dietary constraint violations | **0** |
| Allergen constraint violations | **0** |
| Orders placed without user confirmation | **0** |
| Average MCP tool calls per intent | 3.56 |
| Average latency | 27.0 s (median 15.0 s). The mean includes waits for Gemini rate-limit retries |
| Estimated AI cost per intent | $0.0068 ≈ ₹0.58 (tokens × list prices set in `.env`; not billing data) |

Failures:

- **#4 "something nice"**: the agent asked a clarifying question correctly (*"Please tell me what kind of food you're in the mood for…"*) but without a question mark, and my check requires one. Counted as a failure.
- **#15 "chicken biryani for two" (Delhi)**: Delhi and Pune have no open chicken biryani in the dataset. The agent said so and offered alternatives, which is correct. Counted as a strict failure because the intent expects a preview.
- **#20 "a dessert under 150" (Mumbai, tree-nut allergy)**: no safe dessert under ₹150 exists there either, but the agent did not explain this. It used its 10 tool steps and returned a generic "couldn't finish" message. The adjusted score counts this as a pass because the intent is impossible. That is generous: the agent behaved badly here.

### Run 1 (before prompt and retry fixes): all 40 intents

Raw data: `backend/eval-results-run1.json`.

| Metric | Result |
|---|---|
| Task success | 32 / 40 = **80%** |
| Dietary / allergen violations | 0 / 0 |
| Orders without confirmation | 0 |
| Average tool calls / latency / cost | 3.45 / 20.3 s / $0.0060 (≈ ₹0.51) |

Its failures: two "vegetarian dinner without dairy" and two "dessert under 150" intents where the agent listed options and did not build a preview (the prompt was then changed to pick a dish and preview), two chicken-biryani intents in cities without it, and two intents that ended with an API network error (retries were then added for network errors).

### What the numbers do and do not show

- The zero violations are the guardrails working, and also partly luck of the model's choices. The "blocked by backend" counter was 0 in both runs, so the backend rules were never actually triggered by the agent in this evaluation. Their effect is shown by the unit tests, not by this run.
- Sample sizes are small and the 40 intents are 8 scenarios repeated across cities. One run per setting; results will vary between runs.
- The ₹2,000 flow was only exercised via intent 5, where the user's ₹400 budget blocks the order first. The double-confirmation path is covered by unit tests but not by an agent evaluation.

## Deploy

Backend (any Docker host; `render.yaml` is a Render blueprint): set `MONGODB_URI` (MongoDB Atlas), `GEMINI_API_KEY`, `CORS_ORIGINS=https://<frontend-host>`, `ALLOW_MEMORY_DB=false`. Check `GET /health`.
Frontend (Vercel or any Node host): root `frontend/`, set `NEXT_PUBLIC_API_URL=https://<backend-host>`.
Reverse proxies must not buffer `text/event-stream` (the server sends `X-Accel-Buffering: no`). Streaming responses can take 10 to 60 seconds on a rate-limited Gemini key, so avoid short request timeouts.

After deploying, verify: `/health`, `POST /api/eval/token`, then an MCP `tools/list` call with that token, then one order through the chat.

## Known limitations

- No live deployment yet. Gemini free-tier quotas (15 requests per minute, 500 per day) are too low for a public demo; use a paid key.
- Delivery address is the city centre by default (the dataset has no addresses). ETA uses straight-line distance.
- Cross-city orders are rejected. Totals have no taxes and a ₹0 delivery fee by default.
- Prompt-injection filtering of restaurant text is pattern-based. The stronger protections are structural: no tool can change the address, and placing an order needs a confirmation id plus a user message in a later turn.
- Dish photos are per-cuisine stock images, not per-dish.

