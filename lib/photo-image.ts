// 🖼️ صورة جاية من المتصفح (data URL): صغيرة ونوعها من محتوى الملف نفسه - a photo from the browser (a data URL): small, its type read from the file's own bytes
const MAX_PHOTO = 40_000;
export function imageOf(raw: unknown): { type: string; data: string } | null {
  const m = typeof raw === "string" ? /^data:image\/(?:jpeg|webp|png);base64,([A-Za-z0-9+/=]+)$/.exec(raw) : null;
  if (!m) return null;
  const bytes = Buffer.from(m[1], "base64");
  if (bytes.length < 100 || bytes.length > MAX_PHOTO) return null;
  const type = bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP" ? "image/webp" : bytes[0] === 0x89 && bytes.toString("latin1", 1, 4) === "PNG" ? "image/png" : null;
  return type ? { type, data: bytes.toString("base64") } : null;
}
