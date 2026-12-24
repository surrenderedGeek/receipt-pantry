// A local stand-in for Anthropic's Messages API, so the real client code can be tested without a key or money.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

export const reading = () => ({ ...JSON.parse(readFileSync(new URL("../src/demo/reading.json", import.meta.url))), date: null });

export function startStub(port = 0) {
  const stub = { requests: [], reply: null };
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const params = JSON.parse(body || "{}");
      stub.requests.push({ url: req.url, headers: req.headers, params });
      const isMeals = params.output_config?.format?.schema?.properties?.meals;
      const answer = isMeals
        ? { meals: [{ name: "Stub stir fry", minutes: 20, uses: ["green_beans"], extras: ["garlic"], how: "Cook it." }] }
        : reading();
      const custom = stub.reply?.(params);
      res.writeHead(custom?.status || 200, { "content-type": "application/json" });
      res.end(JSON.stringify(custom?.body || {
        id: "msg_stub", type: "message", role: "assistant", model: params.model, stop_reason: custom?.stop_reason || "end_turn", stop_sequence: null,
        content: [{ type: "text", text: JSON.stringify(answer) }], usage: { input_tokens: 1, output_tokens: 1 },
      }));
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => {
    stub.url = `http://127.0.0.1:${server.address().port}`;
    stub.close = () => new Promise((r) => { server.closeAllConnections(); server.close(r); });
    resolve(stub);
  }));
}

if (process.argv[1]?.endsWith("stub-anthropic.js")) {
  const stub = await startStub(Number(process.argv[2]) || 8798);
  console.log("stub listening on " + stub.url);
}
