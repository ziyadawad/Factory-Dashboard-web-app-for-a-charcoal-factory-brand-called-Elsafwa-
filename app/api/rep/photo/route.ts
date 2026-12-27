import { NextRequest } from "next/server";
import { photoResponse } from "@/lib/control-photo";
import { repAuth } from "@/lib/rep-auth";

export const dynamic = "force-dynamic";

// 🖼️ صورة المندوب نفسه بس - the rep's own photo only
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  return rep ? photoResponse(`rep:${rep.id}`) : error;
}
