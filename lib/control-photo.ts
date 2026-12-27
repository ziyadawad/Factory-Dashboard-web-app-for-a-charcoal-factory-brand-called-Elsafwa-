// 🖼️ صورة مستخدم من Neon (صغيرة)، والمتصفح بيحتفظ بيها (اللينك فيه رقم النسخة) - a user's small photo from Neon; the browser keeps it (the URL has its version)
import { NO_STORE } from "./api-auth";
import { readControl } from "./control-store";

export async function photoResponse(id: string): Promise<Response> {
  const image = /^(rep:)?[a-z0-9_.-]{1,32}$/.test(id) ? await readControl<{ type: string; data: string }>(`photo:${id}`).catch(() => null) : null;
  if (!image) return Response.json({ error: "not found" }, { status: 404, headers: NO_STORE });
  return new Response(new Uint8Array(Buffer.from(image.data, "base64")), {
    headers: { "Content-Type": image.type, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=31536000, immutable", "Vercel-CDN-Cache-Control": "no-store", "CDN-Cache-Control": "no-store" },
  });
}
