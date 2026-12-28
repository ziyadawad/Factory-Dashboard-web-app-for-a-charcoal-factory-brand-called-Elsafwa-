// 📷 صور الموبايل بتتصغر قبل الرفع (JPEG)، والباقي بيترفع زي ما هو - phone photos are shrunk before upload (JPEG); the rest goes as is
import { MAX_FILE } from "@/lib/employees-types";

export async function shrink(file: File, side = 2200): Promise<File> {
  if (!file.type.startsWith("image/") && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * k);
    canvas.height = Math.round(img.naturalHeight * k);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
    return blob ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : file;
  } catch {
    if (/heic|heif/i.test(`${file.type} ${file.name}`)) throw new Error("صورة HEIC مش بتتفتح هنا — ارفعها من الموبايل نفسه أو حوّلها JPG");
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}
export async function upload(url: string, data: FormData): Promise<{ id: string; summary: string }> {
  const file = data.get("file");
  if (file instanceof File && file.size > MAX_FILE) throw new Error("الملف أكبر من 4 ميجا — صغّره أو صوّره بالموبايل");
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", body: data });
  } catch {
    throw new Error("مفيش نت — الملف ما اترفعش");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body;
}
