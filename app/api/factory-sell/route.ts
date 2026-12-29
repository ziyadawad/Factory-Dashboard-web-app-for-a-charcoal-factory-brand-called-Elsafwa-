import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { canOpenApp, seesFactorySell } from "@/lib/access";
import { controlSnapshot } from "@/lib/control-store";
import { erpToday } from "@/lib/erp";
import { noCache } from "@/lib/no-cache";
import { logged } from "@/lib/ops-log";
import { appUsers, FACTORY, isFactory, repById, setOpenedSession } from "@/lib/rep-auth";
import { dashboardConfig } from "@/config/dashboard.config";
import type { SellToday, SellUser } from "@/lib/sell-types";
import { repDayInvoices } from "@/lib/rep-sales";
import { shareScopeOf } from "@/lib/share";
import { viewerOf } from "@/lib/viewer";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 🧾 «أبلكيشن البيع»: GET = فواتير النهارده (العدد والقيمة) للمناديب الأربعة والمصنع، POST { id } = يفتح تطبيق البيع باسم المصنع أو مندوب من غير رقم (صلاحية
// app_open): السيرفر بيحط كوكي httpOnly موقّع، والرقم السري عمره ما بيتبعت. كل فتحة بتتسجل
// The sell page: GET = today's invoices (count and value) for the 4 reps and the factory; POST { id } = opens the sales app as the factory or a rep with no
// PIN (the app_open permission): the server sets a signed httpOnly cookie and the PIN is never sent. Every opening is logged
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
const KEEP_MS = 45_000;
let kept: { day: string; at: number; value: SellToday } | null = null;

function viewerOr(request: NextRequest) {
  if (shareScopeOf(request)) return { viewer: null, error: json({ error: "🔒 مش مسموح" }, 403) };
  const error = dashboardAuthError(request);
  const viewer = error ? null : viewerOf(request);
  return { viewer, error: error ?? (viewer ? null : json({ error: "login required" }, 401)) };
}

export async function GET(request: NextRequest) {
  await syncWrites();
  const { viewer, error } = viewerOr(request);
  if (!viewer) return error!;
  if (!seesFactorySell(viewer)) return json({ error: "🔒 مش من صلاحياتك" }, 403);
  const day = erpToday();
  if (!kept || kept.day !== day || Date.now() - kept.at > KEEP_MS || noCache(kept.at)) {
    const round = (n: number) => Math.round(n * 100) / 100;
    const users = await Promise.all(
      appUsers().map(async (rep): Promise<SellUser> => {
        const base = { id: rep.id, name: rep.name, van: isFactory(rep) ? FACTORY.subtitle : rep.van, factory: isFactory(rep), line: dashboardConfig.customers.routes.find((x) => x.repId === rep.id)?.name ?? null };
        try {
          const live = (await repDayInvoices(rep, day)).filter((i) => !i.cancelled);
          return { ...base, invoices: live.length, total: round(live.reduce((s, i) => s + i.total, 0)) };
        } catch (e) {
          console.error(`[factory-sell] today failed (${rep.id}):`, e instanceof Error ? e.message : e);
          return { ...base, invoices: null, total: null };
        }
      })
    );
    // واحد مردش = مفيش إجمالي ناقص، ومبيتكيّشش - one missing = no partial total, and it isn't kept
    const whole = users.every((u) => u.invoices !== null);
    const value: SellToday = { users, invoices: whole ? users.reduce((s, u) => s + u.invoices!, 0) : null, total: whole ? round(users.reduce((s, u) => s + u.total!, 0)) : null };
    if (!whole) return json(value);
    kept = { day, at: Date.now(), value };
  }
  return json(kept.value);
}

async function postHandler(request: NextRequest) {
  const { viewer, error } = viewerOr(request);
  if (!viewer) return error!;
  if (!canOpenApp(viewer)) return json({ error: "🔒 الدخول من غير باسورد مش من صلاحياتك — ادخل بالرقم السري" }, 403);
  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  const rep = repById(typeof body?.id === "string" ? body.id : "");
  if (!rep) return json({ error: "اليوزر ده مش موجود" }, 404);
  if ((await controlSnapshot()).users[`rep:${rep.id}`]?.off) return json({ error: `حساب ${rep.name} متوقف — شغّله من المستخدمين والصلاحيات` }, 403);
  const response = json({ ok: true, name: rep.name });
  return setOpenedSession(response, rep, viewer.name) ? response : json({ error: `${rep.name} ملوش رقم سري على السيرفر لسه (REP_PINS)` }, 503);
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
