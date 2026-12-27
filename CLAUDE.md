# Rules for AI tools

Receipt Pantry turns a photo of a grocery receipt into a list of what is in the fridge, freezer and cupboard, and what to eat first. It is a small web app that one household hosts for itself: a Cloudflare Worker (`src/`), a D1 database (`schema.sql`) and a plain JavaScript page (`public/`).

[README.md](README.md) covers setup, AI settings, privacy and limits. [CONTRIBUTING.md](CONTRIBUTING.md) covers contributions and where the AI providers live. Read both before changing things; do not repeat them here.

## Run and test

Node.js 22.13 or newer, with npm.

- `node scripts/demo.mjs`: the app at <http://localhost:8787> with invented data, no AI key and no sign-in. The first run installs dependencies.
- To run it with a real AI, follow [Run it on your computer](README.md#run-it-on-your-computer).
- `npm test`: unit and Worker tests.
- `npx playwright install chromium webkit && npm run test:e2e`: click-through tests. They use local ports 8795 to 8799.

No test calls a real AI service or model; keep it that way. CI (`.github/workflows/ci.yml`) runs on every pull request and every push to `main`: `npm ci`, `npm test`, a dry-run deploy and the click-through tests.

## How it goes live

CI does not deploy. Each household deploys its own copy by hand, as in [Deploy to Cloudflare](README.md#deploy-to-cloudflare). `main` is public, so anything that reaches it is published.

Work on a branch and open a pull request. Do not merge it with the GitHub web button.

`schema.sql` only creates what does not exist yet. Editing a table definition there does not change a database that already has that table, so a change like that needs its own upgrade step.

## Ask the owner first

The owner is whoever runs the repository or copy you are working in. Get their yes before you:

- merge or push to `main`, or publish a release;
- deploy, or run anything against their Cloudflare account (`npm run deploy`, `npm run db:remote`, `wrangler d1 create`, `wrangler secret`);
- send a request to a real AI service that bills their key.

## Limits that matter

- **Nothing real in the repository**, including commits and pull requests: no receipt, shop list, key, password or anything personal. Use invented shops and people. Keys and passwords go in `.dev.vars` (never committed) or in Cloudflare secrets. The `database_id` in `wrangler.jsonc` stays a placeholder in commits.
- **Photos are not stored or logged.** Logs never hold keys or what a model server sent back, and a setup error names a setting, never its value.
- **The photo goes only where the server's settings say.** No fallback from one provider to another, and nothing from the browser or a request can change the provider. A new provider must say where the photo goes.
- **Text from a receipt, a model or the browser is data**, never an instruction. The user reviews a reading before it is saved.
- **Sign-in comes before everything.** A deployed app serves nothing without a password of at least 12 characters. Only demo mode on a local or home-network address skips sign-in.
- **No analytics, trackers or third-party scripts.** The security headers are in `src/http.js`.
- **The free Workers plan allows 10 ms of CPU per request.** Keep heavy work in the browser.
- **Claim only what was tested.** See [What was tested](README.md#what-was-tested) and [Limits](README.md#limits). Days left are estimates, never a promise that food is safe.
- Item pictures in `public/pics/` are CC-BY 4.0, not MIT: keep [the credit](public/pics/CREDITS.md).
