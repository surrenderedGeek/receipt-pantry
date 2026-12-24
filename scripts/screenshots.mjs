// Makes docs/demo.gif from demo mode. Start the demo first (node scripts/demo.mjs),
// then: node scripts/screenshots.mjs   (needs ffmpeg).
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const base = "http://localhost:8787";
const frames = mkdtempSync(join(tmpdir(), "pantry-gif-"));
const list = [];
const browser = await chromium.launch();

async function open(viewport) {
  const page = await (await browser.newContext({ viewport })).newPage();
  await page.goto(base);
  await page.getByRole("button", { name: "Start over" }).click();
  await page.getByText("Demo data reset.").waitFor();
  await page.evaluate(() => (document.getElementById("toast").hidden = true));
  return page;
}
async function frame(page, seconds) {
  await page.waitForTimeout(400);
  const file = join(frames, `${String(list.length).padStart(2, "0")}.png`);
  await page.screenshot({ path: file });
  list.push({ file, seconds });
}

const phone = await open({ width: 390, height: 760 });
await phone.getByRole("link", { name: "+ Receipt" }).click();
await frame(phone, 2);
await phone.locator("#photo").setInputFiles(join(root, "public/demo/receipt.jpg"));
await phone.getByRole("heading", { name: "Check before saving" }).waitFor();
await frame(phone, 2.5);
await phone.getByRole("button", { name: "Save to the pantry" }).click();
await phone.locator('[data-zone="fridge"]').waitFor();
await frame(phone, 3);
await phone.evaluate(() => { document.getElementById("toast").hidden = true; document.querySelector('[data-zone="fridge"]').scrollIntoView(); });
await frame(phone, 2.5);
await phone.getByRole("link", { name: /Shopping/ }).click();
await phone.getByRole("button", { name: "By shop" }).click();
await frame(phone, 3);
await phone.getByRole("link", { name: "Meals" }).click();
await phone.getByRole("button", { name: /ideas/i }).click();
await phone.getByRole("heading", { name: "Chicken and spinach curry with rice" }).waitFor();
await frame(phone, 3);

const concat = list.map((f) => `file '${f.file}'\nduration ${f.seconds}`).join("\n") + `\nfile '${list.at(-1).file}'\n`;
writeFileSync(join(frames, "list.txt"), concat);
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(frames, "list.txt"),
  "-vf", "split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer", "-fps_mode", "vfr", "-loop", "0", join(root, "docs/demo.gif")]);


await browser.close();
rmSync(frames, { recursive: true, force: true });
