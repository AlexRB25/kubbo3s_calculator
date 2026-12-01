// Capturas de Google Play de Kubbo3D: la app real (export web de la versión subida) con un taller FICTICIO.
import http from "http"; import fs from "fs"; import path from "path"; import { createRequire } from "module";
const pp = createRequire("C:/Users/AlexR/AppData/Roaming/npm/node_modules/hyperframes/package.json")("puppeteer-core");
process.chdir("C:/Users/AlexR/source/kubbo3d-capturas");
const D = "mobile/dist", OUT = "salida"; fs.mkdirSync(OUT, { recursive: true });
const T = new Date(2026, 10, 24, 12);
const at = (d) => { const x = new Date(T); x.setDate(x.getDate() - d); return x.toISOString(); };
const dt = (d) => at(d).slice(0, 10);
const pr = (id, name, w, h, m) => ({ id, name, brand: "Taller", model: name, device_id: "", catalog_id: null, power_watts: w, hourly_cost: h, print_minutes: m, initial_minutes: 6000, purchase_price: 8500, life_hours: 4000, notes: "" });
const printers = [pr("p1", "Impresora 01", 110, 2.1, 28400), pr("p2", "Impresora 02", 110, 2.1, 19300), pr("p3", "Impresora 03", 150, 3, 9800)];
const fi = (id, material, color, hex, st, c, x = []) => ({ id, brand: "", material, color, color_hex: hex, extra_colors: x, glow: false, supplier_id: null, stock_g: st, cost_per_kg: c, avg_cost_per_g: c / 1000, low_stock_g: 250, notes: "", image_url: null, catalog_id: null });
const filaments = [fi("f1", "PLA", "Negro", "#222222", 2350, 310), fi("f2", "PLA", "Blanco", "#f4f4f4", 1680, 310), fi("f3", "PLA", "Turquesa", "#19b5c9", 940, 335), fi("f4", "PLA", "Naranja", "#ff7a1a", 180, 335), fi("f5", "PLA Seda", "Dorado", "#d9a827", 1120, 390), fi("f6", "PETG", "Gris", "#8a9299", 760, 345), fi("f7", "PLA Seda", "Arcoíris", "#ff4d6d", 530, 420, ["#ffd166", "#06d6a0", "#118ab2"])];
const channels = [["c1", "Venta directa", 0], ["c2", "Mercado Libre", 15], ["c3", "TikTok Shop", 8]].map(([id, name, commission_pct], i) => ({ id, name, commission_pct, tax_pct: 0, taxes: [], carrier_ids: [], fixed_fee: 0, shipping_cost: 0, sort: i }));
const u = (filament_id, grams) => ({ filament_id, grams });
const P = (id, name, sku, min, fil, stock, price, printer, img) => ({ id, name, sku, description: "", length_mm: 120, width_mm: 90, height_mm: 80, pack_margin_mm: 10, image_path: img, print_minutes: min, extra_cost: 5, stock, filaments: fil, printer_ids: printer, materials: [], processes: [], image_paths: [], categories: ["Hogar"], parts: [], plates: printer.map((q) => ({ printer_id: q, name: "Placa 1", minutes: min, grams: Object.fromEntries(fil.map((f) => [f.filament_id, f.grams])) })), part_stock: {}, prices: { c1: price, c2: Math.round(price * 1.25), c3: Math.round(price * 1.15) }, packaging_id: "b1", links: {}, in_catalog: true, price_levels: null });
const products = [P("a1", "Maceta geométrica", "MAC-01", 260, [u("f3", 96), u("f2", 14)], 12, 139, ["p1", "p2"], "mac"), P("a2", "Organizador de escritorio", "ORG-02", 390, [u("f1", 148)], 6, 189, ["p1"], "org"), P("a3", "Soporte para celular", "SOP-03", 95, [u("f4", 38)], 18, 79, ["p2"], "sop"), P("a4", "Lámpara de luna", "LAM-04", 540, [u("f2", 165)], 4, 299, ["p3"], "lam"), P("a5", "Llavero personalizado", "LLA-05", 35, [u("f5", 12)], 43, 45, ["p2"], "lla"), P("a6", "Florero espiral", "FLO-06", 310, [u("f7", 112)], 7, 169, ["p1"], "flo")];
const cst = { a1: 53, a2: 73, a3: 25, a4: 103, a5: 12, a6: 71 };
const sales = [["a3", "c2", 2, 1], ["a1", "c1", 1, 1], ["a4", "c2", 1, 2], ["a5", "c1", 12, 3], ["a6", "c3", 2, 4], ["a2", "c2", 1, 6], ["a1", "c3", 3, 8], ["a3", "c1", 4, 10], ["a4", "c1", 1, 12], ["a5", "c3", 8, 14], ["a2", "c1", 2, 16], ["a6", "c2", 1, 19]].map(([p, c, q, d], i) => {
  const a = products.find((x) => x.id === p), ch = channels.find((x) => x.id === c), up = a.prices[c], fees = +(up * q * ch.commission_pct / 100).toFixed(2), pk = c === "c1" ? 0 : 9;
  return { id: "s" + i, product_id: p, product_name: a.name, channel_id: c, channel_name: ch.name, quantity: q, unit_price: up, fees, shipping_cost: 0, unit_cost: cst[p], packaging_cost: pk, list_price: up, profit: +(up * q - fees - cst[p] * q - pk).toFixed(2), notes: "", sold_at: at(d) };
});
const jobs = [["a4", "p3", "printing", 1, 0], ["a1", "p1", "printing", 2, 0], ["a3", "p2", "done", 6, 1], ["a5", "p2", "done", 20, 1], ["a2", "p1", "done", 1, 2], ["a6", "p1", "done", 2, 3], ["a3", "p2", "done", 6, 4], ["a4", "p3", "failed", 1, 5], ["a1", "p1", "done", 4, 6]].map(([p, m, st, q, d], i) => {
  const a = products.find((x) => x.id === p);
  return { id: "j" + i, product_id: p, product_name: a.name, printer_id: m, quantity: q, good_quantity: st === "failed" ? 0 : q, status: st, minutes: a.print_minutes * q, notes: "", created_at: at(d), plate: null, print_job_filaments: a.filaments.map((f) => ({ filament_id: f.filament_id, filament_name: "", grams: f.grams * q, cost: f.grams * q * 0.32 })) };
});
const expenses = [["filament", 620, 2], ["electricity", 540, 7], ["packaging", 210, 10]].map(([category, amount, d], i) => ({ id: "e" + i, category, amount, note: "", spent_at: dt(d), supplier_id: null, printer_id: null, filament_id: null, grams: null, material_id: null, quantity: null, maintenance_id: null }));
const quotes = [["Cafetería Luna", "accepted", [["Letrero con logo", 1, 850], ["Servilletero", 10, 95]]], ["Papelería Colibrí", "pending", [["Organizador de escritorio", 8, 170]]], ["Estudio Norte", "accepted", [["Llavero personalizado", 60, 32]]], ["Vivero El Jardín", "pending", [["Maceta geométrica", 20, 115]]], ["Escuela Horizonte", "pending", [["Medalla con listón", 40, 38]]]].map(([n, st, it], i) => ({ id: "q" + i, number: 28 - i, client_name: n, client_email: "", client_phone: "", client_city: "", items: it.map(([name, quantity, unit_price]) => ({ name, detail: "", quantity, unit_price })), currency: "MXN", discount_pct: 0, tax_pct: 0, shipping: 0, payment_terms: "", delivery: "", notes: "", valid_until: "2026-12-10", status: st, created_at: at(i * 2 + 1), updated_at: at(i) }));
const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email: "demo@example.com", app_metadata: {}, user_metadata: {}, created_at: at(90) };
const profile = { id: user.id, email: user.email, name: "Demo", business_name: "Taller Demo", kwh_price: 2.8, margin_pct: 50, price_levels: null, currency: "MXN", waste_rules: [], overheads: [], overhead_pieces: 0, active_shop: null, quote_settings: {}, client_fields: {}, number_format: {} };
const TB = { printers, filaments, channels, products, sales, print_jobs: jobs, expenses, quotes, packaging: [{ id: "b1", name: "Caja chica", kind: "box", length_mm: 160, width_mm: 120, height_mm: 100, cost: 9, stock: 60, weight_g: 80, notes: "" }] };
const sh = {
  mac: '<path d="M55 95h90l-14 70H69z" fill="#19b5c9"/><path d="M100 95C70 70 75 40 98 30c8 25 8 45 2 65zM100 95c25-15 45-25 45-55-25 5-42 25-45 55z" fill="#3fae5a"/>',
  org: '<path d="M60 60h10v45H60zM95 45h10v60H95zM130 65h10v40h-10z" fill="#f5b83d"/><path d="M35 100h130v60H35z" fill="#333a40"/>',
  sop: '<path d="M60 160h90v-14H85L70 60H56z" fill="#ff7a1a"/><rect x="85" y="35" width="55" height="108" rx="8" transform="rotate(8 105 90)" fill="#2b3238"/>',
  lam: '<circle cx="100" cy="88" r="58" fill="#f2d98b"/><circle cx="80" cy="75" r="11" fill="#e0c46d"/><circle cx="120" cy="105" r="15" fill="#e0c46d"/><path d="M65 165h70l-12-22H77z" fill="#7a5230"/>',
  lla: '<circle cx="66" cy="62" r="22" fill="none" stroke="#8a9299" stroke-width="8"/><rect x="72" y="78" width="80" height="60" rx="14" fill="#d9a827"/>',
  flo: '<path d="M75 40h50c-5 40 25 60 12 120H63C50 100 80 80 75 40z" fill="#ff4d6d"/><path d="M62 115l74-22M62 143l76-22M76 78l48-15" stroke="#ffd166" stroke-width="8"/>',
};
http.createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, "http://x").pathname);
  for (const k of ["origin", "headers", "methods"]) r.setHeader("access-control-allow-" + k, "*");
  if (q.method === "OPTIONS") return r.end();
  const J = (o) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify(o)); };
  if (p.startsWith("/auth/")) return J(user);
  if (p === "/rest/v1/rpc/my_shop") return J({ shop_id: user.id, role: "owner", shops: [], seats: null });
  if (p.startsWith("/rest/v1/rpc/")) return J(null);
  if (p === "/rest/v1/profiles") return J(/pgrst.object/.test(q.headers.accept || "") ? profile : [profile]);
  if (p.startsWith("/rest/v1/")) return J(TB[p.slice(9)] ?? []);
  if (p.startsWith("/storage/")) { r.setHeader("content-type", "image/svg+xml"); return r.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#e9eef0"/>${sh[p.split("/").pop()] || ""}</svg>`); }
  let f = path.join(D, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(D, "index.html");
  r.setHeader("content-type", { ".js": "text/javascript", ".html": "text/html", ".png": "image/png", ".ttf": "font/ttf", ".css": "text/css" }[path.extname(f)] || "application/octet-stream");
  r.end(fs.readFileSync(f));
}).listen(4599);
const b = await pp.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--lang=es-MX"] });
const pg = await b.newPage(); pg.on("pageerror", (e) => console.log("ERR", e.message.slice(0, 200)));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const ses = { access_token: b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: user.id, exp: 4e9, role: "authenticated" }) + ".eA", refresh_token: "x", token_type: "bearer", expires_in: 1e8, expires_at: 4e9, user };
await pg.evaluateOnNewDocument((s, t) => {
  try { localStorage.setItem("sb-localhost-auth-token", JSON.stringify(s)); localStorage.setItem("kubbo3d.welcomeSeen", "1"); localStorage.setItem("kubbo3d.setupHidden", "1"); } catch {}
  const R = Date, off = t - R.now();
  globalThis.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + off); } static now() { return R.now() + off; } };
}, ses, +T);
await pg.setViewport({ width: 412, height: 780, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true });
const go = [["inicio", "/", "Todo tu taller en una pantalla"], ["producto", "/producto/a1", "El costo real de cada pieza"], ["canales", "/producto/a1", "Cuánto ganas en cada canal", 640], ["productos", "/productos", "Productos, costo y stock"], ["filamento", "/filamento", "Cuánto filamento te queda"], ["impresiones", "/impresiones", "Registra cada impresión"], ["ventas", "/ventas", "Tus ventas y su ganancia"], ["cotizaciones", "/cotizaciones", "Cotiza a tus clientes"]];
const css = "*{margin:0;box-sizing:border-box}body{background:linear-gradient(160deg,#0e7f8c,#101315 75%);font-family:Segoe UI,Arial;color:#fff;overflow:hidden}";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
for (const [k, url, cap, sc] of go) {
  await pg.goto("http://localhost:4599" + url, { waitUntil: "load" }); await wait(3000);
  await pg.addStyleTag({ content: "[role=tablist]{height:66px!important;padding-bottom:8px!important}[role=tab] *{font-size:9.5px;overflow:visible!important}[role=tab] [style*=\"font-family: ionicons\"]{font-size:24px!important}" }); await wait(300);
  if (sc) { await pg.evaluate((y) => { for (const e of document.querySelectorAll("*")) if (e.scrollHeight > e.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = y; }, sc); await wait(500); }
  const img = await pg.screenshot({ encoding: "base64" }); n++;
  const q = await b.newPage();
  for (const [s, w, h, ph] of [["telefono", 1080, 1920, 1600], ["tableta", 1440, 2560, 2140]]) {
    await q.setViewport({ width: w, height: h });
    await q.setContent(`<style>${css}h1{height:${h - ph - 50}px;display:flex;align-items:center;justify-content:center;text-align:center;font-size:${w * 0.062}px;padding:0 ${w * 0.05}px}img{display:block;margin:auto;height:${ph}px;border-radius:40px;border:6px solid #2e363b}</style><h1>${cap}</h1><img src="data:image/png;base64,${img}">`);
    fs.mkdirSync(`${OUT}/${s}`, { recursive: true }); await q.screenshot({ path: `${OUT}/${s}/${n}-${k}.png` });
  }
  if (n === 1) {
    const lg = "data:image/png;base64," + fs.readFileSync("mobile/assets/images/icon.png").toString("base64");
    await q.setViewport({ width: 1024, height: 500 });
    await q.setContent(`<style>${css}.t{position:absolute;left:70px;top:95px;width:520px}.t img{width:120px;border-radius:28px}h1{font-size:62px}p{font-size:32px;line-height:1.25;color:#d9f3f6}.s{position:absolute;right:70px;top:50px;width:340px;border-radius:26px;border:4px solid #2e363b}</style><div class=t><img src="${lg}"><h1>Kubbo3D</h1><p>Calcula, controla y vende tus impresiones 3D</p></div><img class=s src="data:image/png;base64,${img}">`);
    await q.screenshot({ path: OUT + "/destacada_1024x500.png" });
    await q.setViewport({ width: 512, height: 512 });
    await q.setContent(`<style>*{margin:0}img{display:block}</style><img width=512 height=512 src="${lg}">`);
    await q.screenshot({ path: OUT + "/icono_512.png" });
  }
  await q.close();
}
await b.close(); process.exit(0);
