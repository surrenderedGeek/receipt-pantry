// The one interface a receipt reader must offer:
//   { demo: boolean, where: string, readReceipt({ data, mediaType }) -> reading, suggestMeals(stock) -> meals }
// "reading" has the shape of RECEIPT_SCHEMA. "where" tells the user where the photo goes.
// Which provider is used comes only from the server's settings, never from the browser or a request.
import { anthropicProvider } from "./anthropic.js";
import { demoProvider } from "./demo.js";
import { openaiCompatibleProvider } from "./openai-compatible.js";

const OPEN_SETTINGS = ["AI_BASE_URL", "AI_MODEL", "AI_MEALS_MODEL", "AI_API_KEY"];
const set = (env, name) => String(env[name] ?? "").trim();

// Returns a reader, null when nothing is set up, or { error } when the settings are half filled or contradict
// each other. There is no fallback from one provider to another: that would send photos somewhere unchosen.
// Messages name settings and never repeat a value, as a value pasted into the wrong line may be a key.
export function provider(env, today) {
  if (env.DEMO === "1") return demoProvider(today);
  const chosen = set(env, "AI_PROVIDER");
  const open = OPEN_SETTINGS.filter((name) => set(env, name));

  if (chosen === "openai-compatible") {
    const missing = ["AI_BASE_URL", "AI_MODEL"].filter((name) => !set(env, name));
    if (missing.length) return { error: `AI_PROVIDER is openai-compatible, so ${missing.join(" and ")} must be set too.` };
    const baseUrl = parseBaseUrl(set(env, "AI_BASE_URL"));
    if (!baseUrl) return { error: "AI_BASE_URL must be an address such as http://localhost:11434/v1, without a user name, password or query." };
    const seconds = set(env, "AI_TIMEOUT_SECONDS") ? Number(set(env, "AI_TIMEOUT_SECONDS")) : 300;
    if (!(seconds >= 1 && seconds <= 3600)) return { error: "AI_TIMEOUT_SECONDS must be a number of seconds from 1 to 3600." };
    return openaiCompatibleProvider({
      baseUrl,
      model: set(env, "AI_MODEL"),
      mealsModel: set(env, "AI_MEALS_MODEL") || set(env, "AI_MODEL"),
      apiKey: set(env, "AI_API_KEY"),
      seconds,
    });
  }
  if (chosen && chosen !== "anthropic") return { error: "AI_PROVIDER must be anthropic or openai-compatible." };
  if (open.length) {
    return { error: `${open.join(", ")} ${open.length > 1 ? "are" : "is"} only used with AI_PROVIDER=openai-compatible. Set that, or remove ${open.length > 1 ? "them" : "it"}.` };
  }
  if (set(env, "ANTHROPIC_API_KEY")) return anthropicProvider(env);
  return chosen ? { error: "AI_PROVIDER is anthropic, so ANTHROPIC_API_KEY must be set too." } : null;
}

function parseBaseUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
  url.pathname = url.pathname.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
  return url;
}
