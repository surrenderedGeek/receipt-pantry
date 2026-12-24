// The one interface a receipt reader must offer:
//   { demo: boolean, readReceipt({ data, mediaType }) -> reading, suggestMeals(stock) -> meals }
// "reading" has the shape of RECEIPT_SCHEMA. Add another provider next to anthropic.js and choose it here.
import { anthropicProvider } from "./anthropic.js";
import { demoProvider } from "./demo.js";

export function provider(env, today) {
  if (env.DEMO === "1") return demoProvider(today);
  return env.ANTHROPIC_API_KEY ? anthropicProvider(env) : null;
}
