// Draws the invented sample receipt (public/demo/receipt.jpg) from the saved demo reading, so the two always match.
// The shop, address and numbers are made up.   node scripts/make_demo_receipt.mjs
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";

const reading = JSON.parse(readFileSync(new URL("../src/demo/reading.json", import.meta.url)));
const money = (n) => n.toFixed(2);
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const lines = reading.lines.map((l) => {
  const detail = l.unit === "kg" ? `<div class="sub">${l.amount.toFixed(3)} kg @ ${money(l.price / l.amount)}/kg</div>`
    : l.qty > 1 ? `<div class="sub">${l.qty} x ${money(l.price / l.qty)}</div>` : "";
  return `<div class="row"><span>${esc(l.raw)}</span><span>${money(l.price)}</span></div>${detail}`;
}).join("");

const html = `<!doctype html><meta charset="utf-8"><style>
body { margin: 0; width: 900px; height: 1500px; display: grid; place-items: center; overflow: hidden;
  background: repeating-linear-gradient(92deg, #8d9a9e 0 3px, #96a2a6 3px 9px, #909da1 9px 14px); }
.paper { width: 640px; transform: rotate(-1.4deg); background: linear-gradient(100deg, #f4f2ec, #fdfcf8 40%, #efede6); color: #23211f;
  font: 29px/1.45 "Courier New", Courier, monospace; font-weight: 700; padding: 54px 40px 60px; box-shadow: 0 26px 50px rgba(20, 28, 32, .45), 0 3px 8px rgba(20, 28, 32, .3); }
h1 { font: inherit; font-size: 40px; letter-spacing: 3px; text-align: center; margin: 0; }
.c { text-align: center; } hr { border: 0; border-top: 3px dashed #55524d; margin: 20px 0; }
.row { display: flex; justify-content: space-between; gap: 20px; } .sub { padding-left: 36px; font-weight: 400; }
.total { font-size: 40px; }
</style><div class="paper">
<h1>FERNLEAF MARKET</h1><div class="c">12 Example Lane, Sampleton</div><div class="c">SAMPLE RECEIPT, NOT A REAL SHOP</div>
<hr>${lines}<hr>
<div class="row total"><span>TOTAL EUR</span><span>${money(reading.total)}</span></div>
<div class="row"><span>CARD</span><span>${money(reading.total)}</span></div>
<hr><div class="c">THANK YOU FOR SHOPPING</div><div class="c">TILL 3 &#183; NO. 000123</div>
</div>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 900, height: 1500 } });
await page.setContent(html);
await page.screenshot({ path: new URL("../public/demo/receipt.jpg", import.meta.url).pathname, type: "jpeg", quality: 82 });
await browser.close();
