import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// 🔄 النسخة الشغالة دلوقتي (commit) — تطبيق المناديب بيقارنها بنسخته ويحدّث نفسه لو اتغيرت. من غير دخول (مفيش بيانات)
// The live version (commit) — the rep app compares it with its own and reloads when it changed. No login (no data)
export function GET() {
  return NextResponse.json({ version: process.env.VERCEL_GIT_COMMIT_SHA || "dev" }, { headers: { "Cache-Control": "no-store" } });
}
