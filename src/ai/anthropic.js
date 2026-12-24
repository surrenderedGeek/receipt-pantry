// Claude, through Anthropic's official SDK. The key stays in the Worker.
import Anthropic from "@anthropic-ai/sdk";
import { HttpError } from "../http.js";
import { MEALS_PROMPT, MEALS_SCHEMA, RECEIPT_PROMPT, RECEIPT_SCHEMA } from "./schema.js";

export const DEFAULT_MODEL = "claude-opus-5-6";

export function anthropicProvider(env) {
  const model = env.CLAUDE_MODEL || DEFAULT_MODEL;
  // ANTHROPIC_BASE_URL exists so tests can point the real client at a local stub.
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined, maxRetries: 1, timeout: 120_000 });

  async function ask(system, content, schema) {
    const params = {
      model,
      max_tokens: 16000,
      system,
      messages: [{ role: "user", content }],
      output_config: { format: { type: "json_schema", schema } },
    };
    if (!model.startsWith("claude-haiku-4")) params.output_config.effort = "medium";
    // Newer models can decline a request; this lets the API retry on a fallback model in the same call.
    if (/^claude-(fable-5|opus-5|sonnet-5-[56])/.test(model)) {
      params.betas = ["server-side-fallback-2026-07-01"];
      params.fallbacks = "default";
    }
    let response;
    try {
      response = await client.beta.messages.create(params);
    } catch (error) {
      throw explain(error);
    }
    if (response.stop_reason === "refusal") throw new HttpError(502, "The reader declined this request.");
    if (response.stop_reason === "max_tokens") throw new HttpError(502, "The answer was cut off. Try a receipt with fewer lines, or photograph it in two parts.");
    if (response.stop_reason !== "end_turn") throw new HttpError(502, "The reader did not finish. Please try again.");
    const block = response.content.find((b) => b.type === "text");
    try {
      return JSON.parse(block.text);
    } catch {
      throw new HttpError(502, "The reader sent back something unreadable. Please try again.");
    }
  }

  return {
    demo: false,
    where: URL.canParse(env.ANTHROPIC_BASE_URL) ? `Sent to ${new URL(env.ANTHROPIC_BASE_URL).host}` : "Sent to api.anthropic.com",
    readReceipt: ({ data, mediaType }) =>
      ask(RECEIPT_PROMPT, [
        { type: "image", source: { type: "base64", media_type: mediaType, data } },
        { type: "text", text: "Transcribe this receipt." },
      ], RECEIPT_SCHEMA),
    suggestMeals: async (stock) => (await ask(MEALS_PROMPT, JSON.stringify(stock), MEALS_SCHEMA)).meals,
  };
}

function explain(error) {
  if (error instanceof Anthropic.AuthenticationError) return new HttpError(502, "Anthropic did not accept the API key. Check the ANTHROPIC_API_KEY secret.");
  if (error instanceof Anthropic.RateLimitError) return new HttpError(429, "Anthropic's rate limit was reached. Wait a minute and try again.");
  if (error instanceof Anthropic.NotFoundError) return new HttpError(502, "Anthropic does not know that model. Check the CLAUDE_MODEL setting.");
  if (error instanceof Anthropic.APIConnectionError) return new HttpError(502, "Could not reach Anthropic. Please try again.");
  if (error instanceof Anthropic.APIError) return new HttpError(502, `Anthropic returned an error (${error.status}). Please try again.`);
  return error;
}
