// One command for the demo: node scripts/demo.mjs
// Runs the app on this computer with invented data, no AI key, no account and no sign-in.
//   --lan        also reachable from a phone or tablet on the same home network
//   --port 8787  another port
//   --keep       keep what you changed in the last demo run
import { execFileSync, spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const port = args.includes("--port") ? args[args.indexOf("--port") + 1] : "8787";
const lan = args.includes("--lan");
const state = ".wrangler/demo";
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const wrangler = `${root}node_modules/wrangler/bin/wrangler.js`;

// Another server on the port would be mistaken for ours, so stop early.
const free = await new Promise((resolve) => {
  const probe = createServer().once("error", () => resolve(false)).listen(Number(port), "127.0.0.1", () => probe.close(() => resolve(true)));
});
if (!free) {
  console.error(`Port ${port} is already in use. Try: node scripts/demo.mjs --port ${Number(port) + 1}`);
  process.exit(1);
}

if (!existsSync(wrangler)) {
  console.log("Installing dependencies (first run only)…");
  execFileSync(npm, ["ci"], { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
}
if (!args.includes("--keep")) rmSync(root + state, { recursive: true, force: true });

const env = { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true", CI: "1" };
execFileSync(process.execPath, [wrangler, "d1", "execute", "pantry", "--local", "--persist-to", state, "--file=schema.sql"], { cwd: root, env, stdio: ["ignore", "ignore", "inherit"] });

// DEMO=1 never calls an AI, even if a key is lying around in .dev.vars.
const server = spawn(process.execPath, [wrangler, "dev", "--local", "--persist-to", state, "--port", port, "--ip", lan ? "0.0.0.0" : "127.0.0.1",
  "--var", "DEMO:1", "--log-level", "warn", "--show-interactive-dev-session=false"],
  { cwd: root, env, stdio: ["ignore", "inherit", "inherit"] });
server.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));

const url = `http://localhost:${port}`;
for (let i = 0; ; i++) {
  await new Promise((r) => setTimeout(r, 500));
  try {
    if (args.includes("--keep")) {
      const s = await (await fetch(`${url}/api/state`)).json();
      if (s.receipts.length) break;
    }
    const res = await fetch(`${url}/api/demo/reset`, { method: "POST", headers: { "x-pantry": "1" }, body: "{}" });
    if (res.ok) break;
    console.error("Could not load the demo data:", await res.text());
    server.kill();
    process.exit(1);
  } catch {
    if (i > 120) {
      console.error("The local server did not start.");
      server.kill();
      process.exit(1);
    }
  }
}
console.log(`\nReceipt Pantry demo is running: ${url}`);
if (lan) {
  for (const a of Object.values(networkInterfaces()).flat()) if (a.family === "IPv4" && !a.internal) console.log(`On your phone (same network): http://${a.address}:${port}`);
}
console.log("Press Ctrl+C to stop.");
