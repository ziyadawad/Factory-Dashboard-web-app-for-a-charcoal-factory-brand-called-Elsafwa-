// دخول تطبيق المناديب (/rep): كل مندوب برقم سري 4 أرقام في REP_PINS (JSON في Vercel بس: {"karim":"1234",...})
// الكوكي httpOnly فيه id المندوب + HMAC للرقم بتاعه (مش الرقم نفسه)، فلو رقمه اتغير بيخرج لوحده
// الكوكي متوقع بـ SESSION_SECRET (lib/session.ts)، والغلط محدود في lib/login-limit.ts
// Rep app login: each rep has a 4-digit PIN in REP_PINS (JSON, Vercel only). The httpOnly cookie holds the rep id + an
// HMAC signed with SESSION_SECRET (lib/session.ts), so changing his PIN logs him out. Wrong PINs: lib/login-limit.ts
import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { dashboardConfig } from "@/config/dashboard.config";
import { NO_STORE } from "./api-auth";
import { LOCKED_MESSAGE, startAttempt } from "./login-limit";
import { sessionMatches, signSession } from "./session";
import { openerInCookie } from "./access";
import { viewAsRep } from "./view-as";
import { viewAsOf } from "./view-as-server";

export const REP_COOKIE = "rep-session";
const app = dashboardConfig.sales.repApp;

export type RepConfig = (typeof dashboardConfig.sales.reps)[number];

// 🏭 المصنع (بيع مباشر): بيدخل التطبيق زي مندوب بالظبط (نفس الفاتورة والدفع)، بس مش جوه sales.reps فمش بيتحسب
// في أرقام المناديب. كل اللي بيدخل التطبيق = المناديب + المصنع
// The factory (direct sales) logs in like a rep (same invoice and payment), but is not in sales.reps, so it never counts
// in the reps' numbers. Everyone who can log in = the reps + the factory
export const FACTORY = dashboardConfig.sales.factory;
export const appUsers = (): RepConfig[] => [...dashboardConfig.sales.reps, FACTORY];
export const isFactory = (rep: Pick<RepConfig, "id"> | null | undefined) => !!rep && rep.id === FACTORY.id;
// 🏭 مخازن كل واحد: المندوب = عربيته بس، والمصنع = مخزن الباكتات + مخازن الشكاير + 🏪 القطاعي + 🪵 خامات الخشب - whose warehouses: a rep = his van only; the
// factory = the packets warehouse + the sack warehouses
export const SACK_WAREHOUSES = FACTORY.sacks.warehouses.map((w) => w.id);
export const warehousesOf = (rep: RepConfig): string[] => (isFactory(rep) ? [FACTORY.warehouse, ...SACK_WAREHOUSES, FACTORY.retail.warehouse, FACTORY.retail.wood.from] : [rep.warehouse]);
export const ownsWarehouse = (rep: RepConfig, warehouse: unknown) => warehousesOf(rep).includes(String(warehouse ?? ""));
export const repOfWarehouse = (warehouse: string): RepConfig | null => (warehouse ? appUsers().find((r) => ownsWarehouse(r, warehouse)) ?? null : null);
// صاحب الفاتورة من مخازن سطورها - the invoice's owner from its lines' warehouses
export const repOfWarehouses = (list: Iterable<string>): RepConfig | null => {
  const whs = new Set(list);
  return appUsers().find((r) => warehousesOf(r).some((w) => !!w && whs.has(w))) ?? null;
};
// فلتر سطور الفاتورة - the invoice-line filter
export const soldBy = (rep: RepConfig): unknown[] =>
  isFactory(rep) ? ["Sales Invoice Item", "warehouse", "in", warehousesOf(rep)] : ["Sales Invoice Item", "warehouse", "=", rep.warehouse];
// اسم اللي عمل الحاجة في السجلات - who did it, for the logs
export const actorOf = (rep: RepConfig) => (isFactory(rep) ? rep.name : `المندوب ${rep.name}`);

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
  const route = isFactory(rep) ? undefined : dashboardConfig.customers.routes.find((r) => r.repId === rep.id)?.name;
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
  const reps = appUsers().map((rep) => {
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
export const repById = (id: string) => appUsers().find((r) => r.id === id) ?? null;

const tokenText = (id: string, pin: string) => `rep:v2:${id}:${pin}`;
// 🔑 المصنع أو أي مندوب اتفتح من الداشبورد بضغطة (من غير رقم): الكوكي فيه اسم اللي فتحه ومعاد انتهائه، والاتنين جوه التوقيع
// The factory or any rep opened from the dashboard in one tap (no PIN): the cookie carries who opened it and when it ends, both signed
const viaText = (id: string, pin: string, exp: string, user: string) => `rep:via:v1:${id}:${pin}:${exp}:${user}`;
const VIA_HOURS = 12;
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
  const [id, mac = "", exp, ...user] = value.split(".");
  const pin = repPins()[id];
  const rep = repById(id);
  if (!pin || !rep) return null;
  // 🏭 المصنع: لازم اسم واحد من الأربعة جوه الكوكي (كوكي قديم من غير اسم = مش داخل) - the factory needs one of the four's name in the cookie (an old nameless one = signed out)
  if (exp === undefined) return !isFactory(rep) && sessionMatches(mac, tokenText(id, pin)) ? rep : null;
  return Number(exp) > Date.now() && user.length > 0 && sessionMatches(mac, viaText(id, pin, exp, user.join("."))) ? rep : null;
}
// مين فتحه من الداشبورد (null = دخول عادي بالرقم) - who opened it from the dashboard (null = a normal PIN login)
export const repOpenedBy = (value: string | undefined): string | null => (value && repFromCookie(value) && openerInCookie(value)) || null;

// 👁️ في معاينة الأدمن: المندوب اللي بنشوف بعينه (من غير رقم سري)، وإلا الكوكي - in the admin's preview: the previewed rep (no PIN), else the cookie
export function currentRep(jar: Parameters<typeof viewAsOf>[0]): RepConfig | null {
  const va = viewAsOf(jar);
  if (!va) return repFromCookie(jar.get(REP_COOKIE)?.value);
  const id = viewAsRep(va);
  return id ? repById(id) : null;
}

export function setRepCookie(response: NextResponse, rep: RepConfig) {
  response.cookies.set(REP_COOKIE, `${rep.id}.${signSession(tokenText(rep.id, repPins()[rep.id]))}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: app.sessionDays * 86_400,
    path: "/",
  });
}

// 🔑 جلسة من الداشبورد (المصنع أو مندوب): httpOnly وموقّعة، 12 ساعة. الرقم السري عمره ما بيخرج من السيرفر
// A session from the dashboard (the factory or a rep): httpOnly and signed, 12 hours. The PIN never leaves the server
// 🏭 دخول المصنع بالرقم بياخد نفس الكوكي (باسم اللي داخل الداشبورد) بمدة الدخول العادي - the factory's PIN login gets the same cookie (naming the dashboard user) for the normal login period
export const PIN_HOURS = app.sessionDays * 24;
export function setOpenedSession(response: NextResponse, rep: RepConfig, user: string, hours = VIA_HOURS): boolean {
  const pin = repPins()[rep.id];
  if (!pin) return false;
  const exp = String(Date.now() + hours * 3600_000);
  const mac = signSession(viaText(rep.id, pin, exp, user));
  if (!mac) return false;
  response.cookies.set(REP_COOKIE, `${rep.id}.${mac}.${exp}.${user}`, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: hours * 3600, path: "/" });
  return true;
}

export function clearRepCookie(response: NextResponse) {
  response.cookies.set(REP_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 0, path: "/" });
}

// المندوب أو رد الخطأ - the rep, or the error response
export function repAuth(request: NextRequest): { rep: RepConfig; error: null } | { rep: null; error: NextResponse } {
  if (!repsConfigured()) return { rep: null, error: NextResponse.json({ error: "REP_PINS مش متظبط على السيرفر" }, { status: 503, headers: NO_STORE }) };
  const rep = currentRep(request.cookies);
  if (!rep) return { rep: null, error: NextResponse.json({ error: "login required" }, { status: 401, headers: NO_STORE }) };
  return { rep, error: null };
}

// ===== رقم المدير (موافقة على خصم أكبر من الحد): MANAGER_PIN في Vercel، بنفس حد الغلطات =====
// The manager PIN (approves a discount above the limit): MANAGER_PIN in Vercel, with the same wrong-try limit
export const managerPinSet = () => /^\d{4,8}$/.test((process.env.MANAGER_PIN ?? "").trim());
export async function managerPinOk(ip: string, repId: string, given: string): Promise<{ ok: boolean; message: string | null }> {
  const pin = (process.env.MANAGER_PIN ?? "").trim();
  if (!managerPinSet()) return { ok: false, message: "رقم المدير (MANAGER_PIN) مش متظبط على السيرفر" };
  const attempt = await startAttempt("manager", ip, repId);
  if (attempt.locked) return { ok: false, message: LOCKED_MESSAGE };
  if (!same(given.trim(), pin)) return { ok: false, message: "رقم المدير غلط" };
  await attempt.succeeded();
  return { ok: true, message: null };
}
