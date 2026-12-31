import { NextRequest } from "next/server";
import { json } from "@/lib/control-gate";
import { claimDue, sendRows } from "@/lib/factory-wa";
import { receiptPicture } from "@/lib/report-pdf";
import { agentAuthError } from "@/lib/wa-http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 📲 صور فواتير المصنع اللي مستنية ← طابور الواتساب (من السيرفر نفسه بـ x-it-secret). لوحده عشان كروم يتشحن مع المسار ده بس
// The factory invoices waiting for a picture → the WhatsApp outbox (called by the server itself with x-it-secret). On its own so Chrome ships with it only
export async function POST(request: NextRequest) {
  const denied = agentAuthError(request);
  if (denied) return denied;
  const until = Date.now() + 30_000;
  const done: string[] = [];
  let failed = 0;
  try {
    while (Date.now() < until) {
      const next = await claimDue();
      if (!next) break;
      await sendRows(next.rows, (id) => receiptPicture(request.nextUrl.origin, id)).then(
        () => done.push(next.invoice),
        () => failed++
      );
    }
    return json({ ok: !failed, done, failed });
  } catch (e) {
    console.error("[factory-wa] run failed:", e instanceof Error ? e.message : e);
    return json({ error: "حصل خطأ" }, 502);
  }
}
