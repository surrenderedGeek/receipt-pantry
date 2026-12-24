# Contributing

Small, focused changes are welcome.

- `node scripts/demo.mjs` runs the app with invented data and no AI key.
- `npm test` runs the unit and Worker tests. `npx playwright install chromium webkit && npm run test:e2e` runs the click-through tests.
- Tests never call a real AI service. Receipt reading is tested against `test/stub-anthropic.js` and `test/stub-openai.js`. No key and no model are needed.
- Never commit a real receipt, a real shop list, a key or anything personal. Use invented shops and people.
- New catalog items go in `catalog/items.json`. Add a name only if it can mean nothing else.
- Claude is in `src/ai/anthropic.js`; open models and other OpenAI-compatible services are in `src/ai/openai-compatible.js`. The interface is described in `src/ai/index.js`. A new provider must say where the photo goes, and must never be chosen as a fallback.
- The free Workers plan allows 10 ms of CPU per request. Keep heavy work in the browser.
