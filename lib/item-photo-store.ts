// 🖼️ صور الأصناف في Neon (صف صغير لكل صورة + رقم نسختها في ملخص الإدارة) - item photos in Neon (a small row each + its version in the control snapshot)
import { NO_STORE } from "./api-auth";
import { controlSnapshot, patchControl, readControl, saveControl } from "./control-store";

const key = (code: string) => `photo:item:${code}`;
export async function itemPhotos(params: URLSearchParams): Promise<Response> {
  const code = params.get("code");
  if (code === null) return Response.json({ photos: (await controlSnapshot()).itemPhotos ?? {} }, { headers: NO_STORE });
  const image = code.length <= 140 ? await readControl<{ type: string; data: string }>(key(code)).catch(() => null) : null;
  if (!image) return Response.json({ error: "not found" }, { status: 404, headers: NO_STORE });
  return new Response(new Uint8Array(Buffer.from(image.data, "base64")), {
    headers: { "Content-Type": image.type, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=31536000, immutable", "Vercel-CDN-Cache-Control": "no-store", "CDN-Cache-Control": "no-store" },
  });
}
export async function saveItemPhoto(code: string, image: { type: string; data: string } | null, by: string): Promise<void> {
  await saveControl(key(code), image, by);
  await patchControl("item_photos", { [code]: image ? Date.now().toString(36) : null }, by);
}
