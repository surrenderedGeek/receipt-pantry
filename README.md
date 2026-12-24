# Receipt Pantry

Photograph a grocery receipt and see what is now in your fridge, freezer and cupboard, and what to eat first.
The aim is less food thrown away because it was forgotten at the back of a shelf.

It is a small web app for one household that you host yourself, for your phones and a tablet in the kitchen.

![A receipt is photographed, checked and saved; the food appears under Eat first and on the shelves, then the shopping list by shop and meal ideas](docs/demo.gif)

*Demo mode with invented shops and food.*

## What it does

- **Receipt photo to pantry.** An AI you choose reads the photo: Claude or an open model. You check the lines against the printed total and fix unclear ones before anything is saved.
- **Shelves.** Fridge, freezer, cupboard and household, each item with an estimate of the days left.
- **Eat first**, **running low**, and **Finished**, which is kept in history and teaches the app how long things last in your house.
- **Shopping list.** A new receipt ticks off what you bought. **By shop** groups the list by where each thing was cheapest on your own receipts.
- **Meal ideas** that use the food to eat first.

## Try the demo

You need [Node.js](https://nodejs.org) 22.13 or newer. No AI key and no account.

```sh
git clone https://github.com/surrenderedGeek/receipt-pantry.git receipt-pantry
cd receipt-pantry
node scripts/demo.mjs
```

The first run installs the dependencies. Then open <http://localhost:8787>, tap **+ Receipt** and either choose a photo or tap **Use the sample receipt**.
In demo mode **every photo gives the saved reading of the [sample receipt](public/demo/receipt.jpg)**; your photo is not read. The screen says so.

To open the demo on a phone or tablet on your home network: `node scripts/demo.mjs --lan`. The demo has no sign-in, so anyone on that network can use it while it runs.

## Choose your AI

Reading receipts and writing meal ideas needs a model. Pick one of three; you change settings only, no code.

| | Claude | Open model on your computer | Hosted open model |
| --- | --- | --- | --- |
| Cost | Billed to your Anthropic API key | No fee per receipt | Billed by the service you pick |
| Where the photo goes | Anthropic | Stays on your computer | The service you pick |
| You need | An [Anthropic API key](https://platform.claude.com) | [Ollama](https://ollama.com), LM Studio, llama.cpp or vLLM, a vision model, a few GB of disk and memory | An account and key at a service with an OpenAI-compatible API and a vision model |
| Expected quality | Expected to be the strongest; not measured here | Depends on the model and the receipt; check every line. See [what was tested](#what-was-tested) | Depends on the model; not tested |
| Deployed on Cloudflare | Yes | No, run the app on your computer too | Yes |

### Run it on your computer

```sh
npm ci
cp .dev.vars.example .dev.vars    # fill in APP_PASSWORD (12+ characters) and one AI below
npm run db:local                  # creates the local database
npm run dev                       # http://localhost:8787
```

To use it from a phone on your home network: `npm run dev -- --ip 0.0.0.0`. That is plain HTTP, so only do it on a network you trust.

### Claude

```ini
ANTHROPIC_API_KEY=your-key
```

### An open model with Ollama

1. Install [Ollama](https://ollama.com/download).
2. Give models a longer context. On a computer with less than 24 GiB of graphics memory Ollama [uses 4k by default](https://docs.ollama.com/context-length), which is too short for a long receipt. In the Ollama app, move the context length slider in Settings to 16k; or start the server yourself with `OLLAMA_CONTEXT_LENGTH=16384 ollama serve`.
3. Download the model: `ollama pull qwen3-vl:8b-instruct`. It is [Qwen3-VL 8B](https://ollama.com/library/qwen3-vl:8b-instruct), under the Apache 2.0 licence, and a **6.2 GB download**. The model page gives no memory figure; the download alone is what must fit in memory, with room on top for the 16k context.
4. In `.dev.vars`:

```ini
AI_PROVIDER=openai-compatible
AI_BASE_URL=http://localhost:11434/v1
AI_MODEL=qwen3-vl:8b-instruct
```

`npm run dev`, and the add-receipt screen says **Read on your own computer**.
Do not pick a model whose name ends in `cloud`: Ollama runs those on its own servers, and the app then says so.

**LM Studio, llama.cpp, vLLM** work the same way. Start their server with a vision model and set `AI_BASE_URL` to its address followed by `/v1` ([LM Studio](https://lmstudio.ai/docs/developer/openai-compat) uses port 1234 and [vLLM](https://docs.vllm.ai) 8000 by default; for llama.cpp use the address `llama-server` prints, and load the model's `mmproj` file so it can see images). `AI_MODEL` is the model name the server lists. These three have not been tried with this app.

"On your own computer" means the address in `AI_BASE_URL` is this computer. If you put a proxy there that forwards elsewhere, the app cannot know.

### A hosted open model

```ini
AI_PROVIDER=openai-compatible
AI_BASE_URL=https://api.example.com/v1
AI_MODEL=the-vision-model-name-the-service-lists
AI_API_KEY=your-key-there
```

Use the service's OpenAI-compatible address, with `https`. Read what it does with your data before sending it receipts.

### All AI settings

They are read on the server only. Nothing in the browser or in a request can change them.

| Setting | Meaning |
| --- | --- |
| `AI_PROVIDER` | `openai-compatible` for an open model. Empty or `anthropic` for Claude |
| `AI_BASE_URL` | The server's address, usually ending in `/v1` |
| `AI_MODEL` | The model that reads receipts. It must see images |
| `AI_MEALS_MODEL` | Optional: another model on the same server for meal ideas. A small text model may do |
| `AI_API_KEY` | Optional: only if the server asks for one |
| `AI_TIMEOUT_SECONDS` | How long one answer may take, a retry included. Default 300 |

With half-filled or contradictory settings the app says what is wrong and sends nothing. It never falls back to another provider.

An open model's answer is checked by the app. If it is unreadable or a field is missing or wrong, the model is asked once more, and after that you get an error and nothing is saved. Where the server supports JSON schema output, it is used.

### What was tested

- **Stubs:** the OpenAI-compatible and Anthropic paths are tested end to end against local stand-in servers, including the failures.
- **No real model has been run yet**, open or Claude. LM Studio, llama.cpp, vLLM and hosted services have not been tried.

## Deploy to Cloudflare

It runs on Cloudflare Workers with a D1 database, and is built to fit the free plan.

```sh
npm ci
npx wrangler login
npx wrangler d1 create pantry     # put the printed database_id in wrangler.jsonc
npm run db:remote                 # creates the tables
npm run deploy
npx wrangler secret put APP_PASSWORD       # a long, random password for the household
npx wrangler secret put ANTHROPIC_API_KEY
```

For a hosted open model, instead of the Anthropic key run `npx wrangler secret put` for `AI_PROVIDER`, `AI_BASE_URL`, `AI_MODEL` and `AI_API_KEY`.

**A deployed app cannot reach a model on your home computer:** `localhost` there means Cloudflare's machine, not yours. To use a local model, run the app on your computer too, as above.

Until `APP_PASSWORD` is set, the deployed app answers every request with "Not set up".

Settings in `wrangler.jsonc` (`vars`):

| Setting | Default | Meaning |
| --- | --- | --- |
| `CURRENCY` | `EUR` | Currency for prices when a receipt does not say |
| `TIMEZONE` | `UTC` | Your time zone, such as `Europe/London`, so "today" is your today |
| `CLAUDE_MODEL` | `claude-opus-5-6` | The Claude model that reads receipts. A cheaper one such as `claude-sonnet-5-6` costs less; check it reads your receipts well |

## Cheapest shop

Every receipt line keeps its shop and what you paid after discounts. **By shop** compares like with like: per kg or per litre when something was sold by weight or volume, otherwise per piece.
Prices from the last 90 days are used first, and older ones only when recent ones cannot be compared. With one known shop it says "Last bought". Things you have never bought go under **No price yet**, never under a guessed shop.

A pack without a printed size is compared per pack, so two different pack sizes can look cheaper or dearer than they are.

## The starter catalog

[`catalog/items.json`](catalog/items.json) says where common things are kept and about how long they last. Edit it freely.
A receipt line matches an item only by its exact name or one of its `also` names. Anything else keeps its own name, with the place and shelf life of its category, so it is never dropped or filed as something else.

## Privacy

- **Photos.** Your browser shrinks the photo and redraws it, which leaves out location data. The Worker passes it to the AI you chose and does not store or log it. The add-receipt screen says where it goes.
- **What the AI receives.** The receipt photo, with everything printed on it (which can include the shop's address, card digits or a loyalty number: cover them if you like), and for meal ideas the names of the food in your house.
  - *Claude:* it goes to Anthropic. Under [Anthropic's commercial terms](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention) retained API data is not used for training without your permission. The default model, Claude Opus 5.6, requires 30-day retention. Check the current terms yourself.
  - *Open model on your computer:* the app sends it only to the address on your computer. What your model server keeps or logs is up to that program.
  - *Hosted open model:* it goes to the service in `AI_BASE_URL`, under that service's terms.
- **What is stored**, in your own D1 database: for each receipt the shop, date, total and lines with their prices; "finished" marks; the shopping list; the last meal ideas; and, for wrong sign-in attempts, the address they came from for ten minutes.
- **What the browser keeps:** a sign-in cookie for 90 days and which shopping view you chose.
- There are no analytics, trackers or third-party scripts. API keys stay on the server and are not logged.

## Sign-in and security

One shared household password, checked on the server, with a signed HttpOnly cookie. Ten wrong tries from an address lock it for ten minutes. Changing the password signs every device out.
This is deliberately simple: there are no separate users. Use a long random password.
Text on receipts is treated as data. The reader can only return receipt fields, and you see them before they are saved.

## Limits

- **Days left are estimates, not expiry dates.** They come from the purchase date and typical shelf life. Look, smell and read the label before eating.
- **No measured savings.** It may help you waste less; this has not been measured.
- Receipt reading can be wrong, especially on crumpled, faded or very long receipts. Check the review screen. The total check catches wrong prices, not wrong names.
- **Free plan.** Cloudflare allows 10 ms of CPU per request on it. The app keeps photo resizing and calculations in the browser, but it **has not been measured on a deployed free-plan Worker**. If reading or saving fails with "exceeded resource limits", that is why.
- The app shows the last 400 days, up to 4000 receipt lines.
- One household, English interface. Receipts in other languages are asked to be named in English; how well that works depends on the model.

## Tests

```sh
npm test
npx playwright install chromium webkit && npm run test:e2e
```

No test calls a real AI service or model.

## Credits and licence

MIT, see [LICENSE](LICENSE). Item pictures are from [Twemoji](https://github.com/jdecked/twemoji), CC-BY 4.0 (see [public/pics/CREDITS.md](public/pics/CREDITS.md)). Fonts are the ones already on your device.
