// A local stand-in for an OpenAI-compatible chat server (Ollama, LM Studio, llama.cpp, vLLM or a hosted service).
// reply(params, n) may return { status, body, text, finish_reason, delay, headers } to misbehave.
import { createServer } from "node:http";
import { reading } from "./stub-anthropic.js";

export const meals = { meals: [{ name: "Stub soup", minutes: 25, uses: ["green_beans"], extras: ["stock"], how: "Simmer it." }] };

export function startStub(port = 0) {
  const stub = { requests: [], reply: null };
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const params = JSON.parse(body || "{}");
      stub.requests.push({ url: req.url, headers: req.headers, params });
      const isMeals = typeof params.messages?.[1]?.content === "string";
      const custom = stub.reply?.(params, stub.requests.length) || {};
      const text = custom.text ?? JSON.stringify(isMeals ? meals : reading());
      setTimeout(() => {
        res.writeHead(custom.status || 200, { "content-type": "application/json", ...custom.headers });
        res.end(JSON.stringify(custom.body ?? { choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: custom.finish_reason || "stop" }] }));
      }, custom.delay || 0);
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => {
    stub.url = `http://127.0.0.1:${server.address().port}/v1`;
    stub.close = () => new Promise((r) => { server.closeAllConnections(); server.close(r); });
    resolve(stub);
  }));
}

if (process.argv[1]?.endsWith("stub-openai.js")) {
  const stub = await startStub(Number(process.argv[2]) || 8796);
  console.log("stub listening on " + stub.url);
}
