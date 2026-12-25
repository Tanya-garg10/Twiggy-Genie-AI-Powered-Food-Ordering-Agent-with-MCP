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
