import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { restoreHalf } from "@/lib/date-move";
import { erpGetRaw, withErpTimeout } from "@/lib/erp";
import { arabicErpError, listHalfDone } from "@/lib/erp-amend-safe";
import { currentActor, runAsActor } from "@/lib/actor-context";
import { logOperation } from "@/lib/ops-log";
import { shareScopeOf } from "@/lib/share";
import { viewAsNow } from "@/lib/view-as-server";
import { viewerOf } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
// 🔒 الأدمن بس - the admins only
function admin(request: NextRequest) {
  const viewer = viewerOf(request);
  return !shareScopeOf(request) && viewer?.admin ? viewer : null;
}

// ⚠️ عمليات وقفت في النص (إلغاء من غير البديل). GET = القايمة، POST { key } = الأدمن بيرجّع واحدة بضغطة. مفيش حاجة بترجع لوحدها أبدا
// Operations left half-way (a cancel without its replacement). GET = the list, POST { key } = an admin restores one with a press.
// Nothing is ever restored on its own
export async function GET(request: NextRequest) {
  if (!admin(request)) return json({ error: "🔒 الأدمن بس" }, 403);
  try {
    return json({ items: await withErpTimeout(10_000, () => listHalfDone((doctype, name) => erpGetRaw(doctype, name))) });
  } catch (e) {
    console.error("[half-done] list failed:", e instanceof Error ? e.message : e);
    return json({ error: "مش قادر يقرا دلوقتي — جرب تاني" }, 503);
  }
}

export async function POST(request: NextRequest) {
  const viewer = admin(request);
  if (!viewer) return json({ error: "🔒 الأدمن بس" }, 403);
  if (viewAsNow()) return json({ error: "👁️ معاينة — مفيش حاجة بتتغير" }, 403);
  const key = String(((await request.json().catch(() => null)) as { key?: unknown } | null)?.key ?? "");
  if (!/^[\w:.\- \u0600-\u06FF]{3,200}$/.test(key)) return json({ error: "طلب غلط" }, 400);
  const base = { actor: viewer.name, actorKind: "user" as const, source: "dashboard" as const, method: "POST", path: "/api/control/half-done", action: "change_restore" };
  try {
    const out = await runAsActor(currentActor() ?? { user: viewer.name, kind: "user" }, () => withErpTimeout(15_000, () => restoreHalf(key)));
    if (!out) return json({ error: "العملية دي اتقفلت خلاص، أو حد بيرجّعها دلوقتي — حدّث" }, 409);
    const what = out.made.map((m) => `${m.old} ← ${m.name}`).join("، ") || "كل المستندات كانت سليمة";
    await logOperation({ ...base, status: out.errors.length ? "failed" : "ok", http: out.errors.length ? 502 : 200, summary: `↩️ ترجيع عملية وقفت في النص (${key}): ${what}${out.errors.length ? ` · ⚠️ ${out.errors.join(" · ")}` : ""}`, docs: out.made.map((m) => ({ doctype: m.doctype, name: m.name })) });
    return out.errors.length ? json({ error: out.errors.join(" · "), made: out.made }, 502) : json({ ok: true, made: out.made });
  } catch (e) {
    const error = arabicErpError(e);
    await logOperation({ ...base, status: "failed", http: 502, summary: `↩️ ترجيع عملية وقفت في النص (${key}): ${error}` });
    return json({ error }, 502);
  }
}
