// دخول تطبيق المناديب (/rep): كل مندوب برقم سري 4 أرقام في REP_PINS (JSON في Vercel بس: {"karim":"1234",...})
// الكوكي httpOnly فيه id المندوب + HMAC للرقم بتاعه (مش الرقم نفسه)، فلو رقمه اتغير بيخرج لوحده
// الغلط محدود: pinMaxTries لكل (IP + مندوب) في pinLockMinutes، وحد عام لكل الأجهزة
// Rep app login: each rep has a 4-digit PIN in REP_PINS (JSON, Vercel only). The httpOnly cookie holds the rep id + an
// HMAC of his PIN (never the PIN), so changing his PIN logs him out. Wrong PINs are limited per IP+rep plus globally
import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { dashboardConfig } from "@/config/dashboard.config";
import { NO_STORE } from "./api-auth";
import { redis, redisSettings } from "./redis";

export const REP_COOKIE = "rep-session";
const app = dashboardConfig.sales.repApp;
const GLOBAL_MAX_FAILS = 40;

export type RepConfig = (typeof dashboardConfig.sales.reps)[number];

// REP_PINS = {"karim":"1234"} - بيتقري كل طلب، بس أي تعديل في Vercel محتاج Redeploy عشان يوصل
// Read on every request, but an edit in Vercel only reaches the site after a redeploy
// المفتاح ممكن يكون id المندوب ("islam")، أو اسم خطه ("خط 3")، أو اسمه بالعربي ("اسلام عوض") - المسافات والهمزات والتاء
// المربوطة والياء وحروف الإنجليزي الكبيرة مش بتفرق. النتيجة دايما بالـ id
// The key may be the rep id ("islam"), his route name ("خط 3") or his Arabic name ("اسلام عوض"); spaces, hamzas, ة/ه,
// ى/ي and letter case don't matter. The result is always keyed by rep id
const normKey = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/[\u064B-\u0652\u0640]/g, "") // تشكيل وتطويل - diacritics and tatweel
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[\s_\-]+/g, "")
    .toLowerCase();

// المفاتيح المقبولة لكل مندوب، بالترتيب - each rep's accepted keys, in order
export function repPinKeys(rep: RepConfig): { kind: "id" | "route" | "name"; key: string }[] {
  const route = dashboardConfig.customers.routes.find((r) => r.repId === rep.id)?.name;
  return [
    { kind: "id" as const, key: rep.id },
    ...(route ? [{ kind: "route" as const, key: route }] : []),
    { kind: "name" as const, key: rep.name },
  ];
}

type PinEntry = { key: string; pin: string | null; problem: string | null };
function rawPins(): { entries: PinEntry[]; error: string | null } {
  const text = (process.env.REP_PINS ?? "").trim();
  if (!text) return { entries: [], error: "REP_PINS فاضي" };
  try {
    const raw = JSON.parse(text) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { entries: [], error: "REP_PINS لازم يبقى JSON object" };
    return {
      entries: Object.entries(raw as Record<string, unknown>).map(([key, value]) => {
        // أرقام عربي (٠-٩) أو فارسي (۰-۹) من كيبورد عربي = نفس الأرقام الإنجليزي اللي الكيباد بيبعتها
        // Arabic-Indic (٠-٩) or Persian (۰-۹) digits from an Arabic keyboard = the ASCII digits the keypad sends
        const pin = String(value ?? "")
          .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
          .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
          .replace(/\s+/g, "");
        if (/^\d{4}$/.test(pin)) return { key, pin, problem: null };
        // من غير ما نطبع الرقم - without printing the PIN
        return { key, pin: null, problem: typeof value === "number" ? "رقم مش نص (اكتبه بين \"\" عشان الصفر في الأول)" : `مش 4 أرقام (${pin.length} حرف)` };
      }),
      error: null,
    };
  } catch {
    return { entries: [], error: "REP_PINS مش JSON سليم" };
  }
}

// المندوب ← مفتاحه اللي اتلقى (أول تطابق بالترتيب: id ثم الخط ثم الاسم) - rep → its matched entry (id, then route, then name)
function matchPins() {
  const { entries, error } = rawPins();
  const byNorm = new Map<string, PinEntry>();
  for (const e of entries) if (!byNorm.has(normKey(e.key))) byNorm.set(normKey(e.key), e);
  const used = new Set<PinEntry>();
  const reps = dashboardConfig.sales.reps.map((rep) => {
    let found: { kind: string; entry: PinEntry } | null = null;
    for (const k of repPinKeys(rep)) {
      const entry = byNorm.get(normKey(k.key));
      if (entry) {
        found = { kind: k.kind, entry };
        break;
      }
    }
    if (found) used.add(found.entry);
    return { rep, found };
  });
  return { reps, entries, used, error };
}

export function repPins(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { rep, found } of matchPins().reps) if (found?.entry.pin) out[rep.id] = found.entry.pin;
  return out;
}

// حالة REP_PINS من غير أرقام: كل مندوب اتلقاله مفتاح ولا لأ، والمفاتيح اللي اتجاهلت وليه
// REP_PINS status without any PIN: each rep's matched key (or none), and the ignored keys with the reason
export function repPinsStatus() {
  const { reps, entries, used, error } = matchPins();
  return {
    error,
    reps: reps.map(({ rep, found }) => ({
      id: rep.id,
      name: rep.name,
      acceptedKeys: repPinKeys(rep).map((k) => k.key),
      matchedKey: found?.entry.key ?? null,
      matchedBy: found?.kind ?? null,
      ok: !!found?.entry.pin,
      problem: !found ? "مفيش مفتاح ليه في REP_PINS" : found.entry.problem,
    })),
    ignoredKeys: entries.filter((e) => !used.has(e)).map((e) => ({ key: e.key, problem: e.problem ?? "مش مطابق لأي مندوب" })),
  };
}
export const repsConfigured = () => Object.keys(repPins()).length > 0;
export const repById = (id: string) => dashboardConfig.sales.reps.find((r) => r.id === id) ?? null;

const token = (id: string, pin: string) => createHmac("sha256", `elsafwa-rep:${id}:${pin}`).update("rep-session-v1").digest("hex");
function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function pinMatches(id: string, given: string): boolean {
  const pin = repPins()[id];
  return !!pin && same(given.trim(), pin);
}

// المندوب من الكوكي (null = مش داخل) - the rep from the cookie (null = not logged in)
export function repFromCookie(value: string | undefined): RepConfig | null {
  if (!value) return null;
  const dot = value.indexOf(".");
  if (dot <= 0) return null;
  const id = value.slice(0, dot);
  const pin = repPins()[id];
  const rep = repById(id);
  if (!pin || !rep || !same(value.slice(dot + 1), token(id, pin))) return null;
  return rep;
}

export function setRepCookie(response: NextResponse, rep: RepConfig) {
  response.cookies.set(REP_COOKIE, `${rep.id}.${token(rep.id, repPins()[rep.id])}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: app.sessionDays * 86_400,
    path: "/",
  });
}

export function clearRepCookie(response: NextResponse) {
  response.cookies.set(REP_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 0, path: "/" });
}

// المندوب أو رد الخطأ - the rep, or the error response
export function repAuth(request: NextRequest): { rep: RepConfig; error: null } | { rep: null; error: NextResponse } {
  if (!repsConfigured()) return { rep: null, error: NextResponse.json({ error: "REP_PINS مش متظبط على السيرفر" }, { status: 503, headers: NO_STORE }) };
  const rep = repFromCookie(request.cookies.get(REP_COOKIE)?.value);
  if (!rep) return { rep: null, error: NextResponse.json({ error: "login required" }, { status: 401, headers: NO_STORE }) };
  return { rep, error: null };
}

// ===== حد الغلطات - wrong-PIN rate limit =====
export function clientIp(request: NextRequest): string {
  return (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || request.headers.get("x-real-ip") || "unknown";
}

const memoryFails = new Map<string, { count: number; until: number }>();
async function count(key: string, add: boolean): Promise<number> {
  const windowSec = app.pinLockMinutes * 60;
  if (redisSettings()) {
    try {
      if (!add) return Number((await redis<string>(["GET", key])) ?? 0);
      const value = Number((await redis<number>(["INCR", key])) ?? 0);
      if (value === 1) await redis(["EXPIRE", key, windowSec]);
      return value;
    } catch (error) {
      console.error("[rep] redis rate limit failed, using memory:", error instanceof Error ? error.message : error);
    }
  }
  const now = Date.now();
  const hit = memoryFails.get(key);
  const current = hit && hit.until > now ? hit : { count: 0, until: now + windowSec * 1000 };
  if (add) current.count += 1;
  memoryFails.set(key, current);
  return current.count;
}
const keyOf = (ip: string, id: string) => `elsafwa:rep:pinfail:${ip}:${id}`;
const GLOBAL_KEY = "elsafwa:rep:pinfail:all";

export async function pinLocked(ip: string, id: string): Promise<boolean> {
  const [mine, all] = await Promise.all([count(keyOf(ip, id), false), count(GLOBAL_KEY, false)]);
  return mine >= app.pinMaxTries || all >= GLOBAL_MAX_FAILS;
}

// ===== رقم المدير (موافقة على خصم أكبر من الحد): MANAGER_PIN في Vercel، بنفس حد الغلطات =====
// The manager PIN (approves a discount above the limit): MANAGER_PIN in Vercel, with the same wrong-try limit
export const managerPinSet = () => /^\d{4,8}$/.test((process.env.MANAGER_PIN ?? "").trim());
export async function managerPinOk(ip: string, repId: string, given: string): Promise<{ ok: boolean; message: string | null }> {
  const pin = (process.env.MANAGER_PIN ?? "").trim();
  if (!managerPinSet()) return { ok: false, message: "رقم المدير (MANAGER_PIN) مش متظبط على السيرفر" };
  const key = `elsafwa:rep:mgrfail:${ip}:${repId}`;
  if ((await count(key, false)) >= app.pinMaxTries) return { ok: false, message: `رقم المدير غلط كتير — استنى ${app.pinLockMinutes} دقيقة` };
  if (same(given.trim(), pin)) return { ok: true, message: null };
  const left = Math.max(0, app.pinMaxTries - (await count(key, true)));
  return { ok: false, message: left > 0 ? `رقم المدير غلط — فاضل ${left} محاولات` : `رقم المدير غلط كتير — استنى ${app.pinLockMinutes} دقيقة` };
}

export async function pinFailed(ip: string, id: string): Promise<number> {
  const [mine] = await Promise.all([count(keyOf(ip, id), true), count(GLOBAL_KEY, true)]);
  return Math.max(0, app.pinMaxTries - mine);
}
