// Open models through the OpenAI-compatible chat API, as spoken by Ollama, LM Studio, llama.cpp, vLLM and many
// hosted services. Plain fetch: no SDK. Nothing is logged, and no error repeats what the server sent, which
// could hold the key or the receipt.
import { HttpError } from "../http.js";
import { MEALS_PROMPT, MEALS_SCHEMA, RECEIPT_PROMPT, RECEIPT_SCHEMA } from "./schema.js";
import { mealsProblem, parseJson, receiptProblem } from "./validate.js";

const THIS_COMPUTER = /^(localhost|.+\.localhost|127(\.\d{1,3}){3}|\[::1\]|0\.0\.0\.0)$/;

// Ollama's "cloud" models are reached through the local server but run on Ollama's machines.
const isCloudModel = (model) => /[:-]cloud$/i.test(model);

export function describePlace(baseUrl, model) {
  if (!THIS_COMPUTER.test(baseUrl.hostname)) return `Sent to ${baseUrl.host}`;
  return isCloudModel(model) ? "Sent to a cloud model through your computer" : "Read on your own computer";
}

export function openaiCompatibleProvider({ baseUrl, model, mealsModel, apiKey, seconds }) {
  const endpoint = `${baseUrl.href.replace(/\/+$/, "")}/chat/completions`;
  const host = baseUrl.host;

  // One request. Returns the answer text.
  async function complete(body, signal, withImage) {
    const headers = { "content-type": "application/json" };
    if (apiKey) headers.authorization = `Bearer ${apiKey}`;
    const tooSlow = () => new HttpError(504, `The model did not answer within ${seconds} seconds. A first answer can be slow while the model loads, so try again, or raise AI_TIMEOUT_SECONDS, or use a smaller model.`);
    let status, text;
    try {
      // A redirect is not followed: it would take the photo somewhere the settings do not name.
      const response = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(body), signal, redirect: "manual" });
      status = response.status;
      text = await response.text();
    } catch {
      if (signal.aborted) throw tooSlow();
      throw new HttpError(502, `Could not reach the model server at ${host}. Is it running? Check AI_BASE_URL.`);
    }
    if (status !== 200) throw new ServerError(status, serverMessage(text), withImage);
    let choice;
    try {
      choice = JSON.parse(text).choices[0];
      if (!choice.message) throw new Error("no message");
    } catch {
      throw new HttpError(502, `The answer from ${host} was not a chat completion. Check that AI_BASE_URL is an OpenAI-compatible address, usually ending in /v1.`);
    }
    if (choice.finish_reason === "length") {
      throw new HttpError(502, "The answer was cut off. Give the model a longer context (for Ollama, set OLLAMA_CONTEXT_LENGTH=16384), or photograph a long receipt in two parts.");
    }
    if (choice.finish_reason === "content_filter" || choice.message.refusal) throw new HttpError(502, "The reader declined this request.");
    return typeof choice.message.content === "string" ? choice.message.content : "";
  }

  // Sends the request, leaving out an option the server says it does not know.
  async function send(body, signal, withImage) {
    for (;;) {
      try {
        return await complete(body, signal, withImage);
      } catch (error) {
        if (!(error instanceof ServerError)) throw error;
        const rejected = error.status === 400 || error.status === 422;
        if (rejected && body.response_format && /response_format|json_schema|structured|grammar/i.test(error.detail)) delete body.response_format;
        else if (rejected && "temperature" in body && /temperature/i.test(error.detail)) delete body.temperature;
        else throw explain(error, body.model);
      }
    }
  }

  function explain({ status, detail, withImage }, name) {
    if (status >= 300 && status < 400) return new HttpError(502, `The model server at ${host} answered with a redirect, which is not followed. Put the final address in AI_BASE_URL.`);
    if (status === 401 || status === 403) return new HttpError(502, `The model server at ${host} did not accept the key. Check the AI_API_KEY setting.`);
    if (status === 402) return new HttpError(502, `The service at ${host} asks for payment. Check your account there.`);
    if (status === 429) return new HttpError(429, `The rate limit at ${host} was reached. Wait a minute and try again.`);
    if (/context.{0,20}(length|size|window)|exceeds?.{0,30}context|too many tokens/i.test(detail)) {
      return new HttpError(502, "This is too long for the model's context. Give it a longer one (for Ollama, set OLLAMA_CONTEXT_LENGTH=16384), or photograph a long receipt in two parts.");
    }
    if (/model.{0,100}(not found|does not exist|not exist|not loaded)|(unknown|invalid) model|not a valid model/i.test(detail)) {
      return new HttpError(502, `The model server at ${host} does not have the model "${name}". Check the model name in your settings. With Ollama, run: ollama pull ${name}`);
    }
    if (status === 404) return new HttpError(502, `There is no chat service at that address on ${host}. AI_BASE_URL usually ends in /v1.`);
    if (withImage && /image|vision|multimodal|mmproj/i.test(detail)) {
      return new HttpError(502, `The model "${name}" cannot see images. Set AI_MODEL to a vision model.`);
    }
    return new HttpError(502, `The model server at ${host} returned an error (${status}). Its own log may say why.`);
  }

  // Asks, checks the answer against the app's rules, and asks once more with the problem stated.
  async function ask({ name, system, content, schema, schemaName, problemIn }) {
    const signal = AbortSignal.timeout(seconds * 1000); // one limit for the whole answer, retry included
    const withImage = Array.isArray(content);
    const instructions = `${system}\n\nAnswer with one JSON object and nothing else. It must match this JSON Schema:\n${JSON.stringify(schema)}`;
    let problem = "";
    let format = { type: "json_schema", json_schema: { name: schemaName, strict: true, schema } };
    let temperature = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const note = problem && `A previous answer to this was rejected: ${problem}. Answer again with the corrected JSON object only.`;
      const user = !note ? content : withImage ? [...content, { type: "text", text: note }] : `${content}\n\n${note}`;
      const body = { model: name, messages: [{ role: "system", content: instructions }, { role: "user", content: user }], stream: false };
      if (format) body.response_format = format;
      if (temperature !== undefined) body.temperature = temperature;
      const answer = parseJson(await send(body, signal, withImage));
      // What the server rejected the first time is not sent again.
      format = body.response_format;
      temperature = body.temperature;
      problem = answer === undefined ? "it was not a JSON object" : problemIn(answer);
      if (!problem) return answer;
    }
    throw new HttpError(502, `The model "${name}" did not give a usable answer, twice (${problem}). Nothing was saved. Try again with a sharper photo, or use a stronger model.`);
  }

  return {
    demo: false,
    where: describePlace(baseUrl, model),
    readReceipt: ({ data, mediaType }) =>
      ask({
        name: model,
        system: RECEIPT_PROMPT,
        content: [
          { type: "image_url", image_url: { url: `data:${mediaType};base64,${data}` } },
          { type: "text", text: "Transcribe this receipt." },
        ],
        schema: RECEIPT_SCHEMA,
        schemaName: "receipt",
        problemIn: receiptProblem,
      }),
    suggestMeals: async (stock) => {
      const keys = new Set(stock.map((s) => s.key));
      const answer = await ask({
        name: mealsModel,
        system: MEALS_PROMPT,
        content: JSON.stringify(stock),
        schema: MEALS_SCHEMA,
        schemaName: "meals",
        problemIn: (a) => mealsProblem(a, keys),
      });
      return answer.meals.filter((m) => m.uses.some((k) => keys.has(k)));
    },
  };
}

class ServerError {
  constructor(status, detail, withImage) {
    Object.assign(this, { status, detail, withImage });
  }
}

// The server's own words, only for choosing our message. They are never shown or logged.
function serverMessage(text) {
  try {
    const body = JSON.parse(text);
    const found = body.error?.message ?? body.error ?? body.message ?? body.detail;
    return typeof found === "string" ? found : JSON.stringify(found ?? "");
  } catch {
    return text.slice(0, 500);
  }
}
