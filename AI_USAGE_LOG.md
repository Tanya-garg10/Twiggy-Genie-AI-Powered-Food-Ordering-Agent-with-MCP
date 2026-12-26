# AI usage log

This project was built with an AI coding agent (Kiro) working in the repository, directed by the project owner. This file records what the AI did, what was verified, and where it needed correction. It is written from the actual session.

## AI assistance in development

| Area | What the AI did | How it was checked |
|---|---|---|
| Dataset review | Read `README.md`, sampled the JSON, and computed facts with scripts: 120 restaurants, 3,000 dishes, 9 closed restaurants, 8 restaurants with prompt-injection descriptions, allergen and diet vocabulary, 40 intents that are 8 scenarios repeated across cities. | Printed from the real files. |
| Backend | Wrote the Express/Mongoose services, REST routes, MCP server, guardrails, simulator and agent. | 30 automated tests (`npm test`) against a real in-memory MongoDB, using the official MCP SDK client against the running `/mcp` endpoint. |
| Frontend | Wrote the Next.js pages and components. | `next build` and `tsc` pass. See "Not verified" below. |
| Agent behaviour | Ran the live Gemini agent from a CLI and read the tool traces. | See "Corrections" below. |
| Evaluation | Wrote `src/scripts/eval.ts`, which checks outcomes against the original dataset files rather than the backend's own logic. | Results in `README.md` come from `eval-results.json`, produced by that script. |
| Images | Chose Unsplash photos per cuisine. | Each URL was fetched and looked at before use. The photos are generic per cuisine, not per dish. |

## Corrections made after running things

1. **Spice level range.** The AI assumed `spice_level` was 1 to 5 (as the dataset README says). The data contains 0. The first MCP test run failed on output validation, which is the validation working as intended; schemas were fixed to 0 to 5.
2. **Search matched nothing for "spicy".** The first live agent run needed four searches because the text query "spicy" matched no dish name. Descriptor words (spicy, veg, lunch, gluten, free…) are now ignored in text matching, since they are handled by structured filters and the user's profile.
3. **Confirmation gate worked, prompt did not guide it.** In a live multi-turn run the model re-previewed and then tried to place in the same turn. The code-level gate blocked it. The prompt was then changed to tell the model to reuse the earlier `confirmation_id`.
4. **Language.** The agent answered an English request in Hinglish. The prompt now says to reply in the language of the latest user message.
5. **Clarifying questions.** Intent "something nice" initially got a search instead of a question. The prompt now says such requests must get one clarifying question first.
6. **Disk space.** `npm install` failed with ENOSPC. With the owner's permission, regenerable caches (browser caches, Gradle caches, npm cache) were deleted. No personal files were touched.

## Prompts and design choices that came from the human

- The product brief, architecture, guardrail list, evaluation contract and design direction.
- The decision to enforce guardrails in backend code rather than in prompts.

## Not verified / honest limits

- The deployed live link has not been created from this environment. A Dockerfile and `render.yaml` are provided.
- The web UI was built and type-checked, but it was not exercised in a real browser from this environment, so visual polish and layout on real devices are unchecked.
- Gemini cost figures are estimates from token counts and the price variables in `.env`, not billing data.


---

# v2 upgrade (SafeOrder, intelligence, demo, groups, UI)

Same working method as before: an AI coding agent (Kiro) built and tested the changes in the repository; the owner set the scope and answered the planning questions (free Gemini quota, one pass, skip features that have no real data behind them, keep the 8 MCP tool names).

## What the AI did

| Area | What was done | How it was checked |
|---|---|---|
| Audit and plan | Read the existing code and listed the gaps against the brief before changing anything | The gap list in the chat, then the phases below |
| Backend | SafeOrder engine, duplicate prevention, ETA check, tool logging, recommendations, memory, insights, demo mode, group ordering, order SSE, agent fallback | 77 automated tests |
| Red team | The 15 required scenarios written as MCP-level tests | `tests/redteam.test.ts` |
| Agent loop tests | A scripted stand-in for Gemini drives the real agent loop, real MCP client and real backend | `tests/agent.test.ts`. Proves our gate, retry, fallback and decision summary, not Gemini's behaviour |
| Frontend | 8 pages, SafeOrder panel, MCP trace, voice input/output, group page, demo entry | Type-check, production build, and screenshots from a real headless Edge against real servers |

## Corrections made after running things

1. **Text encoding corruption.** PowerShell 5's `Set-Content` wrote some files in the wrong encoding, so the build failed with "Failed to read source code" and `₹` became `?` in several files. The AI re-encoded the files, restored every `₹`, and switched to explicit UTF-8 file writes. A later screenshot showed one more leftover (mojibake on the login page), which was fixed. Lesson: the build passing was not enough, only looking at the page revealed it.
2. **Chat input clipped at the bottom** when the demo banner was shown (panels assumed the full viewport height). Fixed with a CSS variable for the banner height.
3. **Cart badge overlapped the chat's "New chat" button on mobile.** Fixed with header padding.
4. **Keyword fallback returned irrelevant dishes** (Gulab Jamun for a "spicy" request) because it searched with the whole sentence. It now extracts only explicit numbers and obvious words (`fallbackParams`) and the results are labelled as keyword matches.
5. **A test assumption was wrong**: R001 has no dairy dish, so the group test used tree nuts. The Healthy-mood test assumed Bengaluru has Healthy restaurants; it has none, so the test uses Mumbai (the data was checked, not guessed).
6. **Disk space** ran out repeatedly. Killed dev servers had left in-memory MongoDB temp folders (hundreds of MB each). They were deleted, and the README now mentions it.

## What the AI did not do, or could not verify

- **Real Gemini conversations after the v2 changes**: the free-tier daily quota was exhausted. The only live Gemini evidence is from before v2 (see README). The real browser run did exercise the "AI unavailable" fallback.
- **Voice** with a real microphone, the **preview modal** and **group join** in a browser, and **Hinglish** end to end were not exercised.
- **Zero-waste mode** was not built: the dataset has no portion data, and the owner agreed to skip rather than fake it.
- **Deployment**: not possible from this environment.
- **Estimated costs** are token counts times list prices set in `.env`, not billing data.

# Deployment hardening pass

- Added a post-deploy smoke script (`npm run smoke`), a database-aware `/health`, graceful shutdown, Docker images for both apps (non-root, health check), `docker-compose.yml` and a two-service Render blueprint.
- Ran the compiled backend in production mode and the production frontend, and passed all 16 smoke checks against them. Also verified that a production-only install (`npm ci --omit=dev`) loads every module.
- `npm audit` found a critical advisory chain in the MongoDB driver (reached through Mongoose 8), a high Zod advisory and Next/PostCSS advisories. Upgrading Mongoose to 9, Zod to 4 and Next to 16 gave 0 vulnerabilities, and the 77 tests, the production build and a fresh set of screenshots still pass.
- A mistake worth recording: a shell variable set for one check (`NODE_ENV=production`) persisted in the same terminal session, so the next `npm install` silently skipped dev dependencies and TypeScript appeared to be missing. It was spotted from an odd `tsc` version, the variables were cleared and everything was reinstalled.
- Not verified: the Docker images (no Docker daemon available), any hosted deployment, and real Gemini behaviour after the dependency upgrades (quota exhausted; the agent tests use a scripted model).
