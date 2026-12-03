"use client";

// طلبات تطبيق المناديب: 401 = الدخول خلص (نرجع لشاشة الرقم) - rep app requests: 401 = logged out (back to the PIN)
export class RepFetchError extends Error {
  constructor(message: string, readonly status: number, readonly body: Record<string, unknown>) {
    super(message);
  }
  // ERPNext مش بيرد أو مفيش نت = الفاتورة تستنى في الطابور - ERPNext down or no network = queue the invoice
  get queueable() {
    return this.status === 0 || this.body.queue === true || this.status >= 500;
  }
}

export async function repFetch<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      cache: "no-store",
      ...init,
      ...(init?.json !== undefined ? { method: init.method ?? "POST", body: JSON.stringify(init.json), headers: { "Content-Type": "application/json" } } : {}),
    });
  } catch {
    throw new RepFetchError("مفيش نت", 0, {});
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

export const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
