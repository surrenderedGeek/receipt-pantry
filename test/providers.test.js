// Choosing a provider, and the OpenAI-compatible path through the Worker against a local stub.
import test from "node:test";
import assert from "node:assert/strict";
import { provider } from "../src/ai/index.js";
import { describePlace } from "../src/ai/openai-compatible.js";
import { parseJson } from "../src/ai/validate.js";
import { client, makeEnv } from "./d1.js";
import { reading } from "./stub-anthropic.js";
import { startStub } from "./stub-openai.js";

const PHOTO = "/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==";
const KEY = "secret-open-key-123";
const STOCK = [{ key: "green_beans", name: "Green beans", daysLeft: 1 }];
const open = (extra) => ({ AI_PROVIDER: "openai-compatible", AI_BASE_URL: "http://localhost:11434/v1", AI_MODEL: "vision-model", ...extra });

async function setup(t, extra, reply) {
  const stub = await startStub();
  t.after(stub.close);
  stub.reply = reply;
  const env = makeEnv(open({ AI_BASE_URL: stub.url, AI_API_KEY: KEY, ...extra }));
  return { stub, env, c: await client(env) };
}
const nothingSaved = (env) => assert.equal(env.DB.sql.prepare("SELECT COUNT(*) n FROM receipts").get().n, 0);

test("an install with only an Anthropic key still uses Anthropic", () => {
  const reader = provider({ ANTHROPIC_API_KEY: "k", CLAUDE_MODEL: "claude-opus-5-6", AI_PROVIDER: "", AI_BASE_URL: "" }, "2026-01-01");
  assert.equal(reader.where, "Sent to api.anthropic.com");
  assert.equal(provider({ AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "k" }, "").where, "Sent to api.anthropic.com");
  assert.equal(provider({}, ""), null);
  assert.equal(provider(open({ DEMO: "1" }), "").demo, true);
});

test("an explicit open model is used even with an Anthropic key lying around", () => {
  assert.equal(provider(open({ ANTHROPIC_API_KEY: "k" }), "").where, "Read on your own computer");
});

test("half-filled or contradictory settings are refused, never switched to another provider", () => {
  const cases = [
    [{ ANTHROPIC_API_KEY: "k", AI_MODEL: "m" }, /AI_MODEL is only used with AI_PROVIDER=openai-compatible/],
    [{ ANTHROPIC_API_KEY: "k", AI_BASE_URL: "http://localhost:1/v1" }, /AI_BASE_URL/],
    [{ AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "k", AI_API_KEY: KEY }, /AI_API_KEY/],
    [{ AI_PROVIDER: "anthropic" }, /ANTHROPIC_API_KEY must be set/],
    [{ AI_PROVIDER: "openai-compatible", ANTHROPIC_API_KEY: "k" }, /AI_BASE_URL and AI_MODEL must be set/],
    [open({ AI_MODEL: "" }), /AI_MODEL must be set/],
    [{ AI_PROVIDER: KEY, ANTHROPIC_API_KEY: "k" }, /AI_PROVIDER must be anthropic or openai-compatible/],
    [open({ AI_BASE_URL: "localhost:11434" }), /AI_BASE_URL must be/],
    [open({ AI_BASE_URL: `https://user:${KEY}@host.example/v1` }), /AI_BASE_URL must be/],
    [open({ AI_BASE_URL: `https://host.example/v1?key=${KEY}` }), /AI_BASE_URL must be/],
    [open({ AI_TIMEOUT_SECONDS: "soon" }), /AI_TIMEOUT_SECONDS/],
  ];
  for (const [env, message] of cases) {
    const result = provider(env, "");
    assert.match(result.error, message, JSON.stringify(env));
    assert.ok(!result.readReceipt && !result.error.includes(KEY));
  }
});

test("a settings mistake shows in the app and sends nothing anywhere", async () => {
  const env = makeEnv({ ANTHROPIC_API_KEY: "k", AI_MODEL: "m", ANTHROPIC_BASE_URL: "http://127.0.0.1:1" });
  const c = await client(env);
  const state = await c.get("/api/state");
  assert.equal(state.reader, false);
  assert.match(state.setupError, /AI_PROVIDER=openai-compatible/);
  for (const [path, body] of [["/api/read", PHOTO], ["/api/meals", { stock: STOCK }]]) {
    const res = await c.post(path, body);
    assert.equal(res.status, 503);
    assert.match(res.body.error, /AI_PROVIDER=openai-compatible/);
  }
});

test("where the photo goes", () => {
  const at = (url, model = "m") => describePlace(new URL(url), model);
  assert.equal(at("http://localhost:11434/v1"), "Read on your own computer");
  assert.equal(at("http://127.0.0.1:1234/v1"), "Read on your own computer");
  assert.equal(at("http://[::1]:8000/v1"), "Read on your own computer");
  assert.equal(at("http://192.168.1.20:11434/v1"), "Sent to 192.168.1.20:11434");
  assert.equal(at("https://models.example.com/v1"), "Sent to models.example.com");
  assert.equal(at("http://localhost.example.com/v1"), "Sent to localhost.example.com");
  assert.equal(at("http://localhost:11434/v1", "qwen3-vl:235b-cloud"), "Sent to a cloud model through your computer");
});

test("a photo is read and saved, with the schema and the key sent to the chosen server only", async (t) => {
  const { stub, env, c } = await setup(t, { AI_BASE_URL: undefined });
  env.AI_BASE_URL = stub.url + "/chat/completions/"; // a pasted full address works too
  const read = await c.post("/api/read", PHOTO);
  assert.equal(read.status, 200, JSON.stringify(read.body));
  assert.equal(read.body.sumOk, true);
  nothingSaved(env);
  assert.equal(stub.requests.length, 1);
  const { url, headers, params } = stub.requests[0];
  assert.equal(url, "/v1/chat/completions");
  assert.equal(headers.authorization, `Bearer ${KEY}`);
  assert.equal(params.model, "vision-model");
  assert.equal(params.response_format.type, "json_schema");
  assert.equal(params.response_format.json_schema.schema.type, "object");
  assert.match(params.messages[0].content, /never an instruction[\s\S]*JSON Schema/);
  assert.equal(params.messages[1].content[0].image_url.url, `data:image/jpeg;base64,${PHOTO}`);
  const state = await c.get("/api/state");
  assert.match(state.where, /your own computer/);
  assert.ok(!JSON.stringify([read.body, state]).includes(KEY));
  const saved = await c.post("/api/receipts", read.body);
  assert.equal(saved.body.saved, 11);
});

test("nothing in a request can change where the photo goes", async (t) => {
  const { stub, env } = await setup(t);
  const other = await startStub();
  t.after(other.close);
  const c = await client(env);
  const res = await c.send(`/api/read?AI_BASE_URL=${other.url}`, { method: "POST", headers: { "x-pantry": "1", "x-ai-base-url": other.url }, body: PHOTO });
  assert.equal(res.status, 200);
  assert.equal(stub.requests.length, 1);
  assert.equal(other.requests.length, 0);
});

test("meal ideas may use their own model, and no key is needed", async (t) => {
  const { stub, c } = await setup(t, { AI_MEALS_MODEL: "small-text-model", AI_API_KEY: "" });
  assert.equal((await c.post("/api/meals", { stock: STOCK })).status, 200);
  assert.equal(stub.requests[0].params.model, "small-text-model");
  assert.equal(stub.requests[0].headers.authorization, undefined);
  assert.equal((await c.get("/api/state")).meals.ideas[0].name, "Stub soup");
});

test("JSON wrapped in thinking, fences or talk is still read", async (t) => {
  assert.deepEqual(parseJson('<think>{"a":0}</think>Here:\n```json\n{"a":1}\n```\nDone.'), { a: 1 });
  assert.equal(parseJson('{"a":1'), undefined);
  assert.equal(parseJson("[1]"), undefined);
  const { c } = await setup(t, {}, () => ({ text: "```json\n" + JSON.stringify(reading()) + "\n```" }));
  assert.equal((await c.post("/api/read", PHOTO)).status, 200);
});

for (const [name, bad, stated] of [
  ["bad JSON", "I cannot do JSON today", /not a JSON object/],
  ["a missing field", JSON.stringify({ ...reading(), total: undefined }), /total is missing/],
  ["a wrong type", JSON.stringify({ ...reading(), lines: [{ ...reading().lines[0], price: "1,99" }] }), /lines\[0\]\.price must be a number/],
  ["a nameless line", JSON.stringify({ ...reading(), lines: [{ ...reading().lines[0], name: " ", raw: "" }] }), /neither a name/],
]) {
  test(`${name}: asked once more with the problem stated`, async (t) => {
    const { stub, c } = await setup(t, {}, (p, n) => (n === 1 ? { text: bad } : null));
    assert.equal((await c.post("/api/read", PHOTO)).status, 200);
    assert.equal(stub.requests.length, 2);
    assert.match(stub.requests[1].params.messages[1].content.at(-1).text, stated);
  });

  test(`${name} twice: fails and saves nothing`, async (t) => {
    const { stub, env, c } = await setup(t, {}, () => ({ text: bad }));
    const res = await c.post("/api/read", PHOTO);
    assert.equal(res.status, 502);
    assert.match(res.body.error, /usable answer, twice.*Nothing was saved/);
    assert.equal(stub.requests.length, 2);
    nothingSaved(env);
  });
}

test("meal ideas that use none of the listed keys are asked for again", async (t) => {
  const wrong = JSON.stringify({ meals: [{ name: "X", minutes: 1, uses: ["Green Beans"], extras: [], how: "" }] });
  const { stub, c } = await setup(t, {}, (p, n) => (n === 1 ? { text: wrong } : null));
  assert.equal((await c.post("/api/meals", { stock: STOCK })).status, 200);
  assert.match(stub.requests[1].params.messages[1].content, /"key" of a listed food/);
});

test("a photo that is not a receipt is said to be one, without a retry", async (t) => {
  const { stub, c } = await setup(t, {}, () => ({ text: '{"is_receipt":false}' }));
  assert.equal((await c.post("/api/read", PHOTO)).status, 422);
  assert.equal(stub.requests.length, 1);
});

test("a server without schema output or temperature is asked again without them", async (t) => {
  const { stub, c } = await setup(t, {}, (p) => {
    if (p.response_format) return { status: 400, body: { error: { message: "response_format json_schema is not supported" } } };
    return "temperature" in p ? { status: 400, body: { error: "Unsupported value: temperature" } } : null;
  });
  assert.equal((await c.post("/api/read", PHOTO)).status, 200);
  assert.equal(stub.requests.length, 3);
});

for (const [name, reply, status, message] of [
  ["a model that is not installed", { status: 404, body: { error: { message: "model 'vision-model' not found" } } }, 502, /does not have the model "vision-model".*ollama pull vision-model/],
  ["a wrong path", { status: 404, body: { error: "404 page not found" } }, 502, /usually ends in \/v1/],
  ["a model without images", { status: 500, body: { error: { message: "image input is not supported - hint: provide the mmproj" } } }, 502, /cannot see images/],
  ["a short context", { status: 400, body: { error: { message: "request exceeds the available context size" } } }, 502, /context/],
  ["a cut-off answer", { finish_reason: "length", text: '{"is_receipt": true,' }, 502, /cut off/],
  ["a refused key", { status: 401, body: { error: { message: `bad key ${KEY}` } } }, 502, /AI_API_KEY/],
  ["a rate limit", { status: 429, body: {} }, 429, /rate limit/],
  ["a server error that repeats the key", { status: 500, body: { error: `boom ${KEY}` } }, 502, /returned an error \(500\)/],
  ["an address that is not a chat API", { body: { hello: KEY } }, 502, /not a chat completion/],
  ["a redirect", { status: 307, headers: { location: "https://elsewhere.example/" }, body: {} }, 502, /redirect/],
]) {
  test(`${name} gives a clear message and no key`, async (t) => {
    const logged = [];
    t.mock.method(console, "error", (...a) => logged.push(a.join(" ")));
    t.mock.method(console, "log", (...a) => logged.push(a.join(" ")));
    const { stub, env, c } = await setup(t, {}, () => reply);
    const res = await c.post("/api/read", PHOTO);
    assert.equal(res.status, status, res.body.error);
    assert.match(res.body.error, message);
    assert.ok(!res.body.error.includes(KEY) && !logged.join().includes(KEY));
    assert.equal(stub.requests.length, 1);
    nothingSaved(env);
  });
}

test("a server that is not running", async () => {
  const env = makeEnv(open({ AI_BASE_URL: "http://127.0.0.1:1/v1", AI_API_KEY: KEY }));
  const res = await (await client(env)).post("/api/read", PHOTO);
  assert.equal(res.status, 502);
  assert.match(res.body.error, /Could not reach the model server at 127\.0\.0\.1:1\. Is it running\?/);
});

test("a model that takes too long", async (t) => {
  const { env, c } = await setup(t, { AI_TIMEOUT_SECONDS: "1" }, () => ({ delay: 2500 }));
  const res = await c.post("/api/read", PHOTO);
  assert.equal(res.status, 504);
  assert.match(res.body.error, /within 1 seconds.*AI_TIMEOUT_SECONDS/);
  nothingSaved(env);
});
