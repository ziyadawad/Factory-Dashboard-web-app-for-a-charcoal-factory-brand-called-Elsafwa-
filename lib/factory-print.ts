// 🖨️ طباعة المصنع من شباك طباعة المتصفح (أي طابعة متوصلة بالجهاز): A4، أو حراري 80 / 58 مم (عمود واحد وكلام كبير). الإعدادات على الجهاز
// The factory's printing through the browser's print dialog (any printer connected to the device): A4, or thermal 80 / 58 mm (one narrow
// column, big text). The settings live on the device
import type { RepReceipt } from "./rep-types";
import { sackWord, weightText } from "./retail";

export type FactoryPaper = "a4" | "80" | "58";
export interface FactoryPrintSettings {
  paper: FactoryPaper;
  auto: boolean; // 🖨️ شباك الطباعة يفتح لوحده بعد الحفظ - the print dialog opens by itself after saving
  note: string; // سطر بيتطبع آخر كل فاتورة - a line printed at the end of every invoice
}
export const PAPERS: { id: FactoryPaper; label: string; hint: string }[] = [
  { id: "a4", label: "A4", hint: "طابعة ورق عادية" },
  { id: "80", label: "80 مم", hint: "حراري كبير" },
  { id: "58", label: "58 مم", hint: "حراري صغير" },
];
const KEY = "elsafwa:factory:print";
const DEFAULTS: FactoryPrintSettings = { paper: "80", auto: false, note: "" };

export function loadPrintSettings(): FactoryPrintSettings {
  try {
    const s = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<FactoryPrintSettings>;
    return { paper: PAPERS.some((p) => p.id === s.paper) ? s.paper! : DEFAULTS.paper, auto: s.auto === true, note: String(s.note ?? "").slice(0, 160) };
  } catch {
    return DEFAULTS;
  }
}
export function savePrintSettings(s: FactoryPrintSettings) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}

const esc = (t: unknown) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const n = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
const num = (v: number) => `<bdi class="n" dir="ltr">${n(v)}</bdi>`;
const ltr = (t: string) => `<bdi class="n" dir="ltr">${esc(t)}</bdi>`;
const time12 = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "ص" : "م"}` : t;
};
const dmy = (d: string) => d.split("-").reverse().join("/");

// كل الأرقام اللي على الورقة (مرة واحدة للمقاسين) - every figure on the paper (once, for all sizes)
function rowsOf(r: RepReceipt) {
  const collection = r.kind === "collection";
  const pending = r.pendingPay ?? 0;
  const transfer = r.transfer ?? 0;
  const left = Math.max(0, r.remaining - pending);
  const out: { label: string; value: number; strong?: boolean; minus?: boolean }[] = [];
  if (!collection && r.discount > 0) {
    out.push({ label: "قبل الخصم", value: r.subtotal });
    out.push({ label: `الخصم${r.discountReason ? ` (${r.discountReason})` : ""}`, value: r.discount, minus: true });
  }
  out.push({ label: collection ? "مبلغ التحصيل" : "الإجمالي", value: r.total, strong: true });
  for (const p of r.payments ?? []) out.push({ label: p.failed ? `⚠ ${p.text} (ما اتسجلش)` : p.text, value: p.amount });
  if (!collection) {
    out.push({ label: "المدفوع", value: r.paid });
    if (pending > 0) out.push({ label: "دفعة لسه بتتسجل", value: pending });
    if (transfer > 0) out.push({ label: "منه تحويل آجل", value: transfer });
    out.push({ label: "الباقي", value: left, strong: true });
  }
  if ((r.settlementDiscount ?? 0) > 0) out.push({ label: "خصم تسوية", value: r.settlementDiscount!, minus: true });
  const debt: { label: string; value: number; strong?: boolean }[] = [];
  if (r.previousBalance !== null) debt.push({ label: collection ? "المديونية قبل" : "حساب العميل قبل", value: r.previousBalance });
  if (r.newBalance !== null) debt.push({ label: r.balanceNote ?? "مديونية العميل بعد", value: r.newBalance, strong: true });
  return { collection, money: out, debt };
}
const titleOf = (r: RepReceipt) => (r.kind === "collection" ? "إيصال تحصيل" : r.saleKind === "sacks" ? "فاتورة بيع — شكاير" : r.saleKind === "packets" ? "فاتورة بيع — باكتات" : "فاتورة بيع");
const marksOf = (r: RepReceipt) => [r.cancelled ? "ملغية" : "", r.temporary ? "مؤقتة — لسه متسجلتش" : "", r.copy ? "نسخة" : "", r.edited ? "معدّلة" : ""].filter(Boolean).join(" · ");
// 🏪 المصدر على كل فاتورة مصنع - the source on every factory invoice
const sourceOf = (r: RepReceipt) => (r.source ? (r.source === "retail" ? "قطاعي" : "المخزن الرئيسي") : "");
const qtyOf = (i: RepReceipt["items"][number]) => i.unit === "كيلو" ? `${i.sacks ? `${esc(sackWord(i.sacks))} · ` : ""}<bdi class="n" dir="ltr">${weightText(i.qty)}</bdi> كيلو` : `${num(i.qty)}${i.unit ? ` ${esc(i.unit)}` : ""}`;
// ⚖️ سعر الكيلو ممكن يبقى بكسور أكتر (سعر طن ÷ 1000) - a kilo price may have more decimals (a ton price ÷ 1000)
const rateOf = (i: RepReceipt["items"][number]) => (i.unit === "كيلو" ? `<bdi class="n" dir="ltr">${weightText(i.rate)}</bdi>` : num(i.rate));
const qtyName = (r: RepReceipt) => (r.saleKind === "sacks" && r.source !== "retail" && !r.items.some((i) => i.unit) ? "شيكارة" : "الكمية");

const FONT = `font-family:"Cairo Print",Cairo,Tahoma,Arial,sans-serif;`;
const BASE = `*{box-sizing:border-box;margin:0;padding:0}.doc{${FONT}direction:rtl;color:#000;background:#fff;line-height:1.5;-webkit-print-color-adjust:exact;print-color-adjust:exact}.n{font-variant-numeric:tabular-nums;white-space:nowrap}table{width:100%;border-collapse:collapse}`;

function a4(r: RepReceipt, note: string) {
  const { money, debt } = rowsOf(r);
  const marks = marksOf(r);
  const line = (x: { label: string; value: number; strong?: boolean; minus?: boolean }) => `<tr class="${x.strong ? "s" : ""}"><td>${esc(x.label)}</td><td class="v">${x.minus ? "− " : ""}${num(x.value)}</td></tr>`;
  return {
    css: `${BASE}.doc{width:794px;padding:44px 48px;font-size:16px}.head{display:flex;align-items:center;gap:18px;border-bottom:3px solid #E85D04;padding-bottom:16px}.head img{width:92px;height:92px;object-fit:contain}.co{flex:1}.co b{display:block;font-size:28px;line-height:1.3}.co span{font-size:16px;color:#444}.inv{text-align:left;font-size:15px}.inv b{display:block;font-size:20px;color:#B34700}.mark{margin-top:12px;border:2px solid #B00020;color:#B00020;text-align:center;font-weight:700;padding:4px}.who{display:flex;gap:16px;margin:18px 0;border:1px solid #bbb;border-radius:8px;padding:12px 16px}.who div{flex:1}.who small{display:block;color:#555;font-size:13px}.who b{font-size:19px}.items th{background:#1f2937;color:#fff;font-size:15px;padding:8px 10px;text-align:center}.items td{border:1px solid #bbb;padding:8px 10px;text-align:center}.items th:nth-child(2),.items td:nth-child(2){text-align:right}.items thead{display:table-header-group}.items tr{break-inside:avoid}.sum{display:flex;gap:24px;margin-top:18px;align-items:flex-start;break-inside:avoid}.sum>table{flex:1}.sum td{padding:6px 10px;border-bottom:1px solid #ddd}.sum .v{text-align:left;font-weight:700}.sum .s td{font-size:19px;font-weight:800;background:#FFF3E6}.note{margin-top:18px;border-right:4px solid #E85D04;padding:4px 12px;font-size:15px}.sign{display:flex;justify-content:space-between;margin-top:44px;font-size:15px;break-inside:avoid}.sign span{border-top:1px solid #000;padding-top:4px;width:200px;text-align:center}.thx{text-align:center;margin-top:26px;font-weight:700}`,
    html: `<div class="head"><img src="/rep/logo-round.png" alt=""><div class="co"><b>${esc(r.companyName)}</b><span>بيع مباشر من المصنع${sourceOf(r) ? ` — المصدر: <b style="display:inline;font-size:inherit">${sourceOf(r)}</b>` : ""}</span></div><div class="inv"><b>${titleOf(r)}</b>${ltr(r.name)}<br>${ltr(dmy(r.date))} — ${esc(time12(r.time))}</div></div>
${marks ? `<div class="mark">${esc(marks)}</div>` : ""}${r.addTo ? `<div class="note">إضافة على فاتورة ${ltr(r.addTo)}</div>` : ""}
<div class="who"><div><small>العميل</small><b>${esc(r.customerName)}</b></div>${r.customerPhone ? `<div><small>الموبايل</small>${ltr(r.customerPhone)}</div>` : ""}${r.customerAddress ? `<div><small>العنوان</small>${esc(r.customerAddress)}</div>` : ""}</div>
${r.items.length ? `<table class="items"><thead><tr><th>م</th><th>الصنف</th><th>${qtyName(r)}</th><th>السعر</th><th>الإجمالي</th></tr></thead><tbody>${r.items.map((i, k) => `<tr><td>${num(k + 1)}</td><td>${esc(i.name)}</td><td>${qtyOf(i)}</td><td>${rateOf(i)}</td><td><b>${num(i.amount)}</b></td></tr>`).join("")}</tbody></table>` : ""}
<div class="sum"><table>${money.map(line).join("")}</table>${debt.length ? `<table>${debt.map(line).join("")}</table>` : ""}</div>
${r.note ? `<div class="note">${esc(r.note)}</div>` : ""}${note ? `<div class="note" data-note>${esc(note)}</div>` : ""}
<div class="sign"><span>المستلم</span><span>المصنع</span></div><div class="thx">${esc(r.thanks)}</div>`,
  };
}

function thermal(r: RepReceipt, mm: 80 | 58, note: string) {
  const { money, debt } = rowsOf(r);
  const marks = marksOf(r);
  const big = mm === 80;
  const f = (a: number, b: number) => `${big ? a : b}px`;
  const line = (x: { label: string; value: number; strong?: boolean; minus?: boolean }) => `<div class="l ${x.strong ? "s" : ""}"><span>${esc(x.label)}</span><span>${x.minus ? "− " : ""}${num(x.value)}</span></div>`;
  // المنطقة اللي بتتطبع أضيق من الورق (72 من 80، 48 من 58) - the printable strip is narrower than the paper (72 of 80, 48 of 58)
  return {
    css: `${BASE}.doc{width:${mm}mm;padding:2mm ${big ? 4 : 5}mm 5mm;font-size:${f(16, 13.5)};font-weight:600}.c{text-align:center}.c img{width:${f(78, 62)};height:${f(78, 62)};object-fit:contain;filter:grayscale(1) contrast(1.4)}.co{font-size:${f(22, 17)};font-weight:800;line-height:1.35}.t{font-size:${f(18, 15)};font-weight:800;border:2px solid #000;margin:${f(6, 4)} 0;padding:2px}.mark{font-weight:800;border:2px dashed #000;padding:2px;margin-bottom:4px}.hr{border-top:2px dashed #000;margin:${f(7, 5)} 0}.l{display:flex;justify-content:space-between;gap:6px;padding:1px 0}.l span:first-child{min-width:0;overflow-wrap:anywhere}.l span:last-child{flex-shrink:0;font-weight:800}.s{font-size:${f(21, 17)};font-weight:800}.cust{font-size:${f(20, 16)};font-weight:800;overflow-wrap:anywhere}.i{padding:${f(4, 3)} 0;border-bottom:1px solid #000;break-inside:avoid}.i b{display:block;font-size:${f(18, 15)};overflow-wrap:anywhere}.thx{text-align:center;font-weight:800;margin-top:8px}`,
    html: `<div class="c"><img src="/rep/logo-round.png" alt=""><div class="co">${esc(r.companyName)}</div><div class="t">${titleOf(r)}</div>${marks ? `<div class="mark">${esc(marks)}</div>` : ""}</div>
<div class="l"><span>رقم</span><span>${ltr(r.name)}</span></div><div class="l"><span>التاريخ</span><span>${ltr(dmy(r.date))} ${esc(time12(r.time))}</span></div>${sourceOf(r) ? `<div class="l"><span>المصدر</span><span>${sourceOf(r)}</span></div>` : ""}${r.addTo ? `<div class="l"><span>إضافة على</span><span>${ltr(r.addTo)}</span></div>` : ""}
<div class="hr"></div><div class="cust">${esc(r.customerName)}</div>${r.customerPhone ? `<div>${ltr(r.customerPhone)}</div>` : ""}${r.customerAddress ? `<div>${esc(r.customerAddress)}</div>` : ""}<div class="hr"></div>
${r.items.map((i) => `<div class="i"><b>${esc(i.name)}</b><div class="l"><span>${qtyOf(i)} × ${rateOf(i)}</span><span>${num(i.amount)}</span></div></div>`).join("")}
${money.map(line).join("")}${debt.length ? `<div class="hr"></div>${debt.map(line).join("")}` : ""}
${r.note ? `<div class="hr"></div><div>${esc(r.note)}</div>` : ""}${note ? `<div class="hr"></div><div class="c" data-note>${esc(note)}</div>` : ""}<div class="thx">${esc(r.thanks)}</div>`,
  };
}

const PX_MM = 96 / 25.4;
export const paperWidthPx = (p: FactoryPaper) => (p === "a4" ? 794 : Math.round(Number(p) * PX_MM));

// الخط لازم يتعرّف في الصفحة نفسها (الـ shadow مش بيشوف @font-face جواه) - the font is declared on the page itself (a shadow root ignores its own)
function ensureFont() {
  if (document.getElementById("factory-print-font")) return;
  const s = document.createElement("style");
  s.id = "factory-print-font";
  s.textContent = ["arabic", "latin"]
    .map((x) => `@font-face{font-family:"Cairo Print";src:url(/rep/fonts/receipt-cairo-${x}.woff2) format("woff2");font-weight:200 1000;font-display:swap;unicode-range:${x === "arabic" ? "U+0600-06FF,U+0750-077F,U+FB50-FDFF,U+FE70-FEFC,U+200C-200F" : "U+0000-00FF,U+2000-206F,U+2212"}}`)
    .join("");
  document.head.appendChild(s);
}

// 🧾 ارسم الورقة جوه عنصر (shadow: ستايل التطبيق مش بيلمسها) - draw the paper inside an element (a shadow root: the app's styles never touch it)
export async function drawPaper(host: HTMLElement, r: RepReceipt, s: Pick<FactoryPrintSettings, "paper" | "note">): Promise<HTMLElement> {
  ensureFont();
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const { css, html } = s.paper === "a4" ? a4(r, s.note.trim()) : thermal(r, s.paper === "80" ? 80 : 58, s.note.trim());
  root.innerHTML = `<style>${css}</style><div class="doc" data-paper="${s.paper}">${html}</div>`;
  await Promise.all([
    ...[400, 800].flatMap((w) => [document.fonts.load(`${w} 16px "Cairo Print"`, "فاتورة"), document.fonts.load(`${w} 16px "Cairo Print"`, "0123")]).map((p) => p.catch(() => [])),
    ...Array.from(root.querySelectorAll("img")).map((i) => i.decode().catch(() => {})),
  ]);
  return root.querySelector(".doc") as HTMLElement;
}

// 🖨️ اطبع: الورقة بتتحط في الصفحة نفسها والباقي بيستخبى وقت الطباعة (أضمن من iframe على الموبايل)، ومقاس الحراري على طول الفاتورة
// Print: the paper is placed on the page and everything else hides while printing (safer than an iframe on phones); a thermal page is as
// tall as the invoice
export async function printFactory(r: RepReceipt, own?: FactoryPrintSettings): Promise<void> {
  const s = own ?? loadPrintSettings();
  document.getElementById("factory-print")?.remove();
  document.getElementById("factory-print-css")?.remove();
  const host = document.createElement("div");
  host.id = "factory-print";
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:fixed;top:0;left:-3000px;background:#fff";
  document.body.appendChild(host);
  const doc = await drawPaper(host, r, s);
  const page = s.paper === "a4" ? "size:A4 portrait;margin:8mm 0" : `size:${s.paper}mm ${Math.max(60, Math.ceil(doc.getBoundingClientRect().height / PX_MM) + 2)}mm;margin:0`;
  const css = document.createElement("style");
  css.id = "factory-print-css";
  css.textContent = `@page{${page}}@media print{html,body{background:#fff!important;margin:0!important;padding:0!important;height:auto!important;min-height:0!important;overflow:visible!important}body>*:not(#factory-print){display:none!important}#factory-print{position:static!important;left:auto!important;display:block!important}}`;
  document.head.appendChild(css);
  const title = document.title;
  document.title = `${r.name} — ${r.customerName}`.replace(/[\\/:*?"<>|]/g, " "); // اسم ملف الـ PDF - the PDF's file name
  // الموبايل بيرجع قبل ما الشباك يتقفل: التنضيف بعد القفل، أو قبل الطباعة الجاية - phones return before the dialog closes: clean up after it, or before the next print
  const clean = () => {
    document.title = title;
    setTimeout(() => {
      host.remove();
      css.remove();
    }, 1500);
  };
  window.addEventListener("afterprint", clean, { once: true });
  window.print();
}

// الخط جوه الصورة نفسها (data:)، من غيره الكلام بيطلع بخط تاني ويركب على بعضه - the font inside the capture itself (data:); without it the text falls back
// to another font and overlaps
async function embeddedFont(): Promise<string> {
  ensureFont();
  let css = document.getElementById("factory-print-font")!.textContent ?? "";
  for (const url of Array.from(css.matchAll(/url\((\/[^)]+)\)/g), (m) => m[1])) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`font ${res.status}`);
    const blob = await res.blob();
    const data = await new Promise<string>((done, fail) => {
      const f = new FileReader();
      f.onload = () => done(String(f.result));
      f.onerror = () => fail(f.error);
      f.readAsDataURL(blob);
    });
    css = css.replace(`url(${url})`, `url(${data})`);
  }
  return css;
}

// ⬇️ PDF بنفس الورقة المختارة: A4 صورة الورقة نفسها، والحراري صفحة على طول الفاتورة. لو المتصفح مقدرش يصور الورقة = صورة الإيصال
// The chosen paper as a PDF: A4 = the paper itself, thermal = one page as tall as the invoice. If the browser can't capture the paper, the
// receipt picture is used
export async function factoryPdf(r: RepReceipt, picture: Blob): Promise<File> {
  const s = loadPrintSettings();
  const { jsPDF } = await import("jspdf");
  const mm = s.paper === "a4" ? 210 : Number(s.paper);
  let canvas: HTMLCanvasElement | null = null;
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;top:0;left:-3000px;background:#fff";
  document.body.appendChild(host);
  try {
    const doc = await drawPaper(host, r, s);
    const { toCanvas } = await import("html-to-image");
    const options = { pixelRatio: 2, backgroundColor: "#ffffff", fontEmbedCSS: await embeddedFont() };
    await toCanvas(doc, options).catch(() => null); // آيفون: أول مرة اللوجو بيطلع فاضي - iPhone: the first pass misses the logo
    canvas = await toCanvas(doc, options);
  } catch (e) {
    console.warn("[factory] paper capture failed, using the receipt picture:", e);
  } finally {
    host.remove();
  }
  if (!canvas) {
    const bitmap = await createImageBitmap(picture);
    canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [bitmap.width, bitmap.height];
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  }
  const a4Page = s.paper === "a4";
  const tall = (canvas.height / canvas.width) * mm;
  const pageMm = a4Page ? 297 : tall;
  const pdf = new jsPDF({ unit: "mm", format: [mm, pageMm], orientation: mm > pageMm ? "l" : "p", compress: true });
  // فاتورة أطول من A4: كل صفحة بحتتها - longer than one A4: each page shows its slice
  for (let top = 0, page = 0; page === 0 || top < tall - 2; top += pageMm, page++) {
    if (page) pdf.addPage([mm, pageMm], mm > pageMm ? "l" : "p");
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, -top, mm, tall);
  }
  return new File([pdf.output("blob")], `${r.name}.pdf`, { type: "application/pdf" });
}
export function saveFile(file: File) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
