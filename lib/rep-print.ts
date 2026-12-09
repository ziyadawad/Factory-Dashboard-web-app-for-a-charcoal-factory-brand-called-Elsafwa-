"use client";

// الطباعة الحرارية لتطبيق المناديب (المتصفح بس): الفاتورة بتترسم صورة على canvas (عربي RTL بخط Cairo، عشان الطابعات
// الصيني مش بتعرف تكتب عربي)، وبتتبعت ESC/POS raster (GS v 0) على Bluetooth (BLE) أو USB، حتة حتة.
// 58mm = 384 نقطة، 80mm = 576 نقطة (203 dpi). وفيه "طباعة عادية" (window.print) و"مشاركة PDF" لو مفيش طابعة
// Thermal printing for the rep app (browser only): the receipt is drawn as an image on a canvas (Arabic RTL in Cairo,
// since cheap printers can't render Arabic) and sent as ESC/POS raster (GS v 0) over Bluetooth (BLE) or USB, in chunks.
// 58 mm = 384 dots, 80 mm = 576 dots (203 dpi). Plus a normal print (window.print) and "share PDF" without a printer

import QRCode from "qrcode";
import { dashboardConfig } from "@/config/dashboard.config";
import { formatTime12 } from "./format";
import { RepReceipt } from "./rep-types";

export type PaperWidth = 58 | 80;
export type PrinterKind = "bluetooth" | "usb";
export type SavedPrinter = { kind: PrinterKind; id: string; name: string; vendorId?: number; productId?: number };

const SETTINGS_KEY = "elsafwa:rep:printer";
const PAPER_KEY = "elsafwa:rep:paper";
export const dotsFor = (paper: PaperWidth) => (paper === 80 ? 576 : 384);

export function loadPaper(): PaperWidth {
  try {
    return window.localStorage.getItem(PAPER_KEY) === "80" ? 80 : 58;
  } catch {
    return 58;
  }
}
export function savePaper(paper: PaperWidth) {
  try {
    window.localStorage.setItem(PAPER_KEY, String(paper));
  } catch {}
}
export function loadPrinter(): SavedPrinter | null {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    return raw ? (JSON.parse(raw) as SavedPrinter) : null;
  } catch {
    return null;
  }
}
function savePrinter(p: SavedPrinter | null) {
  try {
    if (p) window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(p));
    else window.localStorage.removeItem(SETTINGS_KEY);
  } catch {}
}

// ===== أنواع Web Bluetooth / WebUSB (مش في lib.dom) - minimal Web Bluetooth / WebUSB types (not in lib.dom) =====
type BtCharacteristic = {
  properties: { write: boolean; writeWithoutResponse: boolean };
  writeValue: (data: BufferSource) => Promise<void>;
  writeValueWithResponse?: (data: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
};
type BtService = { getCharacteristics: () => Promise<BtCharacteristic[]> };
type BtServer = { connected: boolean; getPrimaryServices: () => Promise<BtService[]>; disconnect: () => void };
type BtDevice = { id: string; name?: string; gatt?: { connect: () => Promise<BtServer>; connected: boolean } };
type Bluetooth = { requestDevice: (o: unknown) => Promise<BtDevice>; getDevices?: () => Promise<BtDevice[]> };
type UsbEndpoint = { endpointNumber: number; direction: "in" | "out"; type: string };
type UsbInterface = { interfaceNumber: number; alternate: { endpoints: UsbEndpoint[] } };
type UsbDevice = {
  productName?: string; vendorId: number; productId: number; opened: boolean; serialNumber?: string;
  configuration: { interfaces: UsbInterface[] } | null;
  open: () => Promise<void>; selectConfiguration: (n: number) => Promise<void>; claimInterface: (n: number) => Promise<void>;
  transferOut: (ep: number, data: BufferSource) => Promise<unknown>;
};
type Usb = { requestDevice: (o: unknown) => Promise<UsbDevice>; getDevices: () => Promise<UsbDevice[]> };

const nav = () => (typeof navigator === "undefined" ? {} : (navigator as unknown as { bluetooth?: Bluetooth; usb?: Usb }));
export const bluetoothSupported = () => !!nav().bluetooth;
// آيفون / آيباد (الآيباد الجديد بيقول إنه ماك، فبنشوف اللمس) - iPhone / iPad (new iPads report a Mac, so check touch)
export function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
// آيفون من غير Web Bluetooth (Safari / Chrome) = لازم Bluefy - an iPhone without Web Bluetooth = needs Bluefy
export const needsBluefy = () => isIOS() && !bluetoothSupported();
export const usbSupported = () => !!nav().usb;

// خدمات BLE المشهورة في الطابعات الحرارية - well-known BLE services of thermal printers
const BLE_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "0000fee7-0000-1000-8000-00805f9b34fb",
  "0000ae30-0000-1000-8000-00805f9b34fb",
  "0000ae00-0000-1000-8000-00805f9b34fb",
  "0000af30-0000-1000-8000-00805f9b34fb",
];

type Link = { kind: "bluetooth"; ch: BtCharacteristic; server: BtServer } | { kind: "usb"; device: UsbDevice; ep: number };
let link: Link | null = null;

async function bluetoothLink(device: BtDevice): Promise<Link> {
  if (!device.gatt) throw new Error("الجهاز ده مش طابعة Bluetooth");
  const server = await device.gatt.connect();
  const services = await server.getPrimaryServices();
  for (const s of services) {
    for (const ch of await s.getCharacteristics().catch(() => [] as BtCharacteristic[])) {
      if (ch.properties.write || ch.properties.writeWithoutResponse) return { kind: "bluetooth", ch, server };
    }
  }
  server.disconnect();
  throw new Error("الطابعة دي مش بتقبل كتابة على BLE — لازم طابعة BLE (مش Bluetooth Classic بس)");
}

async function usbLink(device: UsbDevice): Promise<Link> {
  if (!device.opened) await device.open();
  if (!device.configuration) await device.selectConfiguration(1);
  for (const intf of device.configuration?.interfaces ?? []) {
    const ep = intf.alternate.endpoints.find((e) => e.direction === "out" && e.type === "bulk");
    if (!ep) continue;
    await device.claimInterface(intf.interfaceNumber).catch(() => {});
    return { kind: "usb", device, ep: ep.endpointNumber };
  }
  throw new Error("مفيش مخرج طباعة في جهاز الـ USB ده");
}

// اختيار طابعة جديدة (لازم بعد ضغطة) - pick a new printer (needs a tap)
export async function pickPrinter(kind: PrinterKind): Promise<SavedPrinter> {
  if (kind === "bluetooth") {
    const bt = nav().bluetooth;
    if (!bt) throw new Error(isIOS() ? "عشان تطبع من الآيفون: افتح الأبلكيشن من متصفح Bluefy" : "المتصفح ده مفيهوش Bluetooth — استخدم Chrome على أندرويد");
    const device = await bt.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
    link = await bluetoothLink(device);
    const saved = { kind, id: device.id, name: device.name || "طابعة Bluetooth" };
    savePrinter(saved);
    return saved;
  }
  const usb = nav().usb;
  if (!usb) throw new Error("المتصفح ده مفيهوش USB");
  const device = await usb.requestDevice({ filters: [] });
  link = await usbLink(device);
  const saved = { kind, id: `${device.vendorId}:${device.productId}:${device.serialNumber ?? ""}`, name: device.productName || "طابعة USB", vendorId: device.vendorId, productId: device.productId };
  savePrinter(saved);
  return saved;
}

export function forgetPrinter() {
  if (link?.kind === "bluetooth") link.server.disconnect();
  link = null;
  savePrinter(null);
}

// نرجع للطابعة المحفوظة من غير ما نسأل (لو المتصفح بيسمح) - reconnect to the saved printer without a prompt (if allowed)
async function ensureLink(): Promise<Link> {
  if (link?.kind === "bluetooth" && link.server.connected) return link;
  if (link?.kind === "usb" && link.device.opened) return link;
  const saved = loadPrinter();
  if (!saved) throw new NoPrinterError("مفيش طابعة متوصلة — اختار طابعة من الإعدادات");
  if (saved.kind === "bluetooth") {
    const devices = (await nav().bluetooth?.getDevices?.().catch(() => [])) ?? [];
    const device = devices.find((d) => d.id === saved.id);
    // Bluefy (آيفون) مش بيفتكر الطابعة بعد ما الصفحة تتقفل - Bluefy (iPhone) doesn't remember the printer after a reload
    if (!device) throw new NoPrinterError("وصّل الطابعة تاني (اضغط \"اختار طابعة\" في الإعدادات)");
    link = await bluetoothLink(device);
    return link;
  }
  const devices = (await nav().usb?.getDevices().catch(() => [])) ?? [];
  const device = devices.find((d) => d.vendorId === saved.vendorId && d.productId === saved.productId);
  if (!device) throw new NoPrinterError("وصّل طابعة الـ USB تاني");
  link = await usbLink(device);
  return link;
}
export class NoPrinterError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// بيبعت الأوامر حتة حتة: كل حتة ≤ 180 بايت ومستنيين ردها (writeValueWithResponse لو موجود) عشان ولا بايت يضيع —
// بايت واحد ضايع في نص الصورة بيخلي الطابعة تطبع الباقي حروف عشوائية. bandEnds = آخر كل شريحة (راحة صغيرة بعدها)
// Sends the commands piece by piece: each ≤ 180 bytes and awaited (writeValueWithResponse when available) so no byte is
// lost — one lost byte mid-image makes the printer print the rest as random characters. bandEnds = where each band ends
async function send(bytes: Uint8Array, bandEnds: number[] = []) {
  const l = await ensureLink();
  if (l.kind === "usb") {
    for (let i = 0; i < bytes.length; i += 4096) await l.device.transferOut(l.ep, bytes.slice(i, i + 4096));
    return;
  }
  const ch = l.ch;
  const withResponse = ch.properties.write;
  const write = withResponse
    ? (part: Uint8Array<ArrayBuffer>) => (ch.writeValueWithResponse ? ch.writeValueWithResponse(part) : ch.writeValue(part))
    : (part: Uint8Array<ArrayBuffer>) => (ch.writeValueWithoutResponse ? ch.writeValueWithoutResponse(part) : ch.writeValue(part));
  // من غير رد (الطابعة مش بتدعم غيره): حتت أصغر وراحة بعد كل حتة - without response (all the printer offers): smaller
  // pieces and a pause after each
  const size = withResponse ? 180 : isIOS() ? 100 : 120;
  const pause = withResponse ? 0 : isIOS() ? 30 : 15;
  const ends = [...bandEnds, bytes.length];
  let start = 0;
  for (const end of ends) {
    for (let i = start; i < end; i += size) {
      await write(bytes.slice(i, Math.min(i + size, end)));
      if (pause) await sleep(pause);
    }
    start = end;
    await sleep(withResponse ? 4 : 20); // راحة صغيرة بين الشرايح - a short pause between bands
  }
}

// ===== الرسم - drawing =====
const FONT = '"Cairo Variable", "Cairo", Arial, sans-serif';
const nf = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });

let logoPromise: Promise<HTMLImageElement | null> | null = null;
function logo(): Promise<HTMLImageElement | null> {
  logoPromise ??= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = "/rep/logo-round.png";
  });
  return logoPromise;
}

async function fontsReady() {
  try {
    await Promise.all([document.fonts.load(`700 24px ${FONT}`, "ا"), document.fonts.load(`800 24px ${FONT}`, "ا")]);
  } catch {}
}

// الصورة بتتقص لحد آخر سطر، والارتفاع بيتكمل لمضاعف 24 (الشرايح كلها 24 سطر) - cut the image at the last line, height
// padded up to a multiple of 24 (every band is 24 rows)
function finish(big: HTMLCanvasElement, y: number): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = big.width;
  out.height = Math.max(24, Math.ceil(y / 24) * 24);
  const oc = out.getContext("2d")!;
  oc.fillStyle = "#fff";
  oc.fillRect(0, 0, out.width, out.height);
  oc.drawImage(big, 0, 0);
  return out;
}

// 🧪 طباعة تجربة صغيرة: 3 سطور بس (من غير ما الورق يضيع) - a small test: 3 short lines only (no wasted paper)
export async function renderSmallTest(paper: PaperWidth): Promise<HTMLCanvasElement> {
  await fontsReady();
  const W = dotsFor(paper);
  const s = W / 384;
  const big = document.createElement("canvas");
  big.width = W;
  big.height = Math.round(200 * s);
  const c = big.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, W, big.height);
  c.fillStyle = "#000";
  c.direction = "rtl";
  c.textBaseline = "top";
  c.textAlign = "center";
  let y = Math.round(6 * s);
  for (const [text, px] of [["تجربة طباعة", 26], ["مصنع الصفوة للفحم", 22], ["١٢٣٤٥ — 12345 — ABC", 20]] as const) {
    c.font = `800 ${Math.round(px * s)}px ${FONT}`;
    c.fillText(text, W / 2, y);
    y += Math.round(px * s * 1.5);
  }
  return finish(big, y);
}

// الفاتورة صورة أبيض وأسود بعرض الورق - the receipt as a black-and-white image the width of the paper
// width = عرض تاني للصورة (ملف 4Barcode بدقة أعلى)؛ من غيره = نقط الطابعة بالظبط (البلوتوث)
// width = another image width (the sharper 4Barcode file); without it = the printer's exact dots (Bluetooth)
export async function renderReceipt(r: RepReceipt, paper: PaperWidth, width?: number): Promise<HTMLCanvasElement> {
  await fontsReady();
  const W = width ?? dotsFor(paper);
  const s = W / 384; // المقاس على 58mm - sizes are tuned for 58 mm
  const M = Math.round(10 * s);
  const big = document.createElement("canvas");
  big.width = W;
  big.height = Math.round(2300 * s + r.items.length * 90 * s + (r.payments?.length ?? 0) * 90 * s + (r.customerAddress?.length ?? 0) * 2 * s);
  const c = big.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, W, big.height);
  c.fillStyle = "#000";
  c.direction = "rtl";
  c.textBaseline = "top";
  let y = M;
  // الخط تقيل دايما (700 / 800) عشان يطلع أسود مليان - always a heavy weight so it prints solid black
  const font = (px: number, weight = 400) => (c.font = `${weight >= 800 ? 800 : 700} ${Math.round(px * s)}px ${FONT}`);
  const line = (thick = 2) => {
    c.fillRect(M, y, W - 2 * M, Math.max(1, Math.round(thick * s)));
    y += Math.round(10 * s);
  };
  const center = (text: string, px: number, weight = 400) => {
    font(px, weight);
    c.textAlign = "center";
    c.fillText(text, W / 2, y);
    y += Math.round(px * s * 1.5);
  };
  // سطر: عنوان يمين وقيمة شمال - a row: label right, value left
  const row = (label: string, value: string, px = 20, weight = 400) => {
    font(px, weight);
    // الكلام مايدخلش على الرقم (ورق 58 مم) - the label never runs into the number (58 mm paper)
    const valueW = c.measureText(value).width;
    c.textAlign = "right";
    c.fillText(label, W - M, y, Math.max(40, W - 2 * M - valueW - 12 * s));
    c.direction = "ltr";
    c.textAlign = "left";
    c.fillText(value, M, y);
    c.direction = "rtl";
    y += Math.round(px * s * 1.45);
  };

  const img = await logo();
  if (img) {
    const size = Math.round(110 * s);
    c.drawImage(img, (W - size) / 2, y, size, size);
    y += size + Math.round(6 * s);
  }
  center(r.companyName, 26, 800);
  if (r.temporary) {
    // فاتورة مؤقتة: شريط أسود بكلام أبيض - a temporary invoice: a black band with white text
    const h = Math.round(44 * s);
    c.fillRect(M, y, W - 2 * M, h);
    c.fillStyle = "#fff";
    font(20, 800);
    c.textAlign = "center";
    c.fillText("فاتورة مؤقتة — لسه ما اتسجلتش", W / 2, y + Math.round(6 * s));
    c.fillStyle = "#000";
    y += h + Math.round(8 * s);
  }
  if (r.cancelled) center("— ملغية —", 24, 800);
  if (r.copy) {
    // 🖨️ إعادة طباعة: "نسخة" في شريط أسود - a reprint: "نسخة" in a black band
    const h = Math.round(40 * s);
    c.fillRect(M, y, W - 2 * M, h);
    c.fillStyle = "#fff";
    font(22, 800);
    c.textAlign = "center";
    c.fillText("— نسخة —", W / 2, y + Math.round(4 * s));
    c.fillStyle = "#000";
    y += h + Math.round(8 * s);
  }
  line();
  center(`فاتورة رقم`, 18);
  font(22, 800);
  c.direction = "ltr";
  c.textAlign = "center";
  c.fillText(r.name, W / 2, y);
  c.direction = "rtl";
  y += Math.round(34 * s);
  y += Math.round(4 * s);
  row("التاريخ", `${r.date}  ${formatTime12(r.time, true)}`, 19);
  row("المندوب", "", 19);
  y -= Math.round(19 * s * 1.45);
  font(19, 800);
  c.textAlign = "left";
  c.fillText(`${r.repName} — ${r.van}`, M, y);
  y += Math.round(19 * s * 1.45);
  // العميل: الاسم في نفس سطر «العميل:» (تقيل وأكبر 1.3×، والطويل بيكمل تحته بعرض الورقة)، والعنوان تحته بالمقاس العادي
  // The customer: the name on the SAME row as «العميل:» (bold, 1.3×; a long one continues full width below), the
  // address under it in the normal size
  font(19);
  c.textAlign = "right";
  c.fillText("العميل:", W - M, y + Math.round(5 * s));
  const nameX = W - M - c.measureText("العميل:").width - Math.round(8 * s);
  const nameMax = nameX - M;
  font(25, 800);
  const nameLines: string[] = [];
  {
    let cur = "";
    for (const w of (r.customerName || "—").split(/\s+/)) {
      const next = cur ? `${cur} ${w}` : w;
      if (c.measureText(next).width > (nameLines.length ? W - 2 * M : nameMax) && cur) {
        nameLines.push(cur);
        cur = w;
      } else cur = next;
    }
    if (cur) nameLines.push(cur);
  }
  const shown = nameLines.length > 3 ? [...nameLines.slice(0, 2), nameLines.slice(2).join(" ")] : nameLines;
  shown.forEach((l, k) => {
    c.fillText(l, k === 0 ? nameX : W - M, y, k === 0 ? nameMax : W - 2 * M);
    y += Math.round(25 * s * 1.4);
  });
  // العنوان تحت الاسم (بيكمل في سطور) - the address under the name (wraps)
  if (r.customerAddress) {
    font(17);
    c.textAlign = "right";
    let cur = "";
    for (const w of r.customerAddress.split(" ")) {
      const next = cur ? `${cur} ${w}` : w;
      if (c.measureText(next).width > W - 2 * M && cur) {
        c.fillText(cur, W - M, y);
        y += Math.round(17 * s * 1.45);
        cur = w;
      } else cur = next;
    }
    if (cur) {
      c.fillText(cur, W - M, y);
      y += Math.round(17 * s * 1.45);
    }
    y += Math.round(4 * s);
  }
  line();

  // جدول الأصناف - the items table
  const xName = W - M;
  const xQty = Math.round(W * 0.46);
  const xRate = Math.round(W * 0.3);
  const xAmount = M;
  font(17, 800);
  c.textAlign = "right";
  c.fillText("الصنف", xName, y);
  c.textAlign = "center";
  c.fillText("كمية", xQty, y);
  c.fillText("سعر", xRate, y);
  c.textAlign = "left";
  c.fillText("إجمالي", xAmount, y);
  y += Math.round(28 * s);
  line(1);
  for (const it of r.items) {
    font(18, 700);
    c.textAlign = "right";
    // الاسم بياخد لحد عمود الكمية، والطويل بيكمل في سطر تاني - the name runs up to the qty column; long ones wrap
    const maxW = xName - xQty - Math.round(22 * s);
    const words = it.name.split(/\s+/);
    const lines: string[] = [];
    let cur = "";
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (c.measureText(next).width > maxW && cur) {
        lines.push(cur);
        cur = w;
      } else cur = next;
    }
    if (cur) lines.push(cur);
    c.fillText(lines[0] ?? "", xName, y);
    font(18);
    c.direction = "ltr";
    c.textAlign = "center";
    c.fillText(nf(it.qty), xQty, y);
    c.fillText(nf(it.rate), xRate, y);
    c.textAlign = "left";
    c.fillText(nf(it.amount), xAmount, y);
    c.direction = "rtl";
    y += Math.round(28 * s);
    font(18, 700);
    c.textAlign = "right";
    for (const extra of lines.slice(1)) {
      c.fillText(extra, xName, y);
      y += Math.round(26 * s);
    }
  }
  line();
  if (r.discount > 0) {
    row("الإجمالي قبل الخصم", nf(r.subtotal), 19);
    row(r.discountReason ? `الخصم (${r.discountReason})` : "الخصم", `− ${nf(r.discount)}`, 19, 700);
  }
  row(r.discount > 0 ? "الإجمالي بعد الخصم" : "الإجمالي", `${nf(r.total)} ج.م`, 24, 800);
  row("المدفوع", nf(r.paid), 20);
  // 💳 الدفع على كذا جزء: كل جزء في سطر بمبلغه (+ أرقام المحفظة) - a split payment: every part on its own line with its amount
  if ((r.payments?.length ?? 0) > 1) {
    for (const p of r.payments!) {
      row(`  • ${p.text}${p.failed ? " (متسجلش)" : ""}`, nf(p.amount), 17);
      if (p.numbers?.length) {
        font(16, 700);
        c.direction = "ltr";
        c.textAlign = "right";
        c.fillText(p.numbers.join("  /  "), W - M, y, W - 2 * M);
        c.direction = "rtl";
        y += Math.round(16 * s * 1.5);
      }
    }
  } else if (r.paymentMethod) {
    // طويل (المحفظة + الأرقام + رقم العملية): بيكمل في سطور - long (wallet + numbers + reference): wraps over lines
    font(17);
    c.textAlign = "right";
    const words = r.paymentMethod.split(" ");
    let cur = "";
    const lines: string[] = [];
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (c.measureText(next).width > W - 2 * M && cur) {
        lines.push(cur);
        cur = w;
      } else cur = next;
    }
    if (cur) lines.push(cur);
    for (const l of lines) {
      c.fillText(l, W - M, y);
      y += Math.round(17 * s * 1.5);
    }
    // أرقام فودافون كاش في سطر لوحده (من الشمال لليمين) - the Vodafone Cash numbers on their own line (LTR)
    if (r.paymentNumbers?.length) {
      font(18, 700);
      c.direction = "ltr";
      c.textAlign = "right";
      c.fillText(r.paymentNumbers.join("  /  "), W - M, y, W - 2 * M);
      c.direction = "rtl";
      y += Math.round(18 * s * 1.5);
    }
  } else if (r.paid <= 0) {
    font(17);
    c.textAlign = "right";
    c.fillText("آجل", W - M, y);
    y += Math.round(17 * s * 1.5);
  }
  row("الباقي", nf(r.remaining), 20, 800);
  if (r.previousBalance !== null || r.newBalance !== null) {
    line(1);
    if (r.previousBalance !== null) row("رصيد العميل قبل", nf(r.previousBalance), 19);
    if (r.newBalance !== null) row(r.balanceNote ?? "رصيد العميل بعد", nf(r.newBalance), 20, 800);
  }
  line();
  // QR ← صفحة منتجاتنا وأسعارنا: حوالي 25 مم (8 نقط للمللي = 200 نقطة) في النص، تصحيح M وهامش أبيض 4 خانات فوق وتحت
  // A QR to our products & prices page: about 25 mm (8 dots per mm = 200 dots), centered, error correction M and a
  // 4-module white quiet zone above and below
  const qr = QRCode.create(dashboardConfig.publicPrices.url, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const cell = Math.max(4, Math.round((200 * (W / dotsFor(paper))) / n));
  const qx = Math.round((W - cell * n) / 2);
  y += cell * 3;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (qr.modules.get(i, j)) c.fillRect(qx + j * cell, y + i * cell, cell, cell);
  y += cell * n + cell * 3;
  center("امسح وشوف منتجاتنا وأسعارنا", 20, 800);
  line();
  center(r.thanks, 24, 800);
  return finish(big, y);
}

// أبيض وأسود بـ threshold (من غير تنقيط): الكلام أسود مليان. 1 = نقطة سودا
// Black and white by a plain threshold (no dithering): text prints solid black. 1 = a black dot
export function monoBits(canvas: HTMLCanvasElement): Uint8Array {
  const W = canvas.width;
  const H = canvas.height;
  const px = canvas.getContext("2d")!.getImageData(0, 0, W, H).data;
  const bits = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const lum = px[i * 4 + 3] < 128 ? 255 : 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    bits[i] = lum < 150 ? 1 : 0;
  }
  return bits;
}

// المعاينة = نفس اللي هيتطبع بالظبط - the preview = exactly what prints
export function monoPreview(canvas: HTMLCanvasElement): string {
  const bits = monoBits(canvas);
  const out = document.createElement("canvas");
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext("2d")!;
  const img = ctx.createImageData(out.width, out.height);
  for (let i = 0; i < bits.length; i++) {
    const v = bits[i] ? 0 : 255;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out.toDataURL("image/png");
}

// canvas ← أوامر ESC/POS: ESC @ مرة واحدة، وبعدين الصورة شرايح 24 سطر، كل شريحة ليها GS v 0 كامل (1D 76 30 00 xL xH yL
// yH) وبعده بالظبط bytesPerRow × 24 بايت. كل شريحة بيتعدّ حجمها قبل الإرسال، ولو فيه أي غلط الطباعة بتتلغي (بدل ما
// الطابعة تطبع حروف عشوائية). في الآخر 4 سطور فاضية وقص (GS V 66 0) بس
// canvas → ESC/POS: ESC @ once, then the image in 24-row bands, each with its own complete GS v 0 header and exactly
// bytesPerRow × 24 bytes. Every band's size is checked before sending; any mismatch aborts the print (instead of the
// printer printing random characters). At the end only a 4-line feed and a cut (GS V 66 0)
export class PrintDataError extends Error {}
const BAND = 24;
export function escposFromCanvas(canvas: HTMLCanvasElement): { bytes: Uint8Array; bandEnds: number[] } {
  const W = canvas.width;
  const H = canvas.height;
  const bytesPerRow = W / 8;
  if (!Number.isInteger(bytesPerRow) || (W !== 576 && W !== 384)) throw new PrintDataError(`عرض الصورة غلط (${W}) — الطباعة اتلغت`);
  if (H % BAND !== 0 || H <= 0) throw new PrintDataError(`طول الصورة غلط (${H}) — الطباعة اتلغت`);
  const bits = monoBits(canvas);
  const bandBytes = 8 + bytesPerRow * BAND;
  const bands = H / BAND;
  const out = new Uint8Array(2 + bands * bandBytes + 3 + 4);
  let o = 0;
  out[o++] = 0x1b; // ESC @ = init (مرة واحدة - once)
  out[o++] = 0x40;
  const bandEnds: number[] = [];
  for (let top = 0; top < H; top += BAND) {
    const start = o;
    out.set([0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, (bytesPerRow >> 8) & 0xff, BAND & 0xff, (BAND >> 8) & 0xff], o);
    o += 8;
    for (let yy = top; yy < top + BAND; yy++) {
      const base = yy * W;
      for (let b = 0; b < bytesPerRow; b++) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++) if (bits[base + b * 8 + bit]) byte |= 0x80 >> bit;
        out[o++] = byte;
      }
    }
    if (o - start !== bandBytes) throw new PrintDataError("حجم شريحة من الصورة غلط — الطباعة اتلغت");
    bandEnds.push(o);
  }
  out.set([0x1b, 0x64, 0x04], o); // ESC d 4 = 4 سطور فاضية بس - feed 4 lines only
  o += 3;
  out.set([0x1d, 0x56, 0x42, 0x00], o); // GS V 66 0 = قص - cut
  o += 4;
  if (o !== out.length) throw new PrintDataError("حجم أوامر الطباعة غلط — الطباعة اتلغت");
  return { bytes: out, bandEnds };
}

async function printCanvas(canvas: HTMLCanvasElement) {
  const { bytes, bandEnds } = escposFromCanvas(canvas); // بيرمي قبل ما أي بايت يتبعت - throws before any byte is sent
  await send(bytes, bandEnds);
}

export async function printSmallTest(paper: PaperWidth = loadPaper()) {
  await printCanvas(await renderSmallTest(paper));
}

export async function printReceipt(r: RepReceipt, paper: PaperWidth = loadPaper()) {
  await printCanvas(await renderReceipt(r, paper));
}

// "طباعة عادية": صفحة فيها صورة الفاتورة + window.print - a normal print: a page with the receipt image + window.print
export async function printNormally(r: RepReceipt, paper: PaperWidth = loadPaper()) {
  const canvas = await renderReceipt(r, paper);
  const url = canvas.toDataURL("image/png");
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(
    `<!doctype html><html><head><style>@page{size:${paper}mm auto;margin:0}body{margin:0}img{width:${paper}mm;display:block}</style></head><body><img src="${url}"></body></html>`
  );
  doc.close();
  await new Promise((resolve) => {
    const img = doc.querySelector("img");
    if (img?.complete) resolve(null);
    else img?.addEventListener("load", () => resolve(null));
    setTimeout(resolve, 1500);
  });
  frame.contentWindow?.print();
  setTimeout(() => frame.remove(), 60_000);
}

// ===== 4Barcode: الفاتورة ملف بيتشارك لأبلكيشن الطابعة - the receipt as a file shared to the printer app =====

export type PrintMethod = "4barcode" | "bluetooth";
const METHOD_KEY = "elsafwa:rep:print-method";
// الافتراضي 4Barcode - 4Barcode by default
export function loadPrintMethod(): PrintMethod {
  try {
    return localStorage.getItem(METHOD_KEY) === "bluetooth" ? "bluetooth" : "4barcode";
  } catch {
    return "4barcode";
  }
}
export function savePrintMethod(m: PrintMethod) {
  try {
    localStorage.setItem(METHOD_KEY, m);
  } catch {}
}

// صورة أبيض وأسود صافي (من غير رمادي) - pure black and white (no gray)
function monoCanvas(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const bits = monoBits(canvas);
  const out = document.createElement("canvas");
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext("2d")!;
  const img = ctx.createImageData(out.width, out.height);
  for (let i = 0; i < bits.length; i++) {
    const v = bits[i] ? 0 : 255;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

const pngBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("مقدرتش أعمل الصورة"))), "image/png"));

// تحميل مسبق (jsPDF + الخط + اللوجو) عشان الملف يجهز بسرعة بعد الحفظ - warm up so the file is ready fast after saving
export function warmUpReceiptFiles() {
  import("jspdf").catch(() => {});
  logo();
  fontsReady();
}

export type ReceiptFiles = { pdf: File; png: File; preview: string };
const SHARE_PAPER = 80; // 4Barcode: دايما 80 مم - always 80 mm
const SHARE_DPI_SCALE = 2; // الـ PDF بضعف نقط الطابعة (1152 نقطة) عشان الكلام يطلع حاد - the PDF at 2× the printer dots

// الملفين: PDF عرضه 80 مم بالظبط وطوله قد الفاتورة (الهامش 2 مم جوه الصورة)، وPNG عرضه 576 نقطة. اسم الملف = رقم الفاتورة
// The two files: a PDF exactly 80 mm wide and as tall as the receipt (2 mm margin inside the image), and a 576-px PNG.
// The file name = the invoice number
export async function receiptFiles(r: RepReceipt): Promise<ReceiptFiles> {
  const base = String(r.name).replace(/[\\/:*?"<>|\s]+/g, "-") || "receipt";
  const dots = dotsFor(SHARE_PAPER);
  const [small, big, { jsPDF }] = await Promise.all([
    renderReceipt(r, SHARE_PAPER),
    renderReceipt(r, SHARE_PAPER, dots * SHARE_DPI_SCALE),
    import("jspdf"),
  ]);
  const smallMono = monoCanvas(small);
  const bigMono = monoCanvas(big);
  const height = (bigMono.height / bigMono.width) * SHARE_PAPER;
  const pdf = new jsPDF({ unit: "mm", format: [SHARE_PAPER, height], orientation: "portrait", compress: true });
  pdf.addImage(bigMono.toDataURL("image/png"), "PNG", 0, 0, SHARE_PAPER, height, undefined, "FAST");
  const pdfFile = new File([pdf.output("blob")], `${base}.pdf`, { type: "application/pdf" });
  const pngFile = new File([await pngBlob(smallMono)], `${base}.png`, { type: "image/png" });
  return { pdf: pdfFile, png: pngFile, preview: smallMono.toDataURL("image/png") };
}

export type ShareResult = "shared" | "cancelled" | "blocked" | "downloaded";
type ShareNav = Navigator & { canShare?: (d: { files: File[] }) => boolean };

// لازم تتنادي جوه الضغطة على طول (من غير await قبلها) - must be called straight inside the tap handler (no await before it)
// PDF لو الموبايل بيشاركه، وإلا PNG، وإلا الملف بينزل - the PDF if it can be shared, else the PNG, else a download
export function shareReceiptFiles(files: Pick<ReceiptFiles, "pdf" | "png">): Promise<ShareResult> {
  const nav = (typeof navigator === "undefined" ? null : navigator) as ShareNav | null;
  const can = (f: File) => {
    try {
      return !!nav?.canShare?.({ files: [f] });
    } catch {
      return false;
    }
  };
  const file = can(files.pdf) ? files.pdf : can(files.png) ? files.png : null;
  if (nav?.share && file) {
    return nav.share({ files: [file] }).then(
      () => "shared" as const,
      (e: unknown) => {
        const name = e instanceof Error ? e.name : "";
        if (name === "AbortError") return "cancelled" as const;
        if (name === "NotAllowedError") return "blocked" as const; // من غير ضغطة (بعد الحفظ) - no user tap (after saving)
        throw e;
      }
    );
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(files.pdf);
  a.download = files.pdf.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return Promise.resolve("downloaded");
}

// فاتورة تجربة - a test receipt
export function testReceipt(repName: string, van: string, companyName: string, thanks: string): RepReceipt {
  const now = new Date();
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(now);
  return {
    name: "TEST-0001", temporary: false, date, time, repName, van, customerName: "طباعة تجربة", customerAddress: "شارع الجمهورية — بنها",
    items: [
      { name: "ربع كيلو", qty: 10, rate: 25, amount: 250 },
      { name: "كرتونة 2 كيلو", qty: 2, rate: 310.5, amount: 621 },
    ],
    subtotal: 871, discount: 0, total: 871, paid: 500, remaining: 371, paymentMethod: "فودافون كاش — كاش كريم عوض · رقم 123456", paymentNumbers: ["01097012948"],
    previousBalance: 1000, newBalance: 1371,
    companyName, thanks,
  };
}
