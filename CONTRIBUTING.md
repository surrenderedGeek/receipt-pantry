# Contributing

Small, focused changes are welcome.

- `node scripts/demo.mjs` runs the app with invented data and no AI key.
- `npm test` runs the unit and Worker tests. `npx playwright install chromium webkit && npm run test:e2e` runs the click-through tests.
- Tests never call a real AI service. Receipt reading is tested against `test/stub-anthropic.js`.
- Never commit a real receipt, a real shop list, a key or anything personal. Use invented shops and people.
- New catalog items go in `catalog/items.json`. Add a name only if it can mean nothing else.
- Another AI provider goes next to `src/ai/anthropic.js`; the interface is described in `src/ai/index.js`.
- The free Workers plan allows 10 ms of CPU per request. Keep heavy work in the browser.
