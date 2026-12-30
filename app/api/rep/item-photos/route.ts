import { NextRequest } from "next/server";
import { itemPhotos } from "@/lib/item-photo-store";
import { repAuth } from "@/lib/rep-auth";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

// 🖼️ نفس صور الأصناف في أبلكيشن البيع - the same item photos in the sales app
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  return rep ? itemPhotos(request.nextUrl.searchParams) : error;
}
