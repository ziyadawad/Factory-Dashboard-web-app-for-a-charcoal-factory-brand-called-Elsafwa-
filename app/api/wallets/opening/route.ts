import { NextRequest, NextResponse } from "next/server";
import { runAsActor } from "@/lib/actor-context";
import { dashboardAuthError } from "@/lib/api-auth";
import { controlAdmin, json } from "@/lib/control-gate";
import { withErpTimeout } from "@/lib/erp";
import { arabicErpError } from "@/lib/erp-amend-safe";
import { syncWrites } from "@/lib/last-write";
import { clientIp } from "@/lib/login-limit";
import { logOperation } from "@/lib/ops-log";
import { RepError } from "@/lib/rep-sales";
import { EntryError } from "@/lib/treasury-entry";
import { viewAsRefused } from "@/lib/viewer";
import { openingOptions, previewOpening, saveOpening, saveWalletPhone, shortName } from "@/lib/wallet-opening";
import type { OpeningTarget } from "@/lib/wallet-opening-types";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

// 🔒 الأدمن بس، على كل الطلبات - the admins only, on every request
const gate = (request: NextRequest): { viewer: { name: string } } | { error: NextResponse } => {
  const denied = dashboardAuthError(request);
  if (denied) return { error: denied };
  const g = controlAdmin(request);
  return g.error ? { error: g.error } : { viewer: g.viewer };
};
function failed(e: unknown): NextResponse {
  if (e instanceof EntryError || e instanceof RepError) return json({ error: e.message }, e.status);
  console.error("[wallet-opening] failed:", e instanceof Error ? e.message : e);
  return json({ error: arabicErpError(e) }, 502);
}

// GET ?kind=wallet|box&id= : الرصيد و«من حساب» - the balance and the accounts to pick from
export async function GET(request: NextRequest) {
  const g = gate(request);
  if ("error" in g) return g.error;
  await syncWrites();
  const p = request.nextUrl.searchParams;
  try {
    return json(await withErpTimeout(20_000, () => openingOptions({ kind: p.get("kind") as OpeningTarget["kind"], id: p.get("id") ?? "" })));
  } catch (e) {
    return failed(e);
  }
}

// { target: { kind, id }, amount, date, from, party?, note?, key, preview?: true } | { action: "phone", wallet, phone }
export async function POST(request: NextRequest) {
  const refused = viewAsRefused(request);
  if (refused) return refused;
  const g = gate(request);
  if ("error" in g) return g.error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json({ error: "الطلب غلط" }, 400);
  const by = g.viewer.name;
  const base = { actor: by, actorKind: "user" as const, source: "dashboard" as const, method: "POST", path: "/api/wallets/opening", ip: clientIp(request) };
  try {
    if (body.action === "phone") {
      const out = await saveWalletPhone(body, by);
      await logOperation({ ...base, action: "wallet_phone", status: "ok", http: 200, summary: `📱 رقم ${out.label}: ${out.phone || "اتمسح"}` });
      return json(out);
    }
    if (body.preview === true) return json(await withErpTimeout(20_000, () => previewOpening(body)));
    try {
      const { again, label, preview, ...out } = await runAsActor({ user: by, kind: "user" }, () => withErpTimeout(25_000, () => saveOpening(body)));
      if (!again)
        await logOperation({
          ...base, action: "wallet_opening", status: "ok", http: 200, amount: preview.amount, docs: [{ doctype: "Journal Entry", name: out.name }],
          summary: `➕ رصيد افتتاحي ${label}: ${preview.amount.toLocaleString("en-US")} ج.م من ${shortName(preview.credit)}${preview.party ? ` — ${preview.party}` : ""} — ${preview.date}`,
        });
      return json(out);
    } catch (e) {
      await logOperation({ ...base, action: "wallet_opening", status: "failed", http: 502, summary: `➕ رصيد افتتاحي ما اتسجلش: ${e instanceof Error ? e.message.slice(0, 200) : "فشل"}` });
      throw e;
    }
  } catch (e) {
    return failed(e);
  }
}
