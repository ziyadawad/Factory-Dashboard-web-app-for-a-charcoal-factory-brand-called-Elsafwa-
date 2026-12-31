import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { agentAuthError } from "@/lib/wa-http";

export const dynamic = "force-dynamic";

// 🔑 السر صح؟ لتسطيب wa-sender بس: مبيقراش ومبيكتبش أي حاجة - is the secret right? For wa-sender's setup only: reads and writes nothing
export function GET(request: NextRequest) {
  return agentAuthError(request) ?? NextResponse.json({ ok: true }, { headers: NO_STORE });
}
