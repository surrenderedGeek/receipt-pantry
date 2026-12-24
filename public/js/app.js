// The page. All text from receipts, the reader or the user goes through esc() before it is put in the page.
import { toJpeg } from "./image.js";
import { buildItems, cheapest, daysBetween, eatFirst, groupByShop, historyFor, inHouse, isUrgent, normName, runningLow, sumCheck } from "./logic.js";

const $ = (s) => document.querySelector(s);
const main = $("#main");
const dlg = $("#dlg");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ZONES = [["fridge", "Fridge"], ["freezer", "Freezer"], ["cupboard", "Cupboard"], ["household", "Household"]];
const PLACE_NAME = Object.fromEntries([...ZONES, ["none", "Not tracked"]]);

let S = null; // what the server holds
let C = null; // the starter catalog
let M = null; // worked out from S and C
let review = null; // the receipt being checked, kept only on this device until it is saved
let reading = false;
let addError = "";

// ---- server ----
async function call(path, options) {
  const res = await fetch("/api/" + path, options);
  if (res.status === 401) {
    location.href = "/";
    throw new Error("Signed out.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || "That did not work. Please try again."), { body, status: res.status });
  return body;
}
const post = (path, data) => call(path, { method: "POST", headers: { "x-pantry": "1", "content-type": "application/json" }, body: JSON.stringify(data) });

async function refresh() {
  S = await call("state");
  model();
  render();
}

function model() {
  const items = buildItems(S, C);
  const house = inHouse(items);
  const open = S.shopping.filter((r) => !r.done);
  const listed = new Set(open.flatMap((r) => [r.k, normName(r.name)]).filter(Boolean));
  M = { items, byKey: new Map(items.map((i) => [i.key, i])), house, first: eatFirst(items), low: runningLow(items), listed };
}

const onList = (item) => M.listed.has(item.key) || M.listed.has(normName(item.name));
const money = (cents, currency = S.currency) => new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(cents / 100);
const niceDay = (d) => new Date(d.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const pic = (code, alt = "") => `<img src="/pics/${esc(code)}.svg" alt="${esc(alt)}" width="32" height="32">`;
const catPic = (category) => (C.categories[category] || C.categories.other).pic;
const daysWord = (n) => (n === 1 ? "day" : "days");
const leftText = (i) => (i.status.st === "maybe" ? "probably finished" : i.status.left === 0 ? "use today" : `about ${i.status.left} ${daysWord(i.status.left)} left`);

let toastTimer;
function toast(message, undo) {
  const t = $("#toast");
  t.innerHTML = `<span>${esc(message)}</span>${undo ? '<button type="button">Undo</button>' : ""}`;
  t.hidden = false;
  if (undo) t.querySelector("button").onclick = () => { t.hidden = true; undo(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 6000);
}

// ---- views ----
const tab = () => (location.hash.slice(1) || "home");

function render() {
  if (!S) return;
  const at = tab();
  document.querySelectorAll("[data-tab]").forEach((a) => (a.dataset.tab === at ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  const open = S.shopping.filter((r) => !r.done).length;
  $("#shopcount").textContent = open ? `(${open})` : "";
  $("#demobar").hidden = !S.demo;
  $("#addbtn").hidden = at === "add";
  main.innerHTML = ({ home: homeView, shop: shopView, meals: mealsView, history: historyView, add: addView }[at] || homeView)();
}

function tile(i) {
  const s = i.status;
  const hot = isUrgent(i);
  const months = Math.round(s.left / 30);
  const days = s.st === "maybe" ? "check" : s.left > 60 ? `<i>${months}</i>months` : `<i>${s.left}</i>${daysWord(s.left)}`;
  return `<button type="button" class="tile${hot ? " hot" : ""}${s.st === "maybe" ? " maybe" : ""}" data-act="item" data-key="${esc(i.key)}" aria-label="${esc(i.name)}, ${leftText(i)}">
    ${pic(i.pic)}<b>${esc(i.name)}</b><span class="d">${days}</span></button>`;
}

function chip(i) {
  return `<button type="button" class="chip${isUrgent(i) ? " hot" : ""}" data-act="item" data-key="${esc(i.key)}" aria-label="${esc(i.name)}, ${leftText(i)}">
    ${pic(i.pic)}<b>${esc(i.name)}</b><span class="d">${i.status.left}<u>d</u></span></button>`;
}

function lowRow(i) {
  const why = i.status.marked === "finished" ? "Finished" : i.status.st === "soon" ? "Running low" : "Probably finished";
  return `<div class="row">${pic(i.pic)}<button type="button" class="tx" data-act="item" data-key="${esc(i.key)}"><b>${esc(i.name)}</b><small>${why} · bought ${niceDay(i.buys.at(-1).d)}</small></button>
    ${onList(i) ? '<span class="muted small">On list</span>' : `<button type="button" class="btn" data-act="buy" data-key="${esc(i.key)}" aria-label="Add ${esc(i.name)} to the shopping list">Add</button>`}</div>`;
}

function homeView() {
  if (!M.items.length) {
    return `<div class="page"><div class="card stack"><h2>Your pantry is empty</h2><p class="muted">Photograph a grocery receipt and its items appear here.</p><a class="btn primary big" href="#add">Add your first receipt</a></div></div>`;
  }
  const meal = mealIdeas()[0];
  const zones = ZONES.map(([zone, label]) => {
    const list = M.house.filter((i) => i.place === zone).sort((a, b) => a.status.left - b.status.left || a.name.localeCompare(b.name));
    if (!list.length) return "";
    return `<section class="zone" data-zone="${zone}"><h2>${label} <small>${list.length}</small></h2><div class="grid">${list.map(tile).join("")}</div></section>`;
  }).join("");
  return `<div class="home">
    <div class="rail">
      <section class="panel eat" aria-label="Eat first"><h2>Eat first</h2>${M.first.length ? M.first.slice(0, 8).map(chip).join("") : '<p class="empty">Nothing needs eating this week.</p>'}</section>
      ${meal ? `<a class="tonight" href="#meals"><small>Tonight?${S.meals.demo ? " · demo example" : ""}</small><h3>${esc(meal.name)}</h3><span class="plate">${meal.uses.map((k) => M.byKey.get(k)).filter(Boolean).map((i) => pic(i.pic, i.name)).join("")}</span></a>` : ""}
    </div>
    <div class="shelves">${zones || '<p class="empty">Nothing in the house right now.</p>'}<p class="foot">Days left are estimates from when you bought something, not expiry dates. Check food before you eat it.</p></div>
    <div class="low"><div class="sect"><h2>Running low<small>${M.low.length}</small></h2></div>
      <div class="panel">${M.low.length ? M.low.map(lowRow).join("") : '<p class="empty">Nothing is running low.</p>'}</div></div>
  </div>`;
}

function cheapText(c) {
  if (!c) return "";
  const price = (r) => money(r.price) + (r.unit === "piece" ? "" : "/" + r.unit);
  if (c.mode === "last") return `Last bought: ${c.rows[0].shop} ${price(c.rows[0])}`;
  return `Cheapest: ${c.rows[0].shop} ${price(c.rows[0])} (${c.rows[1].shop} ${price(c.rows[1])})`;
}

function shopRow(r) {
  const line = !r.done && r.cheap ? cheapText(r.cheap) : r.done && r.receipt ? "Ticked off by a receipt" : "";
  return `<div class="li${r.done ? " done" : ""}">
    <button type="button" class="chk" data-act="tick" data-id="${esc(r.id)}" data-done="${r.done ? 0 : 1}" role="checkbox" aria-checked="${!!r.done}" aria-label="${esc(r.name)} bought"><span>${r.done ? "✓" : ""}</span></button>
    <span class="nm"><b>${esc(r.name)}</b>${line ? `<small>${esc(line)}</small>` : ""}</span>
    <button type="button" class="rm" data-act="unlist" data-id="${esc(r.id)}" aria-label="Remove ${esc(r.name)}">×</button></div>`;
}

const shopMode = () => localStorage.getItem("pantry-shopview") || "list";

function shopView() {
  const rows = S.shopping.map((r) => ({ ...r, cheap: r.done ? null : cheapest(historyFor(r, S.purchases), S.today) }));
  const open = rows.filter((r) => !r.done);
  const done = rows.filter((r) => r.done);
  const mode = shopMode();
  let list;
  if (!rows.length) list = '<p class="empty">The list is empty.</p>';
  else if (mode === "shop") {
    list = groupByShop(open).map((g) => `<section data-shop="${esc(g.shop || "")}"><div class="shophead"><h3>${g.shop ? esc(g.shop) : "No price yet"}</h3>${g.shop ? `<small>about ${money(g.about)}</small>` : ""}</div>${g.rows.map(shopRow).join("")}</section>`).join("") + done.map(shopRow).join("");
  } else list = open.map(shopRow).join("") + done.map(shopRow).join("");
  return `<div class="page">
    <form class="addrow" data-form="list"><input name="name" placeholder="Add something to the list" aria-label="Add something to the list" maxlength="80" autocomplete="off"><button class="btn primary">Add</button></form>
    <div class="seg views" role="group" aria-label="View"><button type="button" data-act="view" data-view="list" aria-pressed="${mode === "list"}">List</button><button type="button" data-act="view" data-view="shop" aria-pressed="${mode === "shop"}">By shop</button></div>
    <div id="list">${list}</div>
    ${mode === "shop" && open.length ? '<p class="foot">Cheapest means the lowest price on your own receipts: per kg or litre when weighed or measured, otherwise per piece, after discounts. Prices change.</p>' : ""}
    <div class="sect"><h2>Running low<small>${M.low.length}</small></h2></div>
    <div class="panel">${M.low.length ? M.low.map(lowRow).join("") : '<p class="empty">Nothing is running low.</p>'}</div>
  </div>`;
}

// Ideas that still use something in the house, the ones with the most urgent food first.
function mealIdeas() {
  const ideas = S.meals?.ideas || [];
  const rank = new Map(M.first.map((i, n) => [i.key, M.first.length - n]));
  const here = new Set(M.house.map((i) => i.key));
  const score = (m) => m.uses.reduce((a, k) => a + (rank.get(k) || 0), 0);
  return ideas.filter((m) => m.uses.some((k) => here.has(k))).sort((a, b) => score(b) - score(a));
}

function mealsView() {
  const ideas = mealIdeas();
  const card = (m) => `<article class="meal"><h3>${esc(m.name)}</h3><p class="muted small">About ${m.minutes} minutes</p>
    <div class="ings">${m.uses.map((k) => {
      const i = M.byKey.get(k);
      if (!i) return "";
      return `<span class="ing${i.status.st === "gone" ? " gone" : isUrgent(i) ? " hot" : ""}">${pic(i.pic)}${esc(i.name)}</span>`;
    }).join("")}${m.extras.map((x) => `<span class="ing extra">${esc(x)}</span>`).join("")}</div>
    <p>${esc(m.how)}</p></article>`;
  return `<div class="page">
    <div class="sect"><h2>Meal ideas</h2><button type="button" class="btn" data-act="ideas"${!S.reader || !M.house.length ? " disabled" : ""}>${ideas.length ? "New ideas" : "Get ideas"}</button></div>
    <p class="muted">${S.demo ? "Example ideas bundled with the demo. No AI was called." : S.reader ? "Ideas are written by AI from what is in your house, using the food to eat first. Check food before you eat it." : esc(S.setupError || "Choose an AI to get meal ideas (see the README).")}</p>
    ${ideas.length ? `<div class="meals">${ideas.map(card).join("")}</div>` : '<p class="empty">No ideas yet.</p>'}
  </div>`;
}

function historyView() {
  const finished = S.marks.filter((m) => m.state === "finished").slice(0, 60);
  const finishedRows = finished.map((m) => {
    const i = M.byKey.get(m.k);
    return `<div class="row">${pic(i ? i.pic : catPic("other"))}<span class="tx"><b>${esc(i ? i.name : m.k)}</b><small>Finished ${niceDay(m.at)}</small></span>
      <button type="button" class="btn" data-act="unmark" data-id="${esc(m.id)}" aria-label="Undo finished ${esc(i?.name || m.k)}">Undo</button></div>`;
  }).join("");
  const receipts = S.receipts.map((r) => {
    const lines = S.purchases.filter((p) => p.r === r.id);
    return `<details class="panel" data-receipt="${esc(r.id)}"><summary><span><b>${esc(r.shop)}</b> <span class="muted small">${niceDay(r.day)}${r.demo ? " · demo" : ""}${r.sumOk ? "" : " · total did not match"}</span></span><span>${r.total === null ? "" : money(r.total, r.currency)}</span></summary>
      ${lines.map((p) => `<div class="row">${pic(p.k ? M.byKey.get(p.k)?.pic || catPic(p.c) : catPic(p.c))}<span class="tx">${esc(p.n)}<small>${p.u === "piece" ? `× ${p.q}` : `${p.q * p.a} ${p.u}`} · ${PLACE_NAME[p.z]}</small></span><span>${money(p.p, r.currency)}</span></div>`).join("")}
      <div class="row"><span class="tx"></span><button type="button" class="btn" data-act="delreceipt" data-id="${esc(r.id)}">Delete this receipt</button></div></details>`;
  }).join("");
  return `<div class="page">
    <div class="sect"><h2>Finished</h2></div><div class="panel" id="finished">${finishedRows || '<p class="empty">Nothing marked finished yet.</p>'}</div>
    <div class="sect"><h2>Receipts</h2></div>${receipts || '<p class="empty">No receipts yet.</p>'}
    ${S.demo ? "" : '<form method="post" action="/logout"><button class="btn">Sign out on this device</button></form>'}
  </div>`;
}

// ---- add a receipt ----
const fileButton = (label, cls) => `<label class="btn ${cls} filebtn">${label}<input type="file" accept="image/*" id="photo"></label>`;

function addView() {
  if (reading) return `<div class="page"><div class="card stack" aria-busy="true"><div class="spinner"></div><h2>Reading your receipt…</h2><p class="muted">${S.where === "Read on your own computer" ? "This can take a few minutes on your own computer." : "This can take up to a minute."}</p></div></div>`;
  if (review) return reviewView();
  const error = addError ? `<p class="warn" role="alert">${esc(addError)}</p>` : "";
  if (!S.reader) return `<div class="page">${error}<div class="card stack"><h2>${S.setupError ? "The AI settings need fixing" : "No AI set up yet"}</h2><p>${esc(S.setupError || "To read receipts, use your own Anthropic API key or an open model. See “Choose your AI” in the README.")}</p></div></div>`;
  return `<div class="page">${error}<div class="card stack">
    <h2>Add a receipt</h2>
    <p class="muted">Lay it flat, in good light, with the whole receipt in the picture. Cover card and loyalty numbers if you like.</p>
    ${fileButton("Take or choose a photo", "primary big")}
    ${S.demo ? `<p class="warn">Demo: whatever photo you pick, you get the saved reading of the sample receipt below. Your photo is not read or sent to any AI.</p>
      <button type="button" class="btn big" data-act="sample">Use the sample receipt</button>
      <img class="sample" src="/demo/receipt.jpg" alt="Sample receipt from the invented shop Fernleaf Market">` : `<p class="muted small" id="where">${esc(S.where)}. This app does not keep the photo.</p>`}
  </div></div>`;
}

function onListRow(line) {
  return S.shopping.find((r) => !r.done && ((line.key && r.k === line.key) || normName(r.name) === normName(line.name)));
}

function reviewLine(l, n) {
  const places = [...ZONES, ["none", "Not tracked"]].map(([v, t]) => `<option value="${v}"${l.place === v ? " selected" : ""}>${t}</option>`).join("");
  const cats = Object.entries(C.categories).map(([v, c]) => `<option value="${v}"${l.category === v ? " selected" : ""}>${esc(c.label)}</option>`).join("");
  const price = `<input class="price" inputmode="decimal" data-n="${n}" data-f="price" value="${l.price.toFixed(2)}" aria-label="Price of ${esc(l.name)}">`;
  const remove = `<button type="button" class="rm" data-act="dropline" data-n="${n}" aria-label="Remove ${esc(l.name)}">×</button>`;
  if (l.kind !== "item") {
    return `<div class="rline minor" data-line="${n}"><span></span><span>${esc(l.name)} <span class="small">(${l.kind === "basket_discount" ? "whole receipt" : l.kind})</span></span>${price}${remove}</div>`;
  }
  const size = l.unit === "piece" ? (l.qty > 1 ? `× ${l.qty}` : "") : `${l.qty > 1 ? l.qty + " × " : ""}${l.amount} ${l.unit}`;
  const tick = onListRow(l) ? " · ticks off your list" : "";
  return `<div class="rline${l.unsure ? " unsure" : ""}" data-line="${n}">
    ${pic(l.pic || catPic(l.category))}
    <input data-n="${n}" data-f="name" value="${esc(l.name)}" maxlength="80" aria-label="Item name">
    ${price}${remove}
    <div class="more"><select data-n="${n}" data-f="place" aria-label="Where ${esc(l.name)} goes">${places}</select><select data-n="${n}" data-f="category" aria-label="Kind of ${esc(l.name)}">${cats}</select></div>
    <p class="note">${l.unsure ? "<b>Check this.</b> " : ""}${l.raw ? `On the receipt: ${esc(l.raw)}` : "Added by you"}${size ? " · " + esc(size) : ""}${tick}</p>
  </div>`;
}

function sumLine() {
  const total = review.total;
  const { linesSum, sumOk } = sumCheck(review.lines, total);
  if (sumOk) return `<p class="sum" id="sum">✓ The lines add up to the total, ${money(Math.round(total * 100), review.currency)}.</p>`;
  if (total === null) return `<p class="sum bad" id="sum">The total could not be read. The lines add up to ${money(Math.round(linesSum * 100), review.currency)}. Fill in the total to check.</p>`;
  return `<p class="sum bad" id="sum">The lines add up to ${money(Math.round(linesSum * 100), review.currency)} but the total says ${money(Math.round(total * 100), review.currency)}. Check the prices and look for a missed line.</p>`;
}

function reviewView() {
  return `<div class="page">
    <div class="sect"><h2>Check before saving</h2><button type="button" class="btn" data-act="discard">Discard</button></div>
    ${review.demo ? '<p class="warn">Demo: this is the saved reading of the sample receipt. No photo was read by an AI.</p>' : ""}
    ${review.duplicate ? '<p class="warn">A receipt with this shop, date and total is already saved. Saving it again will count the food twice.</p>' : ""}
    ${review.notes ? `<p class="warn">${esc(review.notes)}</p>` : ""}
    ${review.truncated ? '<p class="warn">This receipt was very long. Only the first 200 lines are shown.</p>' : ""}
    ${review.error ? `<p class="warn" role="alert">${esc(review.error)}</p>` : ""}
    <div class="card head3">
      <label><span>Shop</span><input data-f="shop" value="${esc(review.shop)}" maxlength="60"></label>
      <label><span>Date${review.dateGuessed ? " (not read, check)" : ""}</span><input type="date" data-f="date" value="${esc(review.date)}" max="${esc(S.today)}"></label>
      <label><span>Total paid</span><input inputmode="decimal" data-f="total" value="${review.total === null ? "" : review.total.toFixed(2)}"></label>
    </div>
    ${sumLine()}
    ${review.lines.map(reviewLine).join("")}
    <button type="button" class="btn" data-act="addline">Add a missed line</button>
    <div class="savebar"><button type="button" class="btn primary" data-act="save">Save to the pantry</button></div>
  </div>`;
}

async function read(getData) {
  reading = true;
  addError = "";
  review = null;
  render();
  try {
    const data = await getData();
    review = await call("read", { method: "POST", headers: { "x-pantry": "1", "content-type": "text/plain" }, body: data });
  } catch (error) {
    addError = error.message;
  }
  reading = false;
  render();
  scrollTo(0, 0);
}

async function save(button) {
  button.disabled = true;
  try {
    const done = await post("receipts", { shop: review.shop, date: review.date, total: review.total, currency: review.currency, lines: review.lines, anyway: review.duplicate });
    review = null;
    location.hash = "#home";
    await refresh();
    scrollTo(0, 0);
    toast(`Saved ${done.saved} items.${done.ticked.length ? ` Ticked off your list: ${done.ticked.join(", ")}.` : ""}`);
  } catch (error) {
    review.error = error.message;
    if (error.body?.duplicate) review.duplicate = true;
    render();
    scrollTo(0, 0);
  }
}

// ---- item window ----
function openItem(key) {
  const i = M.byKey.get(key);
  if (!i) return;
  const gone = i.status.st === "gone";
  const how = i.learned ? `Learned from ${i.learned} “finished” ${i.learned === 1 ? "tap" : "taps"}` : "Starting guess; it learns when you tap Finished";
  dlg.innerHTML = `<div class="stack">
    <div class="head">${pic(i.pic)}<div><h2 id="dlgtitle">${esc(i.name)}</h2><p class="muted">${gone ? "Not in the house" : esc(leftText(i))}</p></div></div>
    <div class="actions">
      <button type="button" class="btn primary" data-act="finished" data-key="${esc(key)}">Finished</button>
      <button type="button" class="btn" data-act="have" data-key="${esc(key)}">Still have it</button>
      <button type="button" class="btn" data-act="buy" data-key="${esc(key)}"${onList(i) ? " disabled" : ""}>${onList(i) ? "On the list" : "Add to shopping list"}</button>
      <button type="button" class="btn" data-act="close">Close</button>
    </div>
    <label><span>Kept in</span><select data-f="move" data-key="${esc(key)}">${ZONES.map(([v, t]) => `<option value="${v}"${i.place === v ? " selected" : ""}>${t}</option>`).join("")}</select></label>
    <p class="small muted">One lasts about ${i.dpu} ${daysWord(i.dpu)}. ${how}.</p>
    <p class="small muted">Bought: ${i.buys.slice(-4).reverse().map((b) => `${niceDay(b.d)} at ${esc(b.s)}${b.q > 1 ? ` (× ${b.q})` : ""}`).join(", ")}</p>
  </div>`;
  if (!dlg.open) dlg.showModal();
  dlg.focus(); // so that no button looks pre-selected
}

async function mark(key, state) {
  const item = M.byKey.get(key);
  const { id } = await post("mark", { key, state });
  dlg.close();
  await refresh();
  toast(state === "finished" ? `${item.name} finished.` : `Kept ${item.name}.`, () => post("mark/undo", { id }).then(refresh));
}

async function addToList(name, key) {
  await post("shopping/add", { name, key });
  await refresh();
  toast(`${name} is on the shopping list.`);
}

const actions = {
  item: (el) => openItem(el.dataset.key),
  close: () => dlg.close(),
  finished: (el) => mark(el.dataset.key, "finished"),
  have: (el) => mark(el.dataset.key, "have"),
  buy: async (el) => {
    const i = M.byKey.get(el.dataset.key);
    const open = dlg.open;
    await addToList(i.name, i.key);
    if (open) openItem(i.key);
  },
  tick: (el) => post("shopping/tick", { id: el.dataset.id, done: el.dataset.done === "1" }).then(refresh),
  unlist: (el) => post("shopping/remove", { id: el.dataset.id }).then(refresh),
  view: (el) => { localStorage.setItem("pantry-shopview", el.dataset.view); render(); },
  unmark: (el) => post("mark/undo", { id: el.dataset.id }).then(refresh),
  delreceipt: (el) => {
    // Two taps instead of a browser dialog.
    if (!el.dataset.sure) { el.dataset.sure = "1"; el.textContent = "Tap again to delete"; return; }
    return post("receipts/delete", { id: el.dataset.id }).then(refresh).then(() => toast("Receipt deleted."));
  },
  sample: () => read(async () => toJpeg(await (await fetch("/demo/receipt.jpg")).blob())),
  discard: () => { review = null; render(); },
  dropline: (el) => { review.lines.splice(Number(el.dataset.n), 1); review.error = ""; render(); },
  addline: () => {
    review.lines.push({ kind: "item", raw: "", name: "", category: "other", place: "cupboard", qty: 1, unit: "piece", amount: null, price: 0, unsure: false });
    render();
    main.querySelector(`[data-n="${review.lines.length - 1}"][data-f="name"]`).focus();
  },
  save: (el) => save(el),
  ideas: async (el) => {
    el.disabled = true;
    el.textContent = "Thinking…";
    const stock = [...M.house].filter((i) => i.place !== "household").sort((a, b) => a.status.left - b.status.left).slice(0, 60).map((i) => ({ key: i.key, name: i.name, daysLeft: i.status.left }));
    try {
      await post("meals", { stock });
    } finally {
      await refresh();
    }
  },
  reset: async () => { review = null; await post("demo/reset", {}); location.hash = "#home"; await refresh(); toast("Demo data reset."); },
};

document.addEventListener("click", async (event) => {
  if (event.target === dlg) return dlg.close();
  const el = event.target.closest("[data-act]");
  if (!el) return;
  try {
    await actions[el.dataset.act](el);
  } catch (error) {
    toast(error.message);
  }
});

document.addEventListener("submit", async (event) => {
  if (event.target.dataset.form !== "list") return;
  event.preventDefault();
  const name = new FormData(event.target).get("name").trim();
  if (!name) return;
  try {
    await addToList(name);
    main.querySelector("[name=name]")?.focus();
  } catch (error) {
    toast(error.message);
  }
});

const asNumber = (v) => {
  const n = Number(String(v).trim().replace(",", "."));
  return String(v).trim() === "" || !Number.isFinite(n) ? null : n;
};

document.addEventListener("change", async (event) => {
  const el = event.target;
  if (el.id === "photo" && el.files?.[0]) {
    const file = el.files[0];
    return read(() => toJpeg(file));
  }
  if (el.dataset.f === "move") {
    try {
      await post("place", { key: el.dataset.key, place: el.value });
      await refresh();
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (!review || !el.dataset.f) return;
  const f = el.dataset.f;
  review.error = "";
  if (el.dataset.n === undefined) {
    review[f] = f === "total" ? asNumber(el.value) : el.value;
    if (f === "date") review.dateGuessed = false;
  } else {
    const line = review.lines[Number(el.dataset.n)];
    line[f] = f === "price" ? asNumber(el.value) ?? 0 : el.value;
    if (f === "name" || f === "category") {
      const hit = C.items.find((c) => [c.name, ...c.also].some((n) => normName(n) === normName(line.name)));
      line.key = hit?.key;
      line.pic = hit?.pic;
    }
    if (f === "category") line.place = C.categories[line.category].place;
    line.unsure = false;
  }
  // Redraw only what changed, so the keyboard focus stays where the user is.
  $("#sum").outerHTML = sumLine();
  if (el.dataset.n !== undefined && f !== "price") {
    const n = el.dataset.n;
    const row = main.querySelector(`[data-line="${n}"]`);
    row.outerHTML = reviewLine(review.lines[Number(n)], Number(n));
  }
});

addEventListener("hashchange", () => {
  if (dlg.open) dlg.close();
  if (tab() !== "add") addError = "";
  render();
  scrollTo(0, 0);
});

// Pick up changes made on another device.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && S && tab() !== "add" && !dlg.open) refresh().catch(() => {});
});

try {
  C = await call("catalog");
  await refresh();
} catch (error) {
  main.innerHTML = `<p class="warn">${esc(error.message)}</p>`;
}
