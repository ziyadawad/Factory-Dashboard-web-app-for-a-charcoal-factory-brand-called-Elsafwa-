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
// الاتصال بيفضل مفتوح بعد أول طباعة (نفس الجهاز ونفس الـ characteristic)، وبيتوصل تاني بس لو وقع.
// طلبين في نفس الوقت = اتصال واحد
// The connection stays open after the first print (same device and characteristic) and reconnects only if it dropped.
// Two calls at once share one connection attempt
let linking: Promise<Link> | null = null;
async function ensureLink(): Promise<Link> {
  if (link?.kind === "bluetooth" && link.server.connected) return link;
  if (link?.kind === "usb" && link.device.opened) return link;
  linking ??= connectLink().finally(() => {
    linking = null;
  });
  return linking;
}
// وصّل الطابعة المحفوظة من بدري (وهي الفاتورة بتترسم) عشان مفيش وقت اتصال ساعة الطباعة - connect early (while the receipt
// renders) so printing has no connect delay. الغلط بيتساب للطباعة نفسها - errors are left to the print itself
export function connectPrinterEarly() {
  if (!loadPrinter()) return;
  ensureLink().catch(() => {});
}
async function connectLink(): Promise<Link> {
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

// شغلانة طباعة واحدة بس في المرة: الضغطة التانية بتتجاهل - one print job at a time: a second tap is ignored
export class PrintBusyError extends Error {}
let printing = false;
async function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  if (printing) throw new PrintBusyError("فيه طباعة شغالة — استنى لما تخلص");
  printing = true;
  try {
    return await job();
  } finally {
    printing = false;
  }
}

// ===== QR من الطابعة نفسها (GS ( k) - the printer's own QR command =====
// الطابعة مش بتقول للمتصفح طبعت ولا لأ، فلازم «🧪 اختبار QR» والمندوب يأكد مرة واحدة لكل طابعة؛ لحد ما يأكد بيتطبع QR صورة
// (الطريقة المضمونة). "no" = الطابعة دي مبتطبعش QR بتاعها = صورة على طول
// The printer can't tell the browser whether it printed, so «🧪 اختبار QR» + one confirmation per printer; until then the
// QR prints as an image (the proven way). "no" = this printer can't = always the image
const qrKey = (id: string) => `elsafwa:rep:native-qr:${id}`;
export type NativeQrState = "yes" | "no" | "unknown";
export function loadNativeQr(id = loadPrinter()?.id ?? ""): NativeQrState {
  try {
    const v = localStorage.getItem(qrKey(id));
    return v === "yes" || v === "no" ? v : "unknown";
  } catch {
    return "unknown";
  }
}
export function saveNativeQr(state: NativeQrState, id = loadPrinter()?.id ?? "") {
  try {
    if (state === "unknown") localStorage.removeItem(qrKey(id));
    else localStorage.setItem(qrKey(id), state);
  } catch {}
}

// مكان الـ QR في صورة الفاتورة (فاضي لما الطابعة هي اللي هترسمه) - the QR slot in the receipt image (left white when the
// printer draws it): الصف اللي بيبدأ منه وطوله، والرابط وحجم الخانة بالنقط - start row, height, data and module size in dots
type QrSlot = { top: number; height: number; data: string; module: number };
const qrSlots = new WeakMap<HTMLCanvasElement, QrSlot>();

// GS ( k: موديل 2، حجم الخانة، تصحيح M، تخزين الرابط، اطبع — في النص - model 2, module size, EC M, store, print — centered
function nativeQrBytes(data: string, module: number): Uint8Array {
  const text = new TextEncoder().encode(data);
  const len = text.length + 3;
  if (text.length === 0 || len > 0xffff || module < 1 || module > 16) throw new PrintDataError("بيانات الـ QR غلط — الطباعة اتلغت");
  const parts = [
    [0x1b, 0x61, 0x01], // ESC a 1 = في النص - center
    [0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00], // موديل 2 - model 2
    [0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, module], // حجم الخانة - module size
    [0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31], // تصحيح M - error correction M
    [0x1d, 0x28, 0x6b, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30, ...Array.from(text)], // تخزين - store
    [0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30], // اطبع - print
    [0x1b, 0x61, 0x00], // ESC a 0 = يمين/شمال تاني - back to left
  ];
  const out = Uint8Array.from(parts.flat());
  if (out.length !== 3 + 9 + 8 + 8 + (5 + 3 + text.length) + 8 + 3) throw new PrintDataError("حجم أوامر الـ QR غلط — الطباعة اتلغت");
  return out;
}

// نتيجة الطباعة (بتظهر في «🧪 اختبار السرعة» وفي الكونسول) - the print stats (shown by the speed test and in the console)
export type PrintStats = {
  bytes: number; bands: number; chunk: number; writes: number; seconds: number; withResponse: boolean; nativeQr: boolean; mode: "safe" | "fast";
};

// حجم الحتة: 180 الأول، ولو الكتابة فشلت 100 وبعدين 20، واللي اشتغل بيتحفظ لكل طابعة (عمره ما بيعدي 180)
// The piece size: 180 first; if a write fails 100, then 20; the working size is remembered per printer (never above 180)
const CHUNKS = [180, 100, 20] as const;
const chunkKey = (id: string) => `elsafwa:rep:bt-chunk:${id}`;
function savedChunk(id: string): number {
  try {
    const n = Number(localStorage.getItem(chunkKey(id)));
    return (CHUNKS as readonly number[]).includes(n) ? n : CHUNKS[0];
  } catch {
    return CHUNKS[0];
  }
}
function saveChunk(id: string, n: number) {
  try {
    localStorage.setItem(chunkKey(id), String(n));
  } catch {}
}

// كل كتابة بتأكيد (writeValueWithResponse) ومستنية ردها، واحدة ورا التانية، من غير أي راحة: الرد هو اللي بيظبط السرعة،
// فولا بايت بيضيع (= مفيش حروف غريبة)
// Every write with response, awaited, one after another, no sleeps: the response is the only pacing, so no byte is lost
async function sendBytes(bytes: Uint8Array, stats: PrintStats) {
  const l = await ensureLink();
  if (l.kind === "usb") {
    for (let i = 0; i < bytes.length; i += 4096) {
      await l.device.transferOut(l.ep, bytes.slice(i, i + 4096));
      stats.writes++;
    }
    stats.chunk = 4096;
    return;
  }
  const ch = l.ch;
  if (!ch.properties.write) {
    // الطابعة مش بتقبل كتابة بتأكيد خالص: الإرسال الأصلي بالظبط (1ebd3dd) - no write-with-response at all: the original
    stats.withResponse = false;
    const size = 180;
    const pause = isIOS() ? 30 : 12;
    stats.chunk = size;
    for (let i = 0; i < bytes.length; i += size) {
      await (ch.writeValueWithoutResponse ? ch.writeValueWithoutResponse(bytes.slice(i, i + size)) : ch.writeValue(bytes.slice(i, i + size)));
      stats.writes++;
      await sleep(pause);
    }
    return;
  }
  const write = (part: Uint8Array<ArrayBuffer>) => (ch.writeValueWithResponse ? ch.writeValueWithResponse(part) : ch.writeValue(part));
  const id = loadPrinter()?.id ?? "";
  let level = Math.max(0, (CHUNKS as readonly number[]).indexOf(savedChunk(id)));
  let i = 0;
  while (i < bytes.length) {
    const part = bytes.slice(i, i + CHUNKS[level]);
    try {
      await write(part);
    } catch (error) {
      // الكتابة فشلت = مكتبتش حاجة: نفس المكان بحتة أصغر - a failed write wrote nothing: same offset, smaller piece
      if (level === CHUNKS.length - 1) throw error;
      level++;
      console.warn(`[print] write of ${part.length} bytes failed, trying ${CHUNKS[level]}:`, error);
      continue;
    }
    stats.writes++;
    i += part.length;
  }
  stats.chunk = CHUNKS[level];
  saveChunk(id, CHUNKS[level]);
}

// ⚡ سريع (تجريبي): كتابة من غير تأكيد بسرعة محسوبة (حتة كل 10 مللي = حوالي 16KB/ث)، وكل ~2KB كتابة بتأكيد تستنى الطابور
// يفضى (فبافر الطابعة عمره ما يفيض). لو أي كتابة فشلت الطباعة بتقف وبنرجع للمضمون
// Fast (experimental): writes without response at a paced rate (a piece every 10 ms ≈ 16 KB/s) and a write WITH response
// every ~2 KB that waits for the queue to drain (so the printer buffer never overflows). Any failed write stops the print
export class FastModeError extends Error {}
const FAST_PACE_MS = 10;
const FAST_BARRIER_BYTES = 2048;
async function sendFast(bytes: Uint8Array, stats: PrintStats) {
  const l = await ensureLink();
  const ch = l.kind === "bluetooth" ? l.ch : null;
  if (!ch || !ch.properties.writeWithoutResponse || !ch.writeValueWithoutResponse || !ch.properties.write) {
    // الطابعة مش بتدعمه: المضمون - not supported by this printer: the reliable way
    stats.mode = "safe";
    await sendBytes(bytes, stats);
    return;
  }
  const size = Math.min(180, savedChunk(loadPrinter()?.id ?? ""));
  stats.chunk = size;
  let sinceBarrier = 0;
  try {
    for (let i = 0; i < bytes.length; i += size) {
      const part = bytes.slice(i, i + size);
      sinceBarrier += part.length;
      if (sinceBarrier >= FAST_BARRIER_BYTES || i + size >= bytes.length) {
        // الحاجز: بتأكيد = كل اللي قبله وصل - the barrier: confirmed = everything before it arrived
        await (ch.writeValueWithResponse ? ch.writeValueWithResponse(part) : ch.writeValue(part));
        sinceBarrier = 0;
      } else {
        await ch.writeValueWithoutResponse(part);
        await sleep(FAST_PACE_MS);
      }
      stats.writes++;
    }
  } catch (error) {
    throw new FastModeError(`الطباعة السريعة فشلت (${error instanceof Error ? error.message : error}) — رجعنا للبلوتوث المضمون، اطبع تاني`);
  }
}

// ===== الرسم - drawing =====
// خط الفاتورة: Cairo من ملفات جوه الأبلكيشن (public/rep/fonts) باسم مخصوص، فالفاتورة نفسها بالظبط على أندرويد وآيفون —
// من غير أي خط تاني من الموبايل. لو الخط متحملش الطباعة بتقف بغلط (مش بخط تاني)
// The receipt font: Cairo from files inside the app under its own family name, so the receipt is identical on Android
// and iPhone — never a system font. If it doesn't load, printing stops with an error (no other font)
const FONT = '"ElsafwaReceipt"';
const FONT_FILES = [
  {
    url: "/rep/fonts/receipt-cairo-arabic.woff2",
    range:
      "U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC",
  },
  {
    url: "/rep/fonts/receipt-cairo-latin.woff2",
    range:
      "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  },
];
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

let fontPromise: Promise<void> | null = null;
async function fontsReady() {
  fontPromise ??= (async () => {
    const faces = FONT_FILES.map((f) => new FontFace("ElsafwaReceipt", `url(${f.url}) format("woff2")`, { weight: "200 1000", unicodeRange: f.range }));
    await Promise.all(faces.map((f) => f.load()));
    for (const f of faces) document.fonts.add(f);
    await Promise.all([document.fonts.load(`700 24px ${FONT}`, "ابت 123"), document.fonts.load(`800 24px ${FONT}`, "ابت 123")]);
    if (!document.fonts.check(`800 24px ${FONT}`, "ابت 123")) throw new Error("font");
  })().catch((e) => {
    fontPromise = null; // المرة الجاية يحاول تاني - try again next time
    throw new PrintDataError(`خط الفاتورة متحملش — اتأكد من النت وجرب تاني (${e instanceof Error ? e.message : e})`);
  });
  return fontPromise;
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

// 🧪 طباعة اختبار قصيرة: عنوان + 3 سطور عربي + مربع رفيع + QR صغير (تقارن بيها طريقتين الإرسال من غير ورق كتير)
// A short test: a title, 3 Arabic lines, a thin box and a small QR (to compare both send modes without much paper)
export async function renderSmallTest(paper: PaperWidth): Promise<HTMLCanvasElement> {
  await fontsReady();
  const W = dotsFor(paper);
  const s = W / 384;
  const M = Math.round(10 * s);
  const big = document.createElement("canvas");
  big.width = W;
  big.height = Math.round(520 * s);
  const c = big.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, W, big.height);
  c.fillStyle = "#000";
  c.direction = "rtl";
  c.textBaseline = "top";
  c.textAlign = "center";
  let y = M;
  c.font = `800 ${Math.round(28 * s)}px ${FONT}`;
  c.fillText("طباعة اختبار", W / 2, y);
  y += Math.round(28 * s * 1.5);
  // 3 سطور جوه مربع رفيع - 3 lines inside a thin box
  const boxTop = y;
  y += Math.round(8 * s);
  for (const text of ["مصنع الصفوة للفحم", "فاتورة رقم ١٢٣٤٥ — 12345", "الإجمالي: ٨٧١ جنيه — شكراً لتعاملكم"]) {
    c.font = `700 ${Math.round(21 * s)}px ${FONT}`;
    c.fillText(text, W / 2, y, W - 2 * M - Math.round(12 * s));
    y += Math.round(21 * s * 1.5);
  }
  y += Math.round(4 * s);
  const t = Math.max(2, Math.round(2 * s)); // خط رفيع (2–3 نقط) - a thin line (2–3 dots)
  c.fillRect(M, boxTop, W - 2 * M, t);
  c.fillRect(M, y, W - 2 * M, t);
  c.fillRect(M, boxTop, t, y - boxTop + t);
  c.fillRect(W - M - t, boxTop, t, y - boxTop + t);
  y += t + Math.round(12 * s);
  // QR صغير (~15 مم) - a small QR (~15 mm)
  const qr = QRCode.create(dashboardConfig.publicPrices.url, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const cell = Math.max(3, Math.round((120 * (W / dotsFor(paper))) / n));
  const qx = Math.round((W - cell * n) / 2);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (qr.modules.get(i, j)) c.fillRect(qx + j * cell, y + i * cell, cell, cell);
  y += cell * n + Math.round(8 * s);
  return finish(big, y);
}

// صورة (اللوجو) بمقاس معين أبيض وأسود صافي (threshold) - an image (the logo) at a size, plain black and white (threshold)
function oneBit(img: HTMLImageElement, size: number): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = out.height = size;
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    const v = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2] < 128 ? 0 : 255;
    px[i] = px[i + 1] = px[i + 2] = v;
    px[i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
  return out;
}

// الفاتورة صورة أبيض وأسود بعرض الورق - the receipt as a black-and-white image the width of the paper
// width = عرض تاني للصورة (ملف 4Barcode بدقة أعلى)؛ من غيره = نقط الطابعة بالظبط (البلوتوث)
// width = another image width (the sharper 4Barcode file); without it = the printer's exact dots (Bluetooth)
// nativeQr = مكان الـ QR بيفضل أبيض والطابعة هي اللي بترسمه (GS ( k) - the QR slot stays white; the printer draws it
export async function renderReceipt(r: RepReceipt, paper: PaperWidth, width?: number, opts: { nativeQr?: boolean } = {}): Promise<HTMLCanvasElement> {
  await fontsReady();
  const W = width ?? dotsFor(paper);
  const s = W / 384; // المقاس على 58mm - sizes are tuned for 58 mm
  const M = Math.round(10 * s);
  const big = document.createElement("canvas");
  big.width = W;
  big.height = Math.round(1.25 * 2300 * s + r.items.length * 90 * s + (r.payments?.length ?? 0) * 90 * s + (r.customerAddress?.length ?? 0) * 2 * s);
  const c = big.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, W, big.height);
  c.fillStyle = "#000";
  c.direction = "rtl";
  // نفس الرسمة على كل الموبايلات: مقاسات ثابتة بالبكسل (+8%)، والكلام بيترسم على خط الأساس (alphabetic) على بعد ثابت من
  // أعلى السطر بدل "top" (كروم وسفاري بيحسبوه مختلف)، ومسافة السطر ≥ 1.5 × حجم الخط
  // The same drawing on every phone: fixed px sizes (+8%), text drawn on the alphabetic baseline at a fixed offset from
  // the row top instead of "top" (Chrome and Safari compute it differently), line height ≥ 1.5 × the font size
  const K = 1.08;
  const ASCENT = 1.02; // خط الأساس تحت أعلى السطر بـ 1.02 × حجم الخط - the baseline sits 1.02 × size under the row top
  c.textBaseline = "alphabetic";
  let curPx = 20;
  const rawFill = c.fillText.bind(c);
  const fillText = (text: string, x: number, top: number, maxW?: number) =>
    maxW === undefined ? rawFill(text, x, top + Math.round(curPx * ASCENT)) : rawFill(text, x, top + Math.round(curPx * ASCENT), Math.max(1, maxW));
  // طول السطر: حجم الخط × المعامل - a row height: the font size × the factor
  const lh = (px: number, f: number) => Math.round(px * s * K * f);
  let y = M;
  // الخط تقيل دايما (700 / 800) عشان يطلع أسود مليان - always a heavy weight so it prints solid black
  const font = (px: number, weight = 400) => {
    curPx = Math.round(px * s * K);
    c.font = `${weight >= 800 ? 800 : 700} ${curPx}px ${FONT}`;
  };
  const line = (thick = 2) => {
    y += Math.round(3 * s);
    c.fillRect(M, y, W - 2 * M, Math.max(1, Math.round(thick * s)));
    y += Math.round(12 * s);
  };
  // الكلام لو أعرض من المكان بيتصغر هو بس (maxWidth) - text wider than its room is narrowed on its own (maxWidth)
  const center = (text: string, px: number, weight = 400) => {
    font(px, weight);
    c.textAlign = "center";
    fillText(text, W / 2, y, W - 2 * M);
    y += lh(px, 1.6);
  };
  // سطر: عنوان يمين وقيمة شمال - a row: label right, value left
  const row = (label: string, value: string, px = 20, weight = 400) => {
    font(px, weight);
    // الكلام مايدخلش على الرقم (ورق 58 مم) - the label never runs into the number (58 mm paper)
    const valueW = Math.min(c.measureText(value).width, (W - 2 * M) * 0.6);
    c.textAlign = "right";
    fillText(label, W - M, y, Math.max(40, W - 2 * M - valueW - 12 * s));
    c.direction = "ltr";
    c.textAlign = "left";
    fillText(value, M, y, (W - 2 * M) * 0.6);
    c.direction = "rtl";
    y += lh(px, 1.6);
  };

  const img = await logo();
  if (img) {
    // للطابعة: اللوجو بحد أقصى 160 نقطة وأبيض وأسود صافي (من غير تنقيط) - for the printer: at most 160 dots, plain 1-bit
    const size = width ? Math.round(110 * s) : Math.min(160, Math.round(110 * s));
    if (width) c.drawImage(img, (W - size) / 2, y, size, size);
    else c.drawImage(oneBit(img, size), Math.round((W - size) / 2), y);
    y += size + Math.round(6 * s);
  }
  center(r.companyName, 26, 800);
  if (r.temporary) {
    // فاتورة مؤقتة: شريط أسود بكلام أبيض - a temporary invoice: a black band with white text
    const h = Math.round(50 * s);
    c.fillRect(M, y, W - 2 * M, h);
    c.fillStyle = "#fff";
    font(20, 800);
    c.textAlign = "center";
    fillText("فاتورة مؤقتة — لسه ما اتسجلتش", W / 2, y + Math.round(6 * s));
    c.fillStyle = "#000";
    y += h + Math.round(8 * s);
  }
  if (r.cancelled) center("— ملغية —", 24, 800);
  if (r.copy) {
    // 🖨️ إعادة طباعة: "نسخة" في شريط أسود - a reprint: "نسخة" in a black band
    const h = Math.round(48 * s);
    c.fillRect(M, y, W - 2 * M, h);
    c.fillStyle = "#fff";
    font(22, 800);
    c.textAlign = "center";
    fillText("— نسخة —", W / 2, y + Math.round(4 * s));
    c.fillStyle = "#000";
    y += h + Math.round(8 * s);
  }
  line();
  center(`فاتورة رقم`, 18);
  font(22, 800);
  c.direction = "ltr";
  c.textAlign = "center";
  fillText(r.name, W / 2, y);
  c.direction = "rtl";
  y += lh(22, 1.6);
  row("التاريخ", `${r.date}  ${formatTime12(r.time, true)}`, 19);
  row("المندوب", "", 19);
  y -= lh(19, 1.6);
  font(19);
  const repLabelW = c.measureText("المندوب").width;
  font(19, 800);
  c.textAlign = "left";
  fillText(`${r.repName} — ${r.van}`, M, y, W - 2 * M - repLabelW - Math.round(12 * s));
  y += lh(19, 1.6);
  // العميل: الاسم في نفس سطر «العميل:» (تقيل وأكبر 1.3×، والطويل بيكمل تحته بعرض الورقة)، والعنوان تحته بالمقاس العادي
  // The customer: the name on the SAME row as «العميل:» (bold, 1.3×; a long one continues full width below), the
  // address under it in the normal size
  font(19);
  c.textAlign = "right";
  fillText("العميل:", W - M, y + Math.round(5 * s));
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
    fillText(l, k === 0 ? nameX : W - M, y, k === 0 ? nameMax : W - 2 * M);
    y += lh(25, 1.5);
  });
  // العنوان تحت الاسم (بيكمل في سطور) - the address under the name (wraps)
  if (r.customerAddress) {
    font(17);
    c.textAlign = "right";
    let cur = "";
    for (const w of r.customerAddress.split(" ")) {
      const next = cur ? `${cur} ${w}` : w;
      if (c.measureText(next).width > W - 2 * M && cur) {
        fillText(cur, W - M, y);
        y += lh(17, 1.55);
        cur = w;
      } else cur = next;
    }
    if (cur) {
      fillText(cur, W - M, y);
      y += lh(17, 1.55);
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
  // عرض كل عمود أرقام (الرقم الطويل بيتصغر هو بس) - each number column's room (a long number is narrowed on its own)
  const colW = Math.round((xQty - xRate) * 0.92);
  const amountW = Math.round(xRate - colW / 2 - M - 4 * s);
  fillText("الصنف", xName, y);
  c.textAlign = "center";
  fillText("كمية", xQty, y, colW);
  fillText("سعر", xRate, y, colW);
  c.textAlign = "left";
  fillText("إجمالي", xAmount, y, amountW);
  y += lh(17, 1.65);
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
    fillText(lines[0] ?? "", xName, y, maxW);
    font(18);
    c.direction = "ltr";
    c.textAlign = "center";
    fillText(nf(it.qty), xQty, y, colW);
    fillText(nf(it.rate), xRate, y, colW);
    c.textAlign = "left";
    fillText(nf(it.amount), xAmount, y, amountW);
    c.direction = "rtl";
    y += lh(18, 1.6);
    font(18, 700);
    c.textAlign = "right";
    for (const extra of lines.slice(1)) {
      fillText(extra, xName, y, maxW);
      y += lh(18, 1.5);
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
        fillText(p.numbers.join("  /  "), W - M, y, W - 2 * M);
        c.direction = "rtl";
        y += lh(16, 1.55);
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
      fillText(l, W - M, y, W - 2 * M);
      y += lh(17, 1.55);
    }
    // أرقام فودافون كاش في سطر لوحده (من الشمال لليمين) - the Vodafone Cash numbers on their own line (LTR)
    if (r.paymentNumbers?.length) {
      font(18, 700);
      c.direction = "ltr";
      c.textAlign = "right";
      fillText(r.paymentNumbers.join("  /  "), W - M, y, W - 2 * M);
      c.direction = "rtl";
      y += lh(18, 1.55);
    }
  } else if (r.paid <= 0) {
    font(17);
    c.textAlign = "right";
    fillText("آجل", W - M, y);
    y += lh(17, 1.55);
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
  const slot: QrSlot | null = opts.nativeQr && !width ? { top: y, height: cell * n, data: dashboardConfig.publicPrices.url, module: cell } : null;
  if (!slot) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (qr.modules.get(i, j)) c.fillRect(qx + j * cell, y + i * cell, cell, cell);
  y += cell * n + cell * 3;
  center("امسح وشوف منتجاتنا وأسعارنا", 20, 800);
  line();
  center(r.thanks, 24, 800);
  const out = finish(big, y);
  if (slot) qrSlots.set(out, slot);
  return out;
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

// أبيض وأسود بـ Floyd–Steinberg زي الأصل بالظبط (1ebd3dd) — للبلوتوث المباشر بس
// Black and white with Floyd–Steinberg exactly like the original (1ebd3dd) — direct Bluetooth only
function ditherBits(canvas: HTMLCanvasElement): Uint8Array {
  const W = canvas.width;
  const H = canvas.height;
  const px = canvas.getContext("2d")!.getImageData(0, 0, W, H).data;
  const lum = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) lum[i] = px[i * 4 + 3] < 128 ? 255 : 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  const bits = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const old = lum[i];
      const black = old < 128;
      bits[i] = black ? 1 : 0;
      const err = old - (black ? 0 : 255);
      if (x + 1 < W) lum[i + 1] += (err * 7) / 16;
      if (y + 1 < H) {
        if (x > 0) lum[i + W - 1] += (err * 3) / 16;
        lum[i + W] += (err * 5) / 16;
        if (x + 1 < W) lum[i + W + 1] += err / 16;
      }
    }
  }
  return bits;
}

export class PrintDataError extends Error {}
const FEED_AND_CUT = [0x1b, 0x64, 0x04, 0x1d, 0x56, 0x42, 0x00]; // ESC d 4 (4 سطور) + GS V B (قص) - feed 4 + cut
// طول الشريحة: شرايح صغيرة = الطابعة بتطبع حتة ورا حتة من غير ما تقف تستنى شريحة كبيرة توصل (24 أو 48)
// Band height: small bands = the printer prints strip after strip instead of stopping for a big band to arrive (24 or 48)
const BAND_ROWS: 24 | 48 = 24;
const MIN_FEED = 4; // سطور بيضا ورا بعض من 4 وأكتر = تقديم ورق بدل صورة - 4+ white rows in a row = a paper feed, not image
const MAX_GAP = 40; // مسافة بيضا أطول من كده بتتقصر لـ 40 نقطة (5 مم) - a longer white gap is shortened to 40 dots (5 mm)

export type EscposJob = { bytes: Uint8Array; bands: number; nativeQr: boolean };

// نفس الأوامر الأصلية (ESC @ + صور GS v 0 + ESC d 4 + قص، أبيض وأسود Floyd–Steinberg) بس:
// - شرايح BAND_ROWS سطر، كل واحدة ليها GS v 0 كامل وحجمها متعدّ
// - السطور البيضا فوق وتحت بتتشال، والمسافات البيضا بتتبعت تقديم ورق (ESC J n)، والطويلة بتتقصر لـ 5 مم
// - لو مكان الـ QR فاضي (nativeQr) الطابعة بترسمه بـ GS ( k في نفس المكان
// كل حتة والمجموع بيتعدّوا قبل ما أي بايت يتبعت؛ أي غلط = الطباعة بتتلغي
// The same original commands but: BAND_ROWS-row bands each with a full, counted GS v 0 header; white rows trimmed and white
// gaps sent as paper feeds (long ones shortened to 5 mm); a white QR slot is filled by the printer's GS ( k QR.
// Every piece and the total are counted before any byte goes out
export function escposFromCanvas(canvas: HTMLCanvasElement): EscposJob {
  const W = canvas.width;
  const H = canvas.height;
  if (W !== 576 && W !== 384) throw new PrintDataError(`عرض الصورة غلط (${W}) — الطباعة اتلغت`);
  if (H <= 0) throw new PrintDataError("الصورة فاضية — الطباعة اتلغت");
  const bytesPerRow = W / 8;
  const bits = ditherBits(canvas);
  const slot = qrSlots.get(canvas) ?? null;
  // كل سطر كبايتات + هل هو أبيض كله - every row as bytes + whether it is all white
  const rows = new Uint8Array(bytesPerRow * H);
  const white = new Uint8Array(H);
  for (let y = 0; y < H; y++) {
    let any = 0;
    for (let b = 0; b < bytesPerRow; b++) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit++) if (bits[y * W + b * 8 + bit]) byte |= 0x80 >> bit;
      rows[y * bytesPerRow + b] = byte;
      any |= byte;
    }
    white[y] = any ? 0 : 1;
  }
  let top = 0;
  while (top < H && white[top]) top++;
  let bottom = H;
  while (bottom > top && white[bottom - 1]) bottom--;
  if (top >= bottom) throw new PrintDataError("الصورة فاضية — الطباعة اتلغت");

  const parts: Uint8Array[] = [Uint8Array.from([0x1b, 0x40])]; // ESC @ = init
  let expected = 2;
  let bands = 0;
  const image = (from: number, count: number) => {
    for (let s = from; s < from + count; s += BAND_ROWS) {
      const n = Math.min(BAND_ROWS, from + count - s);
      const part = new Uint8Array(8 + bytesPerRow * n);
      part.set([0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, (bytesPerRow >> 8) & 0xff, n & 0xff, (n >> 8) & 0xff], 0);
      part.set(rows.subarray(s * bytesPerRow, (s + n) * bytesPerRow), 8);
      if (part.length !== 8 + bytesPerRow * n || part[4] + part[5] * 256 !== bytesPerRow || part[6] + part[7] * 256 !== n) {
        throw new PrintDataError("حجم شريحة من الفاتورة غلط — الطباعة اتلغت");
      }
      parts.push(part);
      expected += 8 + bytesPerRow * n;
      bands++;
    }
  };
  const feed = (dots: number) => {
    for (let left = dots; left > 0; left -= 255) {
      parts.push(Uint8Array.from([0x1b, 0x4a, Math.min(255, left)])); // ESC J n = قدّم الورق n نقطة - feed n dots
      expected += 3;
    }
  };
  // صفوف من from لحد to: صور وتقديم ورق - rows from..to as images and paper feeds
  const emit = (from: number, to: number) => {
    let y = from;
    while (y < to) {
      let end = y;
      if (white[y]) {
        while (end < to && white[end]) end++;
        const run = end - y;
        if (run >= MIN_FEED) {
          feed(Math.min(run, MAX_GAP));
          y = end;
          continue;
        }
      }
      // صورة لحد أول مسافة بيضا طويلة - an image up to the next long white gap
      end = y;
      while (end < to) {
        if (white[end]) {
          let g = end;
          while (g < to && white[g]) g++;
          if (g - end >= MIN_FEED) break;
          end = g;
        } else end++;
      }
      image(y, end - y);
      y = end;
    }
  };
  const useQr = !!slot && slot.top >= top && slot.top + slot.height <= bottom;
  if (useQr && slot) {
    // مكان الـ QR لازم يبقى أبيض (الطابعة هي اللي هترسمه) - the slot must be white (the printer draws the QR)
    for (let y = slot.top; y < slot.top + slot.height; y++) if (!white[y]) throw new PrintDataError("مكان الـ QR مش فاضي — الطباعة اتلغت");
    emit(top, slot.top);
    const qr = nativeQrBytes(slot.data, slot.module);
    parts.push(qr);
    expected += qr.length;
    emit(slot.top + slot.height, bottom);
  } else {
    emit(top, bottom);
  }
  parts.push(Uint8Array.from(FEED_AND_CUT));
  expected += FEED_AND_CUT.length;
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  if (o !== expected || out.length !== expected) throw new PrintDataError("حجم أوامر الطباعة غلط — الطباعة اتلغت");
  return { bytes: out, bands, nativeQr: useQr };
}

// الأوامر كلها بتتجهز وتتعدّ قبل ما أي بايت يتبعت (الرسم عمره ما يوقف الطابعة في النص).
// اللوج: البايتات والشرايح وحجم الحتة وعدد الكتابات والثواني
// Everything is built and counted before sending (rendering never pauses the printer). Log: bytes, bands, piece, writes, s
// mode: safe = كل كتابة بتأكيد (الافتراضي)، fast = ⚡ سريع تجريبي - safe = every write confirmed (default), fast = experimental
export type BtMode = "safe" | "fast";
async function printCanvas(canvas: HTMLCanvasElement, mode: BtMode = "safe"): Promise<PrintStats> {
  return oneAtATime(async () => {
    const job = escposFromCanvas(canvas);
    const stats: PrintStats = { bytes: job.bytes.length, bands: job.bands, chunk: 0, writes: 0, seconds: 0, withResponse: true, nativeQr: job.nativeQr, mode };
    const started = performance.now();
    if (mode === "fast") await sendFast(job.bytes, stats);
    else await sendBytes(job.bytes, stats);
    stats.seconds = Math.round((performance.now() - started) / 100) / 10;
    console.log(
      `[print] mode=${stats.mode} bytes=${stats.bytes} bands=${stats.bands} chunk=${stats.chunk} writes=${stats.writes} seconds=${stats.seconds} nativeQr=${stats.nativeQr} withResponse=${stats.withResponse}`
    );
    return stats;
  });
}

export async function printSmallTest(paper: PaperWidth = loadPaper(), mode: BtMode = "safe"): Promise<PrintStats> {
  return printCanvas(await renderSmallTest(paper), mode);
}

// QR الطابعة بيتستعمل بس لو المندوب أكد إنه بيطلع على الطابعة دي - the printer QR only once confirmed for this printer
export async function printReceipt(r: RepReceipt, paper: PaperWidth = loadPaper(), mode: BtMode = "safe"): Promise<PrintStats> {
  return printCanvas(await renderReceipt(r, paper, undefined, { nativeQr: loadNativeQr() === "yes" }), mode);
}

// ===== RawBT (أندرويد): نفس بايتات ESC/POS بتتبعت لأبلكيشن RawBT (Bluetooth Classic، أسرع) =====
// RawBT (Android): the same ESC/POS bytes handed to the RawBT app (Bluetooth Classic, faster)
// intent:base64,<البايتات>#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;... ولو مش متسطب بيفتح صفحته على Google Play
// … and if it isn't installed the browser opens its Google Play page instead
export const RAWBT_PLAY_URL = "https://play.google.com/store/apps/details?id=ru.a402d.rawbtprinter";
export type RawbtJob = { url: string; bytes: number };
function base64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...Array.from(bytes.subarray(i, i + 0x8000)));
  return btoa(bin);
}
function rawbtJob(canvas: HTMLCanvasElement): RawbtJob {
  const job = escposFromCanvas(canvas); // نفس الأوامر والتحقق - the same commands and checks
  const url = `intent:base64,${base64(job.bytes)}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;S.browser_fallback_url=${encodeURIComponent(RAWBT_PLAY_URL)};end;`;
  return { url, bytes: job.bytes.length };
}
// بيتجهز قبل الضغطة (أندرويد بيفتح أبلكيشن تاني بس من ضغطة) - prepared before the tap (Android opens another app only on a tap)
export async function rawbtReceipt(r: RepReceipt, paper: PaperWidth = loadPaper()): Promise<RawbtJob> {
  return rawbtJob(await renderReceipt(r, paper, undefined, { nativeQr: loadNativeQr() === "yes" }));
}
export async function rawbtSmallTest(paper: PaperWidth = loadPaper()): Promise<RawbtJob> {
  return rawbtJob(await renderSmallTest(paper));
}
// لازم جوه الضغطة على طول - must be called straight inside the tap
export function openRawbt(job: RawbtJob) {
  console.log(`[print] mode=rawbt bytes=${job.bytes}`);
  window.location.href = job.url;
}

// 🧪 اختبار QR: سطر "اختبار QR" وتحته QR الطابعة (GS ( k) وتحته "لو شايف QR فوق اضغط ✓" - the QR test
export async function printQrTest(paper: PaperWidth = loadPaper()): Promise<PrintStats> {
  await fontsReady();
  const W = dotsFor(paper);
  const s = W / 384;
  const qr = QRCode.create(dashboardConfig.publicPrices.url, { errorCorrectionLevel: "M" });
  const cell = Math.max(3, Math.min(16, Math.round((200 * (W / dotsFor(paper))) / qr.modules.size)));
  const height = cell * qr.modules.size;
  const big = document.createElement("canvas");
  big.width = W;
  big.height = Math.round(160 * s) + height;
  const c = big.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, W, big.height);
  c.fillStyle = "#000";
  c.direction = "rtl";
  c.textBaseline = "top";
  c.textAlign = "center";
  let y = Math.round(8 * s);
  c.font = `800 ${Math.round(26 * s)}px ${FONT}`;
  c.fillText("اختبار QR الطابعة", W / 2, y);
  y += Math.round(26 * s * 1.6);
  const slot: QrSlot = { top: y, height, data: dashboardConfig.publicPrices.url, module: cell };
  y += height + Math.round(10 * s);
  c.font = `700 ${Math.round(20 * s)}px ${FONT}`;
  c.fillText("لو شايف QR فوق اضغط «طلع»", W / 2, y);
  y += Math.round(20 * s * 1.6);
  const out = finish(big, y);
  qrSlots.set(out, slot);
  return printCanvas(out);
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

// طريقة الطباعة: بلوتوث مضمون (الافتراضي) / ⚡ بلوتوث سريع (تجريبي) / RawBT (أندرويد) / 4Barcode (مشاركة)
// The print method: reliable Bluetooth (default) / fast Bluetooth (experimental) / RawBT (Android) / 4Barcode (share)
export type PrintMethod = "bt-safe" | "bt-fast" | "rawbt" | "4barcode";
const METHODS: PrintMethod[] = ["bt-safe", "bt-fast", "rawbt", "4barcode"];
const METHOD_KEY = "elsafwa:rep:print-method";
export const isBluetoothMethod = (m: PrintMethod | null) => m === "bt-safe" || m === "bt-fast";
export function loadPrintMethod(): PrintMethod {
  try {
    const v = localStorage.getItem(METHOD_KEY);
    if (v === "bluetooth") return "bt-safe"; // الإعداد القديم - the old setting
    if (v === "rawbt" && isIOS()) return "bt-safe"; // RawBT أندرويد بس - RawBT is Android only
    return METHODS.includes(v as PrintMethod) ? (v as PrintMethod) : "bt-safe";
  } catch {
    return "bt-safe";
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
    renderReceipt(r, SHARE_PAPER, dots), // بالعرض صريح = نفس رسمة 4Barcode (مش اللوجو بتاع الطابعة) - explicit width = the 4Barcode drawing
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
