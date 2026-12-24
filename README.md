# Receipt Pantry

Photograph a grocery receipt and see what is now in your fridge, freezer and cupboard, and what to eat first.
The aim is less food thrown away because it was forgotten at the back of a shelf.

It is a small web app for one household that you host yourself, for your phones and a tablet in the kitchen.

![A receipt is photographed, checked and saved; the food appears under Eat first and on the shelves, then the shopping list by shop and meal ideas](docs/demo.gif)

*Demo mode with invented shops and food.*

## What it does

- **Receipt photo to pantry.** Your own AI key reads the photo. You check the lines against the printed total and fix unclear ones before anything is saved.
- **Shelves.** Fridge, freezer, cupboard and household, each item with an estimate of the days left.
- **Eat first**, **running low**, and **Finished**, which is kept in history and teaches the app how long things last in your house.
- **Shopping list.** A new receipt ticks off what you bought. **By shop** groups the list by where each thing was cheapest on your own receipts.
- **Meal ideas** that use the food to eat first.

## Try the demo

You need [Node.js](https://nodejs.org) 22.13 or newer. No AI key and no account.

```sh
git clone <this repository> receipt-pantry
cd receipt-pantry
node scripts/demo.mjs
```

The first run installs the dependencies. Then open <http://localhost:8787>, tap **+ Receipt** and either choose a photo or tap **Use the sample receipt**.
In demo mode **every photo gives the saved reading of the [sample receipt](public/demo/receipt.jpg)**; your photo is not read. The screen says so.

To open the demo on a phone or tablet on your home network: `node scripts/demo.mjs --lan`. The demo has no sign-in, so anyone on that network can use it while it runs.

## Use it with your own key, on your computer

You need an [Anthropic API key](https://platform.claude.com). Reading receipts and writing meal ideas is billed to it.

```sh
npm ci
cp .dev.vars.example .dev.vars    # fill in APP_PASSWORD (12+ characters) and ANTHROPIC_API_KEY
npm run db:local                  # creates the local database
npm run dev                       # http://localhost:8787
```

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

- **Photos.** Your browser shrinks the photo and redraws it, which leaves out location data. The Worker passes it to Anthropic to be read and does not store or log it.
- **What Anthropic receives.** The receipt photo, with everything printed on it (which can include the shop's address, card digits or a loyalty number: cover them if you like), and for meal ideas the names of the food in your house. Under [Anthropic's commercial terms](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention) retained API data is not used for training without your permission. The default model, Claude Opus 5.6, requires 30-day retention. Check the current terms yourself.
- **What is stored**, in your own D1 database: for each receipt the shop, date, total and lines with their prices; "finished" marks; the shopping list; the last meal ideas; and, for wrong sign-in attempts, the address they came from for ten minutes.
- **What the browser keeps:** a sign-in cookie for 90 days and which shopping view you chose.
- There are no analytics, trackers or third-party scripts. Your API key stays on the server.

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

No test calls a real AI service.

## Credits and licence

MIT, see [LICENSE](LICENSE). Item pictures are from [Twemoji](https://github.com/jdecked/twemoji), CC-BY 4.0 (see [public/pics/CREDITS.md](public/pics/CREDITS.md)). Fonts are the ones already on your device.
