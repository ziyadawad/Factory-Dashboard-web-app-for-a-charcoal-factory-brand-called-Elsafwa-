import { NextRequest, NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { getTransfer } from "@/lib/rep-transfers";
import { blobConfigured, blobToken } from "@/lib/wa-store";

export const dynamic = "force-dynamic";

// صورة التحويل (private في Vercel Blob) للداشبورد بعد الدخول بس - the transfer photo (private Blob), dashboard login only
export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const id = Number(request.nextUrl.searchParams.get("id"));
  const t = Number.isInteger(id) ? await getTransfer(id).catch(() => null) : null;
  const path = t?.submission?.photo;
  if (!path || !blobConfigured()) return NextResponse.json({ error: "مفيش صورة" }, { status: 404, headers: NO_STORE });
  const result = await get(path, { access: "private", token: blobToken() });
  if (!result || result.statusCode !== 200) return NextResponse.json({ error: "مفيش صورة" }, { status: 404, headers: NO_STORE });
  return new NextResponse(result.stream, { headers: { "Content-Type": result.blob.contentType || "image/jpeg", "Cache-Control": "private, max-age=3600" } });
}
