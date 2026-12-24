// Click-through tests. Three servers: the demo, and two "real" setups with a password whose AI calls go to local stubs.
import { defineConfig, devices } from "@playwright/test";

const env = "WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true CI=1";

export default defineConfig({
  testDir: "test/e2e",
  workers: 1, // one shared local database per server
  reporter: "list",
  use: { trace: "retain-on-failure" },
  projects: [
    { name: "demo-phone", testMatch: "demo.spec.mjs", use: { ...devices["iPhone 14"], baseURL: "http://localhost:8799" } },
    { name: "demo-ipad", testMatch: "demo.spec.mjs", use: { ...devices["iPad (gen 7) landscape"], baseURL: "http://localhost:8799" } },
    { name: "signed-in", testMatch: "signin.spec.mjs", use: { ...devices["Pixel 7"], baseURL: "http://localhost:8797" } },
    { name: "open-model", testMatch: "open-model.spec.mjs", use: { ...devices["Pixel 7"], baseURL: "http://localhost:8795" } },
  ],
  webServer: [
    { command: "node scripts/demo.mjs --port 8799", url: "http://localhost:8799/login.css", timeout: 120_000 },
    { command: "node test/stub-anthropic.js 8798", url: "http://127.0.0.1:8798", timeout: 30_000 },
    { command: "node test/stub-openai.js 8796", url: "http://127.0.0.1:8796", timeout: 30_000 },
    {
      command: `rm -rf .wrangler/e2e && ${env} npx wrangler d1 execute pantry --local --persist-to .wrangler/e2e --file=schema.sql && ${env} npx wrangler dev --local --persist-to .wrangler/e2e --port 8797 --var APP_PASSWORD:e2e-household-password --var ANTHROPIC_API_KEY:not-a-real-key --var ANTHROPIC_BASE_URL:http://127.0.0.1:8798`,
      url: "http://localhost:8797/login.css",
      timeout: 120_000,
    },
    {
      command: `rm -rf .wrangler/e2e-open && ${env} npx wrangler d1 execute pantry --local --persist-to .wrangler/e2e-open --file=schema.sql && ${env} npx wrangler dev --local --persist-to .wrangler/e2e-open --port 8795 --inspector-port 0 --var APP_PASSWORD:e2e-household-password --var AI_PROVIDER:openai-compatible --var AI_BASE_URL:http://127.0.0.1:8796/v1 --var AI_MODEL:stub-vision`,
      url: "http://localhost:8795/login.css",
      timeout: 120_000,
    },
  ],
});
