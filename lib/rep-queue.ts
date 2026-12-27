"use client";

// طابور الفواتير على الموبايل (IndexedDB): لو ERPNext مش بيرد الفاتورة بتتحفظ هنا وتتطبع "مؤقتة"، وبتتبعت لوحدها بعدين.
// نفس الـ uuid = السيرفر عمره ما بيعملها مرتين (حتى لو اتبعتت والرد ضاع)
// The phone's invoice queue (IndexedDB): when ERPNext doesn't answer, the invoice is kept here, printed "مؤقتة" and sent
// later on its own. The same uuid = the server never makes it twice (even if it was saved and the reply was lost)
import { dashboardConfig } from "@/config/dashboard.config";
import { inPreview } from "./view-as-client";
import { RepInvoiceRequest, RepReceipt } from "./rep-types";

export type QueuedInvoice = {
  uuid: string;
  request: RepInvoiceRequest;
  receipt: RepReceipt; // النسخة المؤقتة اللي اتطبعت - the temporary copy that was printed
  status: "waiting" | "failed";
  error?: string;
  tries: number;
  createdAt: string;
};

const DB = "elsafwa-rep";
const STORE = "queue";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "uuid" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

export async function queued(): Promise<QueuedInvoice[]> {
  if (inPreview()) return []; // 👁️ طابور الجهاز ده بتاع صاحبه - this device's queue belongs to its owner
  try {
    const all = await run<QueuedInvoice[]>("readonly", (s) => s.getAll() as IDBRequest<QueuedInvoice[]>);
    return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}
// 👁️ المعاينة متحطش ولا تشيل حاجة من الطابور - a preview never adds to or removes from the queue
export const putQueued = async (item: QueuedInvoice): Promise<unknown> => (inPreview() ? undefined : run("readwrite", (s) => s.put(item)));
export const dropQueued = async (uuid: string): Promise<unknown> => (inPreview() ? undefined : run("readwrite", (s) => s.delete(uuid)));

export function newUuid(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

// 🧪 فواتير تجربة متتبعتش أبدا: بتتمسح من الطابور أول ما التطبيق يفتح (من الكونفج) - test invoices are never sent:
// dropped from the queue when the app opens (from the config)
const isTest = (q: QueuedInvoice) =>
  (dashboardConfig.sales.repApp.blockedTestInvoices ?? []).some(
    (t) => q.receipt.repName === t.rep && q.receipt.customerName === t.customer && Math.round(q.receipt.total) === Math.round(t.total) && Date.parse(q.createdAt) < Date.parse(t.madeBefore)
  );
export async function purgeTestInvoices(): Promise<number> {
  const tests = (await queued()).filter(isTest);
  for (const t of tests) await dropQueued(t.uuid).catch(() => {});
  return tests.length;
}

// إرسال الطابور (مهلة 15 ثانية لكل فاتورة): اللي اتسجل بيتشال؛ اللي ERPNext رد ورفضه بيتعلم عليه failed بالسبب الحقيقي
// بالعربي؛ مفيش نت / مفيش رد = بيقف ويستنى (بيتبعت تاني لوحده لما النت يرجع). retryFailed = "ابعت دلوقتي" (حتى اللي اترفض)
// Flush the queue (15 s per invoice): saved ones are removed; ones ERPNext answered and refused are marked failed with
// the real reason in Arabic; no network / no answer = stop and wait (resent on its own when back online).
// retryFailed = "send now" (refused ones too)
export async function flushQueue(
  opts: { retryFailed?: boolean; only?: string; onSaved?: (item: QueuedInvoice, receipt: RepReceipt) => void } = {}
): Promise<{ sent: number; left: number; failed: number }> {
  await purgeTestInvoices();
  const list = (await queued()).filter((q) => (opts.only ? q.uuid === opts.only : opts.retryFailed || q.status === "waiting"));
  let sent = 0;
  let failed = 0;
  for (const item of list) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    try {
      const res = await fetch("/api/rep/invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        // من الطابور: التكرار اتأكد قبل كده على الموبايل - from the queue: the duplicate was already confirmed on the phone
        body: JSON.stringify({ ...item.request, confirmDuplicate: true, queued: true }),
      });
      const body = (await res.json().catch(() => ({}))) as { receipt?: RepReceipt; error?: string; queue?: boolean; purge?: boolean; viewAs?: boolean };
      if (res.ok && body.receipt) {
        await dropQueued(item.uuid);
        sent++;
        opts.onSaved?.(item, body.receipt);
        continue;
      }
      if (res.status === 410 && body.purge) {
        await dropQueued(item.uuid); // فاتورة تجربة - a test invoice
        continue;
      }
      if (res.status === 401 || body.queue || body.viewAs || res.status === 503 || res.status === 504) break; // لسه مش متاح - not available yet
      failed++;
      await putQueued({ ...item, status: "failed", error: body.error ?? `HTTP ${res.status}`, tries: item.tries + 1 });
    } catch {
      break; // مفيش نت / مفيش رد - no network / no answer
    } finally {
      clearTimeout(timer);
    }
  }
  return { sent, failed, left: (await queued()).length };
}
