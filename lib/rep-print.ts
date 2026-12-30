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
import { sackWord } from "./retail";

export type PaperWidth = 58 | 80;
// serial = 💻 بلوتوث عادي متقرن بالجهاز (منفذ COM) — تطبيق المصنع بس - a classic Bluetooth printer paired as a COM port (the factory app only)
export type PrinterKind = "bluetooth" | "usb" | "serial";
export type SavedPrinter = { kind: PrinterKind; id: string; name: string; vendorId?: number; productId?: number };

const SETTINGS_KEY = "elsafwa:rep:printer";
const PAPER_KEY = "elsafwa:rep:paper";
export const dotsFor = (paper: PaperWidth) => (paper === 80 ? 576 : 384);

export function loadPaper(): PaperWidth {
  try {
    // الافتراضي 80 مم - 80 mm by default
    return window.localStorage.getItem(PAPER_KEY) === "58" ? 58 : 80;
  } catch {
    return 80;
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
type BtDevice = { id: string; name?: string; gatt?: { connect: () => Promise<BtServer>; connected: boolean; disconnect?: () => void }; addEventListener?: (type: string, run: () => void) => void };
type Bluetooth = Partial<Pick<EventTarget, "addEventListener" | "removeEventListener">> & { getAvailability?: () => Promise<boolean>; requestDevice: (o: unknown) => Promise<BtDevice>; getDevices?: () => Promise<BtDevice[]> };
type UsbEndpoint = { endpointNumber: number; direction: "in" | "out"; type: string };
type UsbInterface = { interfaceNumber: number; alternate: { endpoints: UsbEndpoint[] } };
type UsbDevice = {
  productName?: string; vendorId: number; productId: number; opened: boolean; serialNumber?: string;
  configuration: { interfaces: UsbInterface[] } | null;
  open: () => Promise<void>; selectConfiguration: (n: number) => Promise<void>; claimInterface: (n: number) => Promise<void>;
  transferOut: (ep: number, data: BufferSource) => Promise<unknown>;
};
type Usb = { requestDevice: (o: unknown) => Promise<UsbDevice>; getDevices: () => Promise<UsbDevice[]>; addEventListener?: (type: string, run: () => void) => void };

// Web Serial: منفذ COM (طابعة بلوتوث عادية متقرنة) - Web Serial: a COM port (a paired classic Bluetooth printer)
type SerialInfo = { usbVendorId?: number; usbProductId?: number; bluetoothServiceClassId?: number | string };
type SerialPortLike = {
  open: (o: { baudRate: number; bufferSize?: number }) => Promise<void>; close: () => Promise<void>; forget?: () => Promise<void>;
  getInfo: () => SerialInfo; writable: WritableStream<Uint8Array> | null; addEventListener?: (type: string, run: () => void) => void;
};
type Serial = { requestPort: (o?: unknown) => Promise<SerialPortLike>; getPorts: () => Promise<SerialPortLike[]>; addEventListener?: (type: string, run: () => void) => void; removeEventListener?: (type: string, run: () => void) => void };

const nav = () => (typeof navigator === "undefined" ? {} : (navigator as unknown as { bluetooth?: Bluetooth; usb?: Usb; serial?: Serial }));
export const serialSupported = () => !!nav().serial;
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

// ===== أخطاء الطباعة بالعربي - print errors in Arabic =====
// off = البلوتوث مقفول / مفيش، unsupported = المتصفح مفيهوش Web Bluetooth - Bluetooth off or missing / no Web Bluetooth
class BluetoothStateError extends Error {
  constructor(readonly state: "off" | "unsupported") {
    super(`bluetooth ${state}`);
  }
}
// false = مقفول أكيد؛ متصفح مش بيقول = بنكمل - false = surely off; a browser that doesn't tell = carry on
export const bluetoothOff = async () => (await nav().bluetooth?.getAvailability?.().catch(() => true)) === false;
async function requireBluetooth(): Promise<Bluetooth> {
  const bt = nav().bluetooth;
  if (!bt) throw new BluetoothStateError("unsupported");
  if (await bluetoothOff()) throw new BluetoothStateError("off");
  return bt;
}

const PRINT_ERRORS = {
  off: "البلوتوث مقفول 📴 — افتح البلوتوث من الموبايل وحاول تاني",
  unsupported: "المتصفح ده مش بيدعم الطباعة بالبلوتوث — افتح التطبيق من Chrome على أندرويد",
  cancelled: "مختارتش الطابعة — دوس طباعة تاني واختار الطابعة",
  unreachable: "الطابعة مش ظاهرة — اتأكد إنها مفتوحة وقريبة منك",
  lost: "الاتصال بالطابعة اتقطع — قرّب منها وحاول تاني",
  denied: "لازم تسمح بالبلوتوث للموقع من إعدادات المتصفح",
  other: "حصلت مشكلة في الطباعة — حاول تاني",
};
// 🏭 تطبيق المصنع بيتفتح على لابتوب ويندوز كمان، فالكلام مش عن الموبايل بس؛ وبيفتكر جهاز الـ BLE طول ما الصفحة مفتوحة عشان يرجعله لوحده
// The factory app also runs on a Windows laptop, so its words aren't phone-only; it also keeps the BLE device while the page is open so it can
// reconnect by itself. Off for the reps' app
let factoryMode = false;
let factoryDevice: BtDevice | null = null;
export function setFactoryPrinting(on: boolean) {
  factoryMode = on;
}
const FACTORY_ERRORS: Partial<typeof PRINT_ERRORS> = {
  off: "البلوتوث مقفول 📴 — افتحه من الجهاز وحاول تاني",
  unsupported: "المتصفح ده مش بيدعم البلوتوث — افتح التطبيق من Chrome أو Edge",
  cancelled: "مختارتش الطابعة — دوس تاني واختارها",
  unreachable: "الطابعة مش بترد — اتأكد إنها مفتوحة وقريبة، ومش متوصلة بموبايل أو تاب تاني",
  denied: "المتصفح منع الاتصال — اسمح للموقع بالطابعة من إعدادات المتصفح",
};
// أي غلط طباعة ← رسالة واضحة للمندوب، والغلط الأصلي في الـ console بس
// Any print error → a clear message for the rep; the technical error goes to the console only
// own = كلام مختلف لنفس الغلط حسب المكان (شريط الطابعة) - own = different words for the same error by place (the printer bar)
export async function printErrorText(error: unknown, own: Partial<typeof PRINT_ERRORS> = {}): Promise<string> {
  const PRINT_TEXT = { ...PRINT_ERRORS, ...(factoryMode ? FACTORY_ERRORS : {}), ...own };
  console.error("[print]", error);
  // رسالة عربي جاهزة (مفيش طابعة محفوظة / فيه طباعة شغالة) - already a message for the rep
  if (error instanceof NoPrinterError || error instanceof PrintBusyError) return error.message;
  if (error instanceof BluetoothStateError) return PRINT_TEXT[error.state];
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  const text = error instanceof Error || error instanceof DOMException ? error.message : String(error);
  // Chrome بيقول NotFoundError على الرفض كمان، فالكلام بيتشاف الأول - Chrome also uses NotFoundError for a refusal, so the text comes first
  if (name === "NotAllowedError" || /denied|permission to scan|disabled web bluetooth|globally disabled|permissions policy/i.test(text)) return PRINT_TEXT.denied;
  if (/adapter (is )?not available|bluetooth (is )?(turned )?off/i.test(text)) return PRINT_TEXT.off;
  // الطباعة وقفت في النص: ممكن البلوتوث نفسه اتقفل - stopped midway: Bluetooth itself may have been turned off
  if ((name === "NotFoundError" || name === "NetworkError" || error instanceof FastModeError) && loadPrinter()?.vendorId === undefined && (await bluetoothOff())) return PRINT_TEXT.off;
  if (error instanceof FastModeError || /gatt server is disconnected|gatt operation/i.test(text)) return PRINT_TEXT.lost;
  if (name === "NotFoundError" || name === "AbortError") return PRINT_TEXT.cancelled;
  if (name === "NetworkError" || /out of range|no longer in range|connection (attempt )?failed/i.test(text)) return PRINT_TEXT.unreachable;
  return PRINT_TEXT.other;
}

type Link = { kind: "bluetooth"; ch: BtCharacteristic; server: BtServer; device: BtDevice } | { kind: "usb"; device: UsbDevice; ep: number } | { kind: "serial"; port: SerialPortLike };
let link: Link | null = null;
const linkAlive = () => (link?.kind === "bluetooth" ? link.server.connected : link?.kind === "usb" ? link.device.opened : link?.kind === "serial" ? !!link.port.writable : false);

// ===== حالة الطابعة للشاشة (شريط فوق زرار الحفظ) - the printer's status for the screen (the bar above Save) =====
export type PrinterStatus = { phase: "off" | "connecting" | "connected"; name: string };
const NOT_CONNECTED: PrinterStatus = { phase: "off", name: "" };
let status: PrinterStatus = NOT_CONNECTED;
let connecting = 0; // محاولات توصيل شغالة - connection attempts running now
const listeners = new Set<() => void>();
function refreshStatus() {
  const phase = connecting > 0 ? "connecting" : linkAlive() ? "connected" : "off";
  const name = phase === "connected" ? loadPrinter()?.name ?? "" : "";
  if (phase === status.phase && name === status.name) return;
  status = { phase, name };
  listeners.forEach((run) => run());
}
async function whileConnecting<T>(job: Promise<T>): Promise<T> {
  connecting++;
  refreshStatus();
  try {
    return await job;
  } finally {
    connecting--;
    refreshStatus();
  }
}
export const printerStatus = () => status;
export const printerStatusOnServer = () => NOT_CONNECTED;
export function watchPrinter(run: () => void): () => void {
  listeners.add(run);
  return () => void listeners.delete(run);
}
// البلوتوث اتفتح / اتقفل من الموبايل (لو المتصفح بيقول) - Bluetooth switched on / off on the phone (if the browser tells)
export function watchBluetooth(run: () => void): () => void {
  const bt = nav().bluetooth;
  bt?.addEventListener?.("availabilitychanged", run);
  return () => bt?.removeEventListener?.("availabilitychanged", run);
}
// الطابعة اتقفلت أو بعدت: الوصلة بتتشال والشريط بيتغير لوحده - the printer went off or away: the link is dropped and the bar changes by itself
const watched = new WeakSet<object>();
function watchDrop(source: { addEventListener?: (type: string, run: () => void) => void }, event: string) {
  if (watched.has(source)) return;
  watched.add(source);
  source.addEventListener?.(event, () => {
    if (link && !linkAlive()) link = null;
    refreshStatus();
  });
}
// المتصفح ممكن يفضل مستني طابعة مقفولة للأبد - the browser may wait forever for a printer that is off
const CONNECT_MS = 20_000;
async function gattConnect(gatt: NonNullable<BtDevice["gatt"]>): Promise<BtServer> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      if (!gatt.connected) gatt.disconnect?.(); // بيلغي المحاولة - cancels the attempt
      reject(new DOMException("connection attempt failed: timeout", "NetworkError"));
    }, CONNECT_MS);
  });
  try {
    return await Promise.race([gatt.connect(), late]);
  } finally {
    clearTimeout(timer);
  }
}

async function bluetoothLink(device: BtDevice): Promise<Link> {
  if (!device.gatt) throw new Error("الجهاز ده مش طابعة Bluetooth");
  watchDrop(device, "gattserverdisconnected");
  const server = await gattConnect(device.gatt);
  const services = await server.getPrimaryServices();
  for (const s of services) {
    for (const ch of await s.getCharacteristics().catch(() => [] as BtCharacteristic[])) {
      if (ch.properties.write || ch.properties.writeWithoutResponse) return { kind: "bluetooth", ch, server, device };
    }
  }
  server.disconnect();
  throw new Error("الطابعة دي مش بتقبل كتابة على BLE — لازم طابعة BLE (مش Bluetooth Classic بس)");
}

async function usbLink(device: UsbDevice): Promise<Link> {
  const usb = nav().usb;
  if (usb) watchDrop(usb, "disconnect");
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

// 💻 منفذ COM: الفتح نفسه بيوصّل بالطابعة (البلوتوث العادي ملوش سرعة، فالرقم شكلي) - a COM port: opening it is what connects the printer
// (classic Bluetooth has no baud rate; the number is only a formality)
const inTime = async <T,>(job: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([job, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new DOMException("connection attempt failed: timeout", "NetworkError")), ms)))]);
  } finally {
    clearTimeout(timer);
  }
};
const closePort = (port: SerialPortLike) => void Promise.resolve().then(() => port.close()).catch(() => {});
async function serialLink(port: SerialPortLike): Promise<Link> {
  if (!port.writable) {
    const opening = port.open({ baudRate: 9600, bufferSize: 4096 });
    await inTime(opening, CONNECT_MS).catch((error) => {
      opening.then(() => closePort(port), () => {}); // فتح متأخر بعد ما يئسنا - opened late, after we gave up
      throw error;
    });
  }
  if (!watched.has(port)) {
    watched.add(port);
    port.addEventListener?.("disconnect", () => dropSerial(port));
  }
  return { kind: "serial", port };
}
function dropSerial(port: SerialPortLike) {
  if (link?.kind === "serial" && link.port === port) link = null;
  refreshStatus();
}
const portId = (i: SerialInfo) => `serial:${i.usbVendorId ?? ""}:${i.usbProductId ?? ""}:${i.bluetoothServiceClassId ?? ""}`;
// الطابعة رجعت (USB اتركب / منفذ ظهر) - the printer came back (USB plugged in / a port appeared)
export function watchPorts(run: () => void): () => void {
  const { serial, usb } = nav();
  serial?.addEventListener?.("connect", run);
  usb?.addEventListener?.("connect", run);
  return () => {
    serial?.removeEventListener?.("connect", run);
    (usb as unknown as EventTarget | undefined)?.removeEventListener?.("connect", run);
  };
}

// اختيار طابعة جديدة (لازم بعد ضغطة) - pick a new printer (needs a tap)
export const pickPrinter = (kind: PrinterKind): Promise<SavedPrinter> => whileConnecting(choosePrinter(kind));
// كل اختيار جديد بيلغي نتيجة أي توصيل في الخلفية أقدم منه - a new choice cancels the result of any older background connection
let choice = 0;
function takeLink(next: Link) {
  if (link?.kind === "bluetooth" && !(next.kind === "bluetooth" && next.device.id === link.device.id)) link.server.disconnect();
  if (link?.kind === "serial" && !(next.kind === "serial" && next.port === link.port)) closePort(link.port);
  link = next;
  choice++;
}
async function choosePrinter(kind: PrinterKind): Promise<SavedPrinter> {
  if (kind === "bluetooth") {
    const bt = await requireBluetooth(); // قبل ما قايمة الأجهزة تتفتح - before the device chooser opens
    const device = await bt.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
    takeLink(await bluetoothLink(device));
    factoryDevice = factoryMode ? device : null;
    const saved = { kind, id: device.id, name: device.name || "طابعة Bluetooth" };
    savePrinter(saved);
    return saved;
  }
  if (kind === "serial") {
    const serial = nav().serial;
    if (!serial) throw new NoPrinterError("المتصفح ده مش بيدعم منافذ COM — افتح التطبيق من Chrome أو Edge");
    const port = await serial.requestPort();
    takeLink(await serialLink(port));
    // منفذ واحد بس مسموح = بعد كده بنرجعله هو من غير لخبطة (المتصفح مش بيقول رقم المنفذ) - only one port stays allowed, so reconnecting can't
    // pick the wrong one (the browser never tells the port's number)
    for (const other of await serial.getPorts().catch(() => [])) if (other !== port) await other.forget?.().catch(() => {});
    const info = port.getInfo();
    const saved: SavedPrinter = { kind, id: portId(info), name: info.usbVendorId !== undefined ? "طابعة COM (كابل USB)" : "طابعة بلوتوث (COM)", ...(info.usbVendorId !== undefined ? { vendorId: info.usbVendorId, productId: info.usbProductId } : {}) };
    savePrinter(saved);
    return saved;
  }
  const usb = nav().usb;
  if (!usb) throw new Error("المتصفح ده مفيهوش USB");
  const device = await usb.requestDevice({ filters: [] });
  takeLink(await usbLink(device));
  const saved = { kind, id: `${device.vendorId}:${device.productId}:${device.serialNumber ?? ""}`, name: device.productName || "طابعة USB", vendorId: device.vendorId, productId: device.productId };
  savePrinter(saved);
  return saved;
}

export function forgetPrinter() {
  if (link?.kind === "bluetooth") link.server.disconnect();
  if (link?.kind === "serial") closePort(link.port);
  link = null;
  factoryDevice = null;
  choice++;
  savePrinter(null);
  refreshStatus();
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
  if (link?.kind === "serial" && linkAlive()) return link;
  linking ??= whileConnecting(connectLink()).finally(() => {
    linking = null;
  });
  return linking;
}
// وصّل الطابعة المحفوظة من بدري (وهي الفاتورة بتترسم) عشان مفيش وقت اتصال ساعة الطباعة - connect early (while the receipt
// renders) so printing has no connect delay. الغلط بيتساب للطباعة نفسها - errors are left to the print itself
export const connectSavedPrinter = async (): Promise<void> => void (await ensureLink());
export function connectPrinterEarly() {
  if (!loadPrinter()) return;
  ensureLink().catch(() => {});
}
async function connectLink(): Promise<Link> {
  if (link?.kind === "bluetooth" && link.server.connected) return link;
  if (link?.kind === "usb" && link.device.opened) return link;
  if (link?.kind === "serial" && linkAlive()) return link;
  const saved = loadPrinter();
  const mine = choice;
  if (saved?.kind === "bluetooth") await requireBluetooth();
  if (!saved) throw new NoPrinterError("مفيش طابعة متوصلة — اختار طابعة من الإعدادات");
  if (saved.kind === "bluetooth") {
    const devices = (await nav().bluetooth?.getDevices?.().catch(() => [])) ?? [];
    const device = devices.find((d) => d.id === saved.id) ?? (factoryDevice?.id === saved.id ? factoryDevice : undefined);
    // Bluefy (آيفون) مش بيفتكر الطابعة بعد ما الصفحة تتقفل - Bluefy (iPhone) doesn't remember the printer after a reload
    if (!device) throw new NoPrinterError("وصّل الطابعة تاني (اضغط \"اختار طابعة\" في الإعدادات)");
    const made = await bluetoothLink(device);
    if (mine !== choice) {
      // المندوب اختار طابعة (أو نساها) وإحنا بنوصّل - the rep picked (or forgot) a printer meanwhile
      const now = link as Link | null;
      if (made.kind === "bluetooth" && !(now?.kind === "bluetooth" && now.device.id === device.id)) made.server.disconnect();
      if (now && linkAlive()) return now;
      throw new NoPrinterError("مفيش طابعة متوصلة — اختار طابعة من الإعدادات");
    }
    link = made;
    return link;
  }
  if (saved.kind === "serial") {
    const ports = (await nav().serial?.getPorts().catch(() => [])) ?? [];
    const port = ports.find((p) => portId(p.getInfo()) === saved.id) ?? (ports.length === 1 ? ports[0] : undefined);
    if (!port) throw new NoPrinterError("وصّل الطابعة تاني من الإعدادات");
    const made = await serialLink(port);
    if (mine !== choice) {
      const now = link as Link | null;
      if (!(now?.kind === "serial" && now.port === port)) closePort(port);
      if (now && linkAlive()) return now;
      throw new NoPrinterError("مفيش طابعة متوصلة — اختار طابعة من الإعدادات");
    }
    link = made;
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
  if (l.kind === "serial") {
    stats.chunk = 1024;
    // close = المتصفح بيستنى كل البايتات تخرج فعلا؛ والمنفذ نفسه بيفضل مفتوح - closing the writer waits until every byte is really out; the port
    // itself stays open. طابعة اتقفلت من غير ما الويندوز يقول = مهلة - a printer switched off silently = a time limit
    let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
    try {
      writer = l.port.writable!.getWriter();
      for (let i = 0; i < bytes.length; i += 1024) {
        await inTime(writer.write(bytes.slice(i, i + 1024)), 15_000);
        stats.writes++;
      }
      await inTime(writer.close(), 30_000);
    } catch (error) {
      // المنفذ مش بيتقفل طول ما الكاتب ماسكه - the port can't close while the writer still holds it
      writer?.abort().catch(() => {});
      writer?.releaseLock();
      closePort(l.port);
      dropSerial(l.port);
      throw error;
    }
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
    throw new FastModeError("الطباعة اتقطعت", { cause: error });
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

// اللوجو أبيض وأسود صافي بالمقاس - the logo as plain 1-bit at its size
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
//
// كل سطر كلام ليه ارتفاع ثابت: max(حجم الخط × 1.6، الحبر الحقيقي للخط فوق وتحت خط الأساس) + 6 نقط فاصل، والعنوان والرقم
// في نفس السطر على نفس خط الأساس. الخطوط الفاصلة ليها 12 نقطة فوق و12 تحت فعمرها ما بتقطع كلام. القياس من الخط نفسه
// (Cairo من جوه الأبلكيشن) فالنتيجة نفسها على أندرويد وآيفون
// Every text row has a fixed height: max(size × 1.6, the font's real ink above + below the baseline) + a 6-dot gap; the
// label and the number in a row share one baseline. Separators get 12 dots above and below so they never cross text.
// Measured from the bundled Cairo itself, so the result is identical on Android and iPhone
export async function renderReceipt(r: RepReceipt, paper: PaperWidth, opts: { nativeQr?: boolean; foot?: string } = {}): Promise<HTMLCanvasElement> {
  await fontsReady();
  const W = dotsFor(paper);
  const s = W / 384; // المقاس على 58mm - sizes are tuned for 58 mm
  const u = W / 576; // نقط الطابعة على 80mm (6 نقط فاصل، 12 حوالين الخط) - printer dots at 80 mm (6-dot gap, 12 around lines)
  const M = Math.round(10 * s);
  const big = document.createElement("canvas");
  big.width = W;
  big.height = Math.round(1.6 * 2300 * s + r.items.length * 140 * s + (r.payments?.length ?? 0) * 200 * s + ((r.customerAddress?.length ?? 0) + (opts.foot?.length ?? 0)) * 3 * s);
  const c = big.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, W, big.height);
  c.fillStyle = "#000";
  c.direction = "rtl";
  c.textBaseline = "alphabetic";
  const K = 1.08; // +8%
  const GAP = Math.round(6 * u);
  const LINE_PAD = Math.round(12 * u);
  let y = M;

  // الخط تقيل دايما (700 / 800) عشان يطلع أسود مليان - always a heavy weight so it prints solid black
  const fontOf = (px: number, weight = 400) => `${weight >= 800 ? 800 : 700} ${Math.round(px * s * K)}px ${FONT}`;
  // الحبر الحقيقي للخط فوق وتحت خط الأساس (أطول حروف عربي وأرقام وإنجليزي) - the font's real ink above / below the baseline
  const PROBE = "أإآلطظكـجيعغقژپ0123456789TESTgjy()";
  const metrics = new Map<string, { asc: number; desc: number }>();
  const ink = (px: number, weight = 400) => {
    const f = fontOf(px, weight);
    let m = metrics.get(f);
    if (!m) {
      c.font = f;
      const t = c.measureText(PROBE);
      m = { asc: Math.ceil(t.actualBoundingBoxAscent), desc: Math.ceil(t.actualBoundingBoxDescent) };
      metrics.set(f, m);
    }
    return m;
  };
  type Cell = { text: string; px: number; weight?: number; x: number; align: CanvasTextAlign; ltr?: boolean; maxW?: number };
  // سطر واحد: كل الخانات على نفس خط الأساس، وبعدين ننزل ارتفاع السطر + الفاصل - one row: every cell on one baseline
  const textRow = (cells: Cell[]) => {
    let asc = 0;
    let desc = 0;
    let minH = 0;
    for (const cell of cells) {
      const m = ink(cell.px, cell.weight);
      asc = Math.max(asc, m.asc);
      desc = Math.max(desc, m.desc);
      minH = Math.max(minH, Math.round(cell.px * s * K * 1.6));
    }
    const h = Math.max(minH, asc + desc);
    const baseline = y + Math.round((h - (asc + desc)) / 2) + asc;
    for (const cell of cells) {
      if (!cell.text) continue;
      c.font = fontOf(cell.px, cell.weight);
      c.direction = cell.ltr ? "ltr" : "rtl";
      c.textAlign = cell.align;
      if (cell.maxW !== undefined) c.fillText(cell.text, cell.x, baseline, Math.max(1, cell.maxW));
      else c.fillText(cell.text, cell.x, baseline);
    }
    c.direction = "rtl";
    y += h + GAP;
  };
  const measure = (text: string, px: number, weight = 400) => {
    c.font = fontOf(px, weight);
    return c.measureText(text).width;
  };
  // الكلام الطويل بيكمل في سطور بعرض معين - long text wrapped to a width
  const wrap = (text: string, px: number, weight: number, firstW: number, restW = firstW) => {
    const out: string[] = [];
    let cur = "";
    for (const w of text.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${w}` : w;
      if (measure(next, px, weight) > (out.length ? restW : firstW) && cur) {
        out.push(cur);
        cur = w;
      } else cur = next;
    }
    if (cur) out.push(cur);
    return out.length ? out : [""];
  };
  // خط فاصل: 12 نقطة فوق و12 تحت - a separator: 12 dots above and below
  const line = (thick = 2) => {
    y += LINE_PAD - GAP; // السطر اللي فوق ساب 6 خلاص - the row above already left its 6-dot gap
    c.fillRect(M, y, W - 2 * M, Math.max(1, Math.round(thick * s)));
    y += Math.max(1, Math.round(thick * s)) + LINE_PAD;
  };
  const center = (text: string, px: number, weight = 400, ltr = false) =>
    textRow([{ text, px, weight, x: W / 2, align: "center", ltr, maxW: W - 2 * M }]);
  // سطر: عنوان يمين وقيمة شمال على نفس خط الأساس (الكلام مايدخلش على الرقم) - a row: label right, value left, one baseline
  const row = (label: string, value: string, px = 20, weight = 400, valueWeight = weight) => {
    const valueW = Math.min(measure(value, px, valueWeight), (W - 2 * M) * 0.6);
    textRow([
      { text: label, px, weight, x: W - M, align: "right", maxW: Math.max(40, W - 2 * M - valueW - 12 * s) },
      { text: value, px, weight: valueWeight, x: M, align: "left", ltr: true, maxW: (W - 2 * M) * 0.6 },
    ]);
  };
  // سطر كلام لوحده يمين (بيكمل في سطور لو طويل) - a right-aligned line of its own (wraps when long)
  const para = (text: string, px: number, weight = 400) => {
    for (const l of wrap(text, px, weight, W - 2 * M)) textRow([{ text: l, px, weight, x: W - M, align: "right", maxW: W - 2 * M }]);
  };
  // شريط أسود بكلام أبيض (مؤقتة / نسخة) - a black band with white text (temporary / copy)
  const band = (text: string, px: number) => {
    const m = ink(px, 800);
    const h = m.asc + m.desc + Math.round(16 * u);
    c.fillRect(M, y, W - 2 * M, h);
    c.fillStyle = "#fff";
    c.font = fontOf(px, 800);
    c.textAlign = "center";
    c.fillText(text, W / 2, y + Math.round(8 * u) + m.asc, W - 2 * M);
    c.fillStyle = "#000";
    y += h + LINE_PAD;
  };

  const img = await logo();
  if (img) {
    // للطابعة: اللوجو بحد أقصى 160 نقطة وأبيض وأسود صافي (من غير تنقيط) - for the printer: at most 160 dots, plain 1-bit
    const size = Math.min(160, Math.round(110 * s));
    c.drawImage(oneBit(img, size), Math.round((W - size) / 2), y);
    y += size + Math.round(8 * u);
  }
  center(r.companyName, 26, 800);
  const collection = r.kind === "collection";
  if (collection) center("إيصال تحصيل", 26, 800);
  if (r.temporary) band("فاتورة مؤقتة — لسه ما اتسجلتش", 20);
  if (r.cancelled) center("— ملغية —", 24, 800);
  if (r.copy) band("— نسخة —", 22);
  if (r.edited) band("— معدّلة — الأرقام بعد التعديل", 20);
  line();
  center(collection ? "إيصال رقم" : "فاتورة رقم", 18);
  center(r.name, 22, 800, true);
  // ➕ فاتورة إضافة: مربوطة بالأصلية - an add-on invoice: linked to the original
  if (r.addTo && !collection) {
    center("إضافة على فاتورة", 19, 800);
    center(r.addTo, 20, 800, true);
  }
  row("التاريخ", `${r.date}  ${formatTime12(r.time, true)}`, 19);
  // 🏭 بيع مباشر من المصنع: "المصنع" مكان المندوب والعربية - factory direct sale: "المصنع" instead of the rep and van
  if (r.factory) row("البيع", "المصنع — بيع مباشر", 19, 400, 800);
  if (r.factory && r.source) row("المصدر", r.source === "retail" ? "قطاعي" : "المخزن الرئيسي", 19, 400, 800);
  if (!r.factory) row("المندوب", `${r.repName} — ${r.van}`, 19, 400, 800);
  // العميل: الاسم في نفس سطر «العميل:» (تقيل وأكبر)، والطويل بيكمل تحته بعرض الورقة، والعنوان تحته
  // The customer: the name on the SAME row as «العميل:» (bold, bigger); a long one continues full width below; then the address
  {
    const labelW = measure("العميل:", 19);
    const nameX = W - M - labelW - Math.round(8 * s);
    const nameMax = nameX - M;
    const lines = wrap(r.customerName || "—", 25, 800, nameMax, W - 2 * M);
    const shown = lines.length > 3 ? [...lines.slice(0, 2), lines.slice(2).join(" ")] : lines;
    shown.forEach((l, k) =>
      textRow(
        k === 0
          ? [
              { text: "العميل:", px: 19, x: W - M, align: "right" },
              { text: l, px: 25, weight: 800, x: nameX, align: "right", maxW: nameMax },
            ]
          : [{ text: l, px: 25, weight: 800, x: W - M, align: "right", maxW: W - 2 * M }]
      )
    );
    if (r.customerAddress) para(r.customerAddress, 17);
  }
  line();

  // 💵 إيصال تحصيل: المديونية قبل · المدفوع (كل طريقة بمبلغها) · خصم تسوية · الباقي بعد (من غير أصناف)
  // A collection: the debt before · paid (every method with its amount) · settlement discount · the rest after (no items)
  if (collection) {
    const bits = (text: string) => text.split(" · ").map((p) => p.trim().replace(/^رقم\s+/, "رقم: ")).filter(Boolean);
    if (r.previousBalance !== null) row("المديونية قبل", nf(r.previousBalance), 20);
    row("المدفوع", `${nf(r.paid)} ج.م`, 24, 800);
    const parts = r.payments ?? [];
    for (const p of parts.length ? parts : r.paymentMethod ? [{ text: r.paymentMethod, amount: r.paid, numbers: r.paymentNumbers ?? [] }] : []) {
      const [first, ...rest] = bits(`${p.text}${"failed" in p && p.failed ? " (متسجلش)" : ""}`);
      row(`• ${first ?? ""}`, nf(p.amount), 18);
      for (const piece of rest) para(piece, 17);
      for (const num of p.numbers ?? []) textRow([{ text: num, px: 17, weight: 700, x: W - M, align: "right", ltr: true }]);
    }
    const disc = r.settlementDiscount ?? 0;
    if (disc > 0) row("خصم تسوية", `− ${nf(disc)}`, 20, 700);
    if (r.note) para(`ملاحظة: ${r.note}`, 17);
    if (r.newBalance !== null) {
      line(1);
      row("الباقي بعد", `${nf(r.newBalance)} ج.م`, 23, 800);
    }
    } else {
  // جدول الأصناف - the items table
  const xName = W - M;
  const xQty = Math.round(W * 0.46);
  const xRate = Math.round(W * 0.3);
  const xAmount = M;
  // عرض كل عمود أرقام (الرقم الطويل بيتصغر هو بس) - each number column's room (a long number is narrowed on its own)
  const colW = Math.round((xQty - xRate) * 0.92);
  const amountW = Math.round(xRate - colW / 2 - M - 4 * s);
  const nameW = xName - xQty - Math.round(22 * s);
  textRow([
    { text: "الصنف", px: 17, weight: 800, x: xName, align: "right", maxW: nameW },
    { text: "كمية", px: 17, weight: 800, x: xQty, align: "center", maxW: colW },
    { text: "سعر", px: 17, weight: 800, x: xRate, align: "center", maxW: colW },
    { text: "إجمالي", px: 17, weight: 800, x: xAmount, align: "left", maxW: amountW },
  ]);
  line(1);
  for (const it of r.items) {
    const lines = wrap(it.unit === "كيس" || it.unit === "كيلو" || it.unit === "طن" ? `${it.name} (${it.sacks ? `${sackWord(it.sacks)} · ` : ""}${it.unit})` : it.name, 18, 700, nameW);
    textRow([
      { text: lines[0], px: 18, weight: 700, x: xName, align: "right", maxW: nameW },
      { text: nf(it.qty), px: 18, x: xQty, align: "center", ltr: true, maxW: colW },
      { text: nf(it.rate), px: 18, x: xRate, align: "center", ltr: true, maxW: colW },
      { text: nf(it.amount), px: 18, x: xAmount, align: "left", ltr: true, maxW: amountW },
    ]);
    for (const extra of lines.slice(1)) textRow([{ text: extra, px: 18, weight: 700, x: xName, align: "right", maxW: nameW }]);
  }
  line();
  if (r.discount > 0) {
    row("الإجمالي قبل الخصم", nf(r.subtotal), 19);
    row(r.discountReason ? `الخصم (${r.discountReason})` : "الخصم", `− ${nf(r.discount)}`, 19, 700);
  }
  row(r.discount > 0 ? "الإجمالي بعد الخصم" : "الإجمالي", `${nf(r.total)} ج.م`, 24, 800);
  row("المدفوع", nf(r.paid), 20);
  // تفاصيل الدفع: كل حتة في سطر لوحدها (الطريقة + المحفظة، وبعدين «رقم: …»، وبعدين أرقام التليفون)
  // Payment details: each piece on its own line (method + wallet, then «رقم: …», then the phone numbers)
  const pieces = (text: string) =>
    text
      .split(" · ")
      .map((p) => p.trim().replace(/^رقم\s+/, "رقم: "))
      .filter(Boolean);
  if ((r.payments?.length ?? 0) > 1) {
    for (const p of r.payments!) {
      const [first, ...rest] = pieces(`${p.text}${p.failed ? " (متسجلش)" : ""}`);
      row(`• ${first ?? ""}`, nf(p.amount), 17);
      for (const piece of rest) para(piece, 17);
      if (p.numbers?.length) for (const num of p.numbers) textRow([{ text: num, px: 17, weight: 700, x: W - M, align: "right", ltr: true }]);
    }
  } else if (r.paymentMethod) {
    for (const part of r.paymentMethod.split(" + ")) for (const piece of pieces(part)) para(piece, 17);
    // أرقام فودافون كاش كل رقم في سطر - each Vodafone Cash number on its own line
    for (const num of r.paymentNumbers ?? []) textRow([{ text: num, px: 18, weight: 700, x: W - M, align: "right", ltr: true }]);
  } else if (r.paid <= 0 && !(r.transfer && r.transfer > 0)) {
    para("آجل", 17);
  }
  // ⏳ تحويل آجل سطر لوحده، والآجل العادي سطر لوحده - the later transfer and plain credit on separate rows
  const transfer = Math.min(r.remaining, Math.max(0, r.transfer ?? 0));
  if (transfer > 0) {
    row("تحويل آجل", nf(transfer), 20, 800);
    const credit = Math.round((r.remaining - transfer) * 100) / 100;
    if (credit > 0) row("آجل", nf(credit), 20, 800);
  } else row("الباقي", nf(r.remaining), 20, 800);
  if (r.previousBalance !== null || r.newBalance !== null) {
    line(1);
    if (r.previousBalance !== null) row("رصيد العميل قبل", nf(r.previousBalance), 19);
    if (r.newBalance !== null) row(r.balanceNote ?? "رصيد العميل بعد", nf(r.newBalance), 20, 800);
  }
  }
  // ✍️ إيصال التحصيل: سطر توقيع العميل - a collection receipt: the customer's signature line
  if (collection) {
    line();
    y += Math.round(18 * s);
    textRow([{ text: "توقيع العميل:", px: 19, weight: 700, x: W - M, align: "right" }]);
    y += Math.round(26 * s);
    c.fillRect(M, y, W - 2 * M, Math.max(1, Math.round(1.5 * s)));
    y += Math.round(10 * s);
  }
  line();
  // QR ← صفحة منتجاتنا وأسعارنا: حوالي 25 مم (8 نقط للمللي = 200 نقطة) في النص، تصحيح M وهامش أبيض 3 خانات فوق وتحت
  // A QR to our products & prices page: about 25 mm (8 dots per mm = 200 dots), centered, error correction M and a
  // 3-module white quiet zone above and below
  const qr = QRCode.create(dashboardConfig.publicPrices.url, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const cell = Math.max(4, Math.round((200 * (W / dotsFor(paper))) / n));
  const qx = Math.round((W - cell * n) / 2);
  y += cell * 3;
  const slot: QrSlot | null = opts.nativeQr ? { top: y, height: cell * n, data: dashboardConfig.publicPrices.url, module: cell } : null;
  if (!slot) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (qr.modules.get(i, j)) c.fillRect(qx + j * cell, y + i * cell, cell, cell);
  y += cell * n + cell * 3;
  center("امسح وشوف منتجاتنا وأسعارنا", 20, 800);
  line();
  // 📝 ملاحظة المصنع آخر كل فاتورة (من إعداداته) - the factory's own closing note (from its settings)
  if (opts.foot) for (const l of wrap(opts.foot, 19, 700, W - 2 * M)) center(l, 19, 700);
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
// الإرسال = 🖨️ طباعة بلوتوث (كتابة من غير تأكيد بإيقاع ثابت + حاجز بتأكيد كل ~2 KB)؛ الطابعة اللي مش بتدعمه = كل كتابة بتأكيد
// Sending = paced writes without response + a confirmed barrier every ~2 KB; a printer without support = every write confirmed
async function printCanvas(canvas: HTMLCanvasElement): Promise<PrintStats> {
  return oneAtATime(async () => {
    const job = escposFromCanvas(canvas);
    const stats: PrintStats = { bytes: job.bytes.length, bands: job.bands, chunk: 0, writes: 0, seconds: 0, withResponse: true, nativeQr: job.nativeQr, mode: "fast" };
    const started = performance.now();
    await ensureLink(); // غلط الاتصال لوحده، وبعده أي غلط = اتقطع - connecting fails on its own; any error after it = dropped
    try {
      await sendFast(job.bytes, stats);
    } catch (error) {
      throw error instanceof FastModeError ? error : new FastModeError("الطباعة اتقطعت", { cause: error });
    }
    stats.seconds = Math.round((performance.now() - started) / 100) / 10;
    console.log(
      `[print] mode=${stats.mode} bytes=${stats.bytes} bands=${stats.bands} chunk=${stats.chunk} writes=${stats.writes} seconds=${stats.seconds} nativeQr=${stats.nativeQr} withResponse=${stats.withResponse}`
    );
    return stats;
  });
}

// QR الطابعة بيتستعمل بس لو المندوب أكد إنه بيطلع على الطابعة دي - the printer QR only once confirmed for this printer
export async function printReceipt(r: RepReceipt, paper: PaperWidth = loadPaper(), foot = ""): Promise<PrintStats> {
  return printCanvas(await renderReceipt(r, paper, { nativeQr: loadNativeQr() === "yes", foot }));
}

// طباعة من ضغطة واحدة: لو الطابعة مش متوصلة بنجرب المحفوظة لحظة، ولو مردتش قايمة الأجهزة بتتفتح الأول. المهلة قصيرة
// عشان المتصفح بيسمح بالقايمة ثواني بس بعد الضغطة
// Print from one tap: when not connected, the saved printer is tried for a moment; if it doesn't answer the chooser opens
// first. The wait is short because the browser only allows the chooser for a few seconds after the tap
export async function printReceiptAsking(r: RepReceipt): Promise<PrintStats> {
  await connectForPrint();
  return printReceipt(r);
}

// 🔌 الطابعة جاهزة للطباعة: المحفوظة (لو بترد) وإلا قايمة البلوتوث. لازم تبدأ من الضغطة نفسها (المتصفح بيسمح بالقايمة جوه
// الضغطة بس) — زرار «🖨️ طباعة» بيبدأها مع تحميل الإيصال في نفس الوقت
// The printer ready to print: the saved one (if it answers), else the Bluetooth chooser. Must start from the tap itself
// (the browser allows the chooser only inside a tap) — the «🖨️ طباعة» button starts it while the receipt loads
export async function connectForPrint(): Promise<void> {
  const saved = loadPrinter();
  if (saved?.kind === "usb" || saved?.kind === "serial" || (link?.kind === "bluetooth" && link.server.connected)) return;
  await requireBluetooth();
  if (saved) await Promise.race([ensureLink().catch(() => {}), sleep(2500)]);
  if (!linkAlive()) {
    await pickPrinter("bluetooth").catch((error) => {
      if (!linkAlive()) throw error; // المحفوظة ردت والقايمة مفتوحة - the saved one answered while the chooser was open
    });
  }
}

// المعاينة على الشاشة (QR صورة) - the on-screen preview (the QR as an image)
export async function receiptPreview(r: RepReceipt, paper: PaperWidth = loadPaper(), foot = ""): Promise<string> {
  return monoPreview(await renderReceipt(r, paper, { foot }));
}

// تحميل مسبق (الخط + اللوجو) عشان الفاتورة تترسم بسرعة بعد الحفظ - warm up so the receipt renders fast after saving
export function warmUpPrinting() {
  logo();
  fontsReady().catch(() => {});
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

// فاتورة تجربة - a test receipt
export function testReceipt(repName: string, van: string, companyName: string, thanks: string, factory = false): RepReceipt {
  const now = new Date();
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(now);
  return {
    name: "TEST-0001", temporary: false, date, time, repName, van, ...(factory ? { factory: true } : {}), customerName: "طباعة تجربة", customerAddress: "شارع الجمهورية — بنها",
    items: [
      { name: "ربع كيلو", qty: 10, rate: 25, amount: 250 },
      { name: "باكت 2 كيلو", qty: 2, rate: 310.5, amount: 621 },
    ],
    subtotal: 871, discount: 0, total: 871, paid: 500, remaining: 371, paymentMethod: "فودافون كاش — كاش كريم عوض · رقم 123456", paymentNumbers: ["01097012948"],
    previousBalance: 1000, newBalance: 1371,
    companyName, thanks,
  };
}
