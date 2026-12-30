import { NextRequest } from "next/server";
import { dashboardAuthError } from "@/lib/api-auth";
import { itemPhotos } from "@/lib/item-photo-store";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

// 🖼️ GET = نسخ الصور، ?code=&v= = الصورة نفسها: أي مستخدم داخل - the versions, or one photo: any signed-in user
export async function GET(request: NextRequest) {
  return dashboardAuthError(request) ?? itemPhotos(request.nextUrl.searchParams);
}
