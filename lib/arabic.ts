// بيشتغل في المتصفح والسيرفر - works in the browser and on the server
// ===== التوحيد المشترك (كل بحث في الداشبورد المفروض يبدأ منه) - the shared folding every search should start from =====
// أ إ آ ٱ = ا، ة = ه، ى = ي، من غير تشكيل ولا تطويل ولا علامات اتجاه مخفية، أرقام إنجليزي، والمسافات الزيادة = مسافة واحدة
// Alef forms → ا, ة → ه, ى → ي, no diacritics / tatweel / invisible direction marks, Latin digits, extra spaces = one
export function foldArabic(text: string | null | undefined): string {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/[\u0610-\u061a\u064b-\u065f\u0670\u0640\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// ===== توحيد الأسامي العربي (عشان "مدينة نصر" و"مدينه نصر" يبقوا منطقة واحدة) - Arabic name normalization =====
// التشكيل والتطويل بيتشالوا، أ إ آ = ا، ة = ه، ى = ي، الأرقام العربي = إنجليزي، والعلامات والمسافات بتتشال
// "منطقة X" / "حي X" / "قرية X" = "X" (بس "مدينة X" بتفضل زي "مدينة نصر")
// Diacritics and tatweel removed, alef forms / taa marbuta / alef maqsura unified, Arabic-Indic digits to Latin,
// punctuation and spaces dropped; a leading "منطقة" / "حي" / "قرية" is dropped ("مدينة" is kept, e.g. "مدينة نصر")
export function normalizeArabic(text: string): string {
  return foldArabic(text)
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[^0-9a-zء-ي]+/g, " ")
    .trim()
    .replace(/^(منطقه|حي|قريه)\s+(?=\S)/, "")
    .replace(/\s+/g, "");
}
