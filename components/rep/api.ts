"use client";

// طلبات تطبيق المناديب: 401 = الدخول خلص (نرجع لشاشة الرقم) - rep app requests: 401 = logged out (back to the PIN)
export class RepFetchError extends Error {
  constructor(message: string, readonly status: number, readonly body: Record<string, unknown>) {
    super(message);
  }
  // مفيش نت / مفيش رد خالص (0 أو 504) أو ERPNext مش بيرد (503 queue) = الفاتورة تستنى في الطابور. ERPNext رد ورفض
  // (502 refused / 4xx) = مش بتستنى: السبب بيبان للمندوب. الـ uuid بيمنع النسختين لو كانت اتسجلت والرد ضاع
  // No network / no answer at all (0 or 504) or ERPNext not answering (503 queue) = the invoice waits in the queue.
  // ERPNext answered and refused (502 refused / 4xx) = never queued: the reason shows. The uuid prevents a duplicate
  get queueable() {
    return this.status === 0 || this.status === 504 || this.body.queue === true;
  }
}

export async function repFetch<T>(url: string, init?: RequestInit & { json?: unknown; timeoutMs?: number }): Promise<T> {
  let res: Response;
  // مهلة (الفاتورة 15 ثانية): لو خلصت = زي مفيش نت - a timeout (15 s for an invoice): running out = like no network
  const ctrl = init?.timeoutMs ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), init!.timeoutMs) : null;
  try {
    const { json, timeoutMs, ...rest } = init ?? {};
    void timeoutMs;
    res = await fetch(url, {
      cache: "no-store",
      ...rest,
      ...(ctrl ? { signal: ctrl.signal } : {}),
      ...(json !== undefined ? { method: rest.method ?? "POST", body: JSON.stringify(json), headers: { "Content-Type": "application/json" } } : {}),
    });
  } catch {
    throw new RepFetchError(ctrl?.signal.aborted ? "النت ضعيف — ERPNext ما ردش في 15 ثانية" : "مفيش نت", 0, {});
  } finally {
    if (timer) clearTimeout(timer);
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401 && !url.includes("/login")) {
    window.location.reload();
    throw new RepFetchError("login required", 401, body);
  }
  if (!res.ok) throw new RepFetchError(String(body.error ?? `HTTP ${res.status}`), res.status, body);
  return body as T;
}

// ✏️ تعديلاتي الأخيرة (10 دقايق): بتتحط فوق القايمة اللي جاية من السيرفر لحد ما كل السيرفرات تتحدث (كاشهم 5 دقايق)
// My recent edits (10 min): laid over the list from the server until every server instance refreshes (5-min caches)
const EDITS_KEY = "elsafwa:rep:edits";
type RecentEdit = { at: number; from: string; customer: { id: string } & Record<string, unknown> };
export function rememberEdit(from: string, customer: { id: string } & Record<string, unknown>) {
  try {
    const all = JSON.parse(window.localStorage.getItem(EDITS_KEY) ?? "[]") as RecentEdit[];
    window.localStorage.setItem(EDITS_KEY, JSON.stringify([...all.filter((e) => e.from !== from && Date.now() - e.at < 600_000), { at: Date.now(), from, customer }]));
  } catch {}
}
export function withRecentEdits<T extends { id: string }>(list: T[]): T[] {
  try {
    const all = (JSON.parse(window.localStorage.getItem(EDITS_KEY) ?? "[]") as RecentEdit[]).filter((e) => Date.now() - e.at < 600_000);
    window.localStorage.setItem(EDITS_KEY, JSON.stringify(all));
    if (!all.length) return list;
    const by = new Map(all.map((e) => [e.from, e.customer]));
    return list.map((c) => (by.has(c.id) ? ({ ...c, ...by.get(c.id) } as T) : c));
  } catch {
    return list;
  }
}

// 👤 بروفايلي على الموبايل: آخر نسخة لكل شهر ("" = الشهر الحالي)، وطلب واحد شغال في نفس الوقت (للتحميل المسبق)
// My profile on the phone: the last copy per month ("" = the current month), and one request in flight (for prefetch)
const PROFILE_KEY = "elsafwa:rep:profile:";
export function cachedProfile<T>(month: string): T | null {
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY + month);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
const profileLoading = new Map<string, Promise<unknown>>();
export function fetchProfile<T>(month: string): Promise<T> {
  const running = profileLoading.get(month);
  if (running) return running as Promise<T>;
  const task = repFetch<T>(`/api/rep/profile${month ? `?month=${month}` : ""}`)
    .then((data) => {
      try {
        window.localStorage.setItem(PROFILE_KEY + month, JSON.stringify(data));
      } catch {}
      return data;
    })
    .finally(() => profileLoading.delete(month));
  profileLoading.set(month, task);
  return task;
}
export function forgetProfiles() {
  try {
    for (const k of Object.keys(window.localStorage)) if (k.startsWith(PROFILE_KEY)) window.localStorage.removeItem(k);
  } catch {}
}

export const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
