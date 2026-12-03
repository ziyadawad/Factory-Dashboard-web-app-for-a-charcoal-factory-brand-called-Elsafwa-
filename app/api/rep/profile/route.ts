import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repErrorResponse, repJson } from "@/lib/rep-http";
import { repProfile } from "@/lib/rep-profile";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// 👤 بروفايلي: ?month=YYYY-MM (المندوب اللي داخل بس) - my profile (the logged-in rep only)
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  if (!rep) return error;
  try {
    return repJson(await repProfile(rep, request.nextUrl.searchParams.get("month")));
  } catch (e) {
    return repErrorResponse(e, "profile");
  }
}
