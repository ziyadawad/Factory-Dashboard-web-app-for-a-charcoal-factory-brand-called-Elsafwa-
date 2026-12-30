import { NextRequest, NextResponse } from "next/server";
import { can } from "@/lib/access";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { withErpTimeout } from "@/lib/erp";
import { syncWrites } from "@/lib/last-write";
import { clientIp } from "@/lib/login-limit";
import { logOperation } from "@/lib/ops-log";
import { shareScopeOf } from "@/lib/share";
import { viewAsRefused, viewerOf } from "@/lib/viewer";
import { readWorkbook, ReviewError, reviewState, reviewWallet, runReview, saveReview, setIgnored, sheetInfo } from "@/lib/wallet-review";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

// 🔒 صلاحية wallet_review: الأدمن، واللي الأدمن يديهاله - the wallet_review permission: the admins and whoever they grant it to
function gate(request: NextRequest) {
  if (shareScopeOf(request)) return { error: json({ error: "من الدخول الرئيسي بس" }, 403) };
  const denied = dashboardAuthError(request);
  if (denied) return { error: denied };
  const viewer = viewerOf(request);
  if (!viewer || viewer.legacy || !can(viewer, "wallet_review")) return { error: json({ error: "🔒 مراجعة المحفظة مش من صلاحياتك" }, 403) };
  return { viewer };
}
function failed(e: unknown): NextResponse {
  if (e instanceof ReviewError) return json({ error: e.message }, e.status);
  console.error("[wallet-review] failed:", e instanceof Error ? e.message : e);
  return json({ error: "ERPNext أو قاعدة البيانات مش بيردوا — جرب تاني" }, 502);
}

// GET ?wallet=1111 → آخر نتيجة والشيتات المختارة - the last result and the chosen sheets
export async function GET(request: NextRequest) {
  const g = gate(request);
  if (g.error) return g.error;
  await syncWrites();
  try {
    return json(await reviewState(reviewWallet(request.nextUrl.searchParams.get("wallet")).number));
  } catch (e) {
    return failed(e);
  }
}

// POST form: action=sheets (file) → الشيتات | action=run (file, wallet, sheets, from, to) → المراجعة
// POST json: { action: "ignore" | "restore", wallet, key }
export async function POST(request: NextRequest) {
  const refused = viewAsRefused(request);
  if (refused) return refused;
  const g = gate(request);
  if (g.error) return g.error;
  const by = g.viewer.name;
  const base = { actor: by, actorKind: "user" as const, source: "dashboard" as const, method: "POST", path: "/api/wallets/review", ip: clientIp(request), action: "wallet_review", status: "ok" as const, http: 200 };
  try {
    if (!(request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (body?.action !== "ignore" && body?.action !== "restore") return json({ error: "الطلب غلط" }, 400);
      const wallet = reviewWallet(body.wallet);
      const { state, line } = await setIgnored(wallet.number, body.key, body.action === "ignore", by);
      await logOperation({ ...base, summary: `${body.action === "ignore" ? "تجاهل" : "رجّع"} سطر في مراجعة ${wallet.label}: ${line}` });
      return json(state);
    }
    const form = await request.formData().catch(() => null);
    if (!form) return json({ error: "الملف ماوصلش كامل — ارفعه تاني" }, 400);
    if (form.get("action") === "sheets") return json({ sheets: (await readWorkbook(form.get("file"))).sheets.map(sheetInfo) });
    let sheets: unknown;
    try {
      sheets = JSON.parse(String(form.get("sheets") ?? "[]"));
    } catch {
      return json({ error: "الطلب غلط" }, 400);
    }
    const result = await withErpTimeout(25_000, () => runReview({ wallet: form.get("wallet"), file: form.get("file"), sheets, from: form.get("from"), to: form.get("to"), by }));
    await saveReview(result);
    await logOperation({ ...base, amount: result.diff, summary: `مراجعة ${result.label} مع الإكسل (${result.from} ← ${result.to}): فرق ${result.diff.toLocaleString("en-US")} — ${result.excelOnly.length} في الإكسل بس، ${result.systemOnly.length} في السيستم بس` });
    return json(await reviewState(result.wallet));
  } catch (e) {
    return failed(e);
  }
}
