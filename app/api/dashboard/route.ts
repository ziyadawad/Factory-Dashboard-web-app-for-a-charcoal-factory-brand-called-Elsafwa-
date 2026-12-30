import { NextRequest, NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { erpToday } from "@/lib/erp";
import { readCopy, saveCopy } from "@/lib/shared-copy";
import { cdnCache } from "@/lib/cdn-cache";
import { lastWrite, syncWrites } from "@/lib/last-write";
import { noCache } from "@/lib/no-cache";
import { getDashboardData } from "@/lib/data-source";
import { DashboardData } from "@/lib/types";
import { dashboardConfig } from "@/config/dashboard.config";
import { filterDashboard, filterSections, SHARE_NO_STORE, shareScopeOf, viewerAuthError } from "@/lib/share";
import { viewerOf } from "@/lib/viewer";
import { seesAll, sectionOn, viewerSections } from "@/lib/access";
import { withoutDebt, stripKeys } from "@/lib/perms";

export const dynamic = "force-dynamic";
// ERPNext ممكن ياخد لحد 3 محاولات × 8 ثواني - ERPNext may take up to 3 attempts × 8s
export const maxDuration = 30;

// كاش على مستويين: ERPNext بيتكلم مرة واحدة بالكتير كل erp.cacheSeconds مهما الشاشات سألت
// 1) Vercel CDN (Vercel-CDN-Cache-Control): مشترك بين كل الـ serverless instances وكل الشاشات
// 2) ذاكرة الـ instance: لو اتنين سألوا مع بعض على نفس الـ instance بيستنوا نفس الطلب
// Two cache levels so ERPNext is called at most once per erp.cacheSeconds however often screens poll:
// 1) Vercel CDN (Vercel-CDN-Cache-Control): shared by every serverless instance and every screen
// 2) Instance memory: concurrent requests on the same instance share one ERPNext round
const CACHE_SECONDS = dashboardConfig.erp.cacheSeconds;
const CACHE_MS = CACHE_SECONDS * 1000;
const STALE_MS = 4 * CACHE_MS;
let cached: { data: DashboardData; at: number } | null = null;
let inFlight: Promise<DashboardData> | null = null;
let startedAt = 0;

function freshData(): Promise<DashboardData> {
  // 🔄 بعد أي عملية / زرار التحديث: من ERPNext على طول، ومش من طلب بدأ قبلها - after an action / the refresh button: straight
  // from ERPNext, never from a request that started before it
  const force = noCache(cached?.at);
  if (!force && cached && Date.now() - cached.at < CACHE_MS) return Promise.resolve(cached.data);
  // ⚡ سيرفر لسه صاحي أو نسخته خلصت من قريب: النسخة المشتركة بترد على طول والجديدة بتيجي في الخلفية - a new instance, or a copy that
  // just expired: the shared copy answers at once while the new one loads behind
  if (!force && !inFlight) return quick();
  return load(force);
}
async function quick(): Promise<DashboardData> {
  const copy = cached && Date.now() - cached.at < STALE_MS ? { at: cached.at, value: cached.data } : await readCopy<DashboardData>("dashboard");
  if (!copy || noCache(copy.at) || Date.now() - copy.at > STALE_MS || new Date(copy.value.updatedAt).toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }) !== erpToday()) return load(false);
  if (!cached || copy.at > cached.at) cached = { data: copy.value, at: copy.at };
  if (Date.now() - copy.at >= CACHE_MS) waitUntil(load(false).catch(() => undefined));
  return copy.value;
}
function load(force: boolean): Promise<DashboardData> {
  if (!inFlight || (force && Date.now() - startedAt > 1_000) || startedAt < lastWrite()) {
    const started = (startedAt = Date.now());
    const mine: Promise<DashboardData> = getDashboardData()
      .then((data) => {
        if (startedAt === started) {
          cached = { data, at: Date.now() };
          if (!data.erpOffline && !data.erpErrors.length) waitUntil(saveCopy("dashboard", started, data, STALE_MS / 1000));
        }
        if (data.erpErrors.length > 0) console.error("[erp] errors this refresh:", data.erpErrors);
        return data;
      })
      .finally(() => {
        if (inFlight === mine) inFlight = null;
      });
    inFlight = mine;
  }
  return inFlight;
}

export async function GET(request: NextRequest) {
  await syncWrites();
  // صاحب الداشبورد، أو لينك مشاركة (بيشوف نطاقه بس، ومن غير كاش CDN) - the owner, or a share link (its scope only, never CDN-cached)
  const denied = viewerAuthError(request);
  if (denied) return denied;
  try {
    const full = await freshData();
    const scope = shareScopeOf(request);
    if (scope) return NextResponse.json(stripKeys(filterDashboard(full, scope), new Set(["manual"])), { headers: SHARE_NO_STORE });
    // ?share= مسار كاش لينكات المشاركة بس: من غير لينك ميتكيّش أبدا (عشان الـ CDN ميديش رد كامل لينك)
    // ?share= is the share links' cache key only: without a link it is never cached (so the CDN can't serve a link the full response)
    // 👤 مستخدم مش ALL: أجزاء شاشاته بس، قبل أي حاجة تانية، ومن غير كاش CDN خالص. التصفية بالمستخدم نفسه (مش بالـ URL)
    // A non-ALL user: its screens' sections only, before anything else, and never CDN-cached. Filtered by the user itself (never the URL)
    const viewer = viewerOf(request);
    const noDebt = !!viewer && !scope && !sectionOn(viewer, "sales.debt");
    const data = noDebt ? { ...full, sales: full.sales && withoutDebt(full.sales) } : full;
    if (viewer && !seesAll(viewer)) return NextResponse.json(filterSections(data, viewerSections(viewer)), { headers: SHARE_NO_STORE });
    if (request.nextUrl.searchParams.has("share")) return NextResponse.json(data, { headers: SHARE_NO_STORE });
    if (noDebt || request.nextUrl.searchParams.has("nodebt") || request.nextUrl.searchParams.has("view")) return NextResponse.json(data, { headers: SHARE_NO_STORE });

    return NextResponse.json(data, {
      // المتصفح دايما يسأل الـ CDN، والـ CDN بيحتفظ بالرد CACHE_SECONDS - the browser asks the CDN; the CDN keeps it CACHE_SECONDS
      headers: cdnCache(CACHE_SECONDS),
    });
  } catch (error) {
    console.error("Error in dashboard API route:", error);
    return NextResponse.json(
      { error: "Failed to fetch dashboard data" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
