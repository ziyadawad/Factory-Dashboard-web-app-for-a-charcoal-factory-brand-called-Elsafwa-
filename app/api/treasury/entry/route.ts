import { NextRequest, NextResponse } from "next/server";
import { can } from "@/lib/access";
import { runAsActor } from "@/lib/actor-context";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { withErpTimeout } from "@/lib/erp";
import { arabicErpError } from "@/lib/erp-amend-safe";
import { syncWrites } from "@/lib/last-write";
import { clientIp } from "@/lib/login-limit";
import { logOperation } from "@/lib/ops-log";
import { shareScopeOf } from "@/lib/share";
import { EntryError, entryOptions, findParties, previewEntries, saveEntries } from "@/lib/treasury-entry";
import { shortName } from "@/lib/treasury-entry-types";
import { viewAsRefused, viewerOf } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
// 🔒 صلاحية «تدخيل خزنة»: الأدمن، واللي الأدمن اداهاله - the treasury-entry permission: the admins and whoever they gave it to
function gate(request: NextRequest) {
  if (shareScopeOf(request)) return { error: json({ error: "من الدخول الرئيسي بس" }, 403) };
  const denied = dashboardAuthError(request);
  if (denied) return { error: denied };
  const viewer = viewerOf(request);
  if (!viewer || viewer.legacy || !can(viewer, "treasury_entry")) return { error: json({ error: "🔒 تدخيل الخزنة مش من صلاحياتك" }, 403) };
  return { viewer };
}
function failed(e: unknown): NextResponse {
  if (e instanceof EntryError) return json({ error: e.message }, e.status);
  console.error("[treasury-entry] failed:", e instanceof Error ? e.message : e);
  return json({ error: arabicErpError(e) }, 502);
}

// GET = الحسابات (الأكتر استخدام الأول)، ?party=Customer&q= = بحث عن طرف - the accounts (most used first), or a party search
export async function GET(request: NextRequest) {
  const g = gate(request);
  if (g.error) return g.error;
  await syncWrites();
  const p = request.nextUrl.searchParams;
  try {
    if (p.has("party")) return json({ parties: await withErpTimeout(12_000, () => findParties(p.get("party"), (p.get("q") ?? "").slice(0, 60))) });
    return json(await withErpTimeout(20_000, entryOptions));
  } catch (e) {
    return failed(e);
  }
}

// { date, lines: [{ key, kind: in|out, account, party, amount, note, costCenter }], preview?: true }
export async function POST(request: NextRequest) {
  const refused = viewAsRefused(request);
  if (refused) return refused;
  const g = gate(request);
  if (g.error) return g.error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json({ error: "الطلب غلط" }, 400);
  const by = g.viewer.name;
  const base = { actor: by, actorKind: "user" as const, source: "dashboard" as const, method: "POST", path: "/api/treasury/entry", ip: clientIp(request) };
  try {
    if (body.preview === true) return json(await withErpTimeout(20_000, () => previewEntries(body)));
    const out = await runAsActor({ user: by, kind: "user" }, () =>
      withErpTimeout(20_000, () =>
        saveEntries(body, async (l, name, date) => {
          const other = shortName(l.debit.startsWith("1110") ? l.credit : l.debit);
          const inward = l.debit.startsWith("1110");
          await logOperation({
            ...base, action: "treasury_entry", status: "ok", http: 200, amount: l.amount,
            summary: `${inward ? "🟢 وارد" : "🔴 صارف"} الخزنة: ${other}${l.party ? ` — ${l.party}` : ""} — ${l.amount.toLocaleString("en-US")} ج.م — ${date}${l.note ? ` — ${l.note}` : ""}`,
            docs: [{ doctype: "Journal Entry", name }],
          });
        })
      )
    );
    if (out.failed.length) await logOperation({ ...base, action: "treasury_entry", status: "failed", http: 502, summary: `تدخيل خزنة: ${out.saved.length} اتسجل، و${out.failed.length} لأ — ${out.failed[0].error}` });
    return out.saved.length || !out.failed.length ? json(out) : json({ ...out, error: out.failed[0].error }, 502);
  } catch (e) {
    return failed(e);
  }
}
