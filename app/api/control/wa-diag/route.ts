import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { controlAdmin, json } from "@/lib/control-gate";
import { latestDiag } from "@/lib/wa-diag";
import { waErrorResponse } from "@/lib/wa-http";

export const dynamic = "force-dynamic";

// 🔒 الأدمن بس: آخر تشخيص لبرنامج الواتساب، كلام عادي - admins only: the latest diagnosis of the WhatsApp program, as plain text
export async function GET(request: NextRequest) {
  const { viewer, error } = controlAdmin(request);
  if (!viewer) return error;
  try {
    const d = await latestDiag();
    if (!d) return json({ error: "مفيش تشخيص مرفوع في آخر 24 ساعة" }, 404);
    return new NextResponse(`#${d.id} ${d.at}\n${d.body}`, { headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" } });
  } catch (e) {
    return waErrorResponse(e, "diag read");
  }
}
