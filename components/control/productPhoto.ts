// 🖼️ صورة منتج من الجهاز: بتتصغر (من غير قص) لحد 38 كيلوبايت، والخلفية الشفافة بتفضل - a product photo from the device: shrunk (uncropped) to 38 KB, transparency kept
export async function productPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth) throw new Error("empty");
    for (const size of [420, 340, 260, 200]) {
      const k = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const q of [0.9, 0.78, 0.62]) {
        const out = canvas.toDataURL("image/webp", q);
        if (out.startsWith("data:image/webp") && out.length <= 51_000) return out;
      }
      const png = canvas.toDataURL("image/png"); // متصفح من غير webp - a browser without webp
      if (png.length <= 51_000) return png;
    }
    throw new Error("big");
  } catch {
    throw new Error("الصورة مش بتتفتح أو كبيرة — جرب صورة تانية");
  } finally {
    URL.revokeObjectURL(url);
  }
}
