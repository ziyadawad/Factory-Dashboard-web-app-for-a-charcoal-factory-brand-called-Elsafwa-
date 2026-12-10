// Egyptian governorates list - shared constant
export const EGYPT_GOVERNORATES = [
  "القاهرة",
  "الجيزة",
  "الإسكندرية",
  "القليوبية",
  "الشرقية",
  "الدقهلية",
  "الغربية",
  "المنوفية",
  "البحيرة",
  "كفر الشيخ",
  "دمياط",
  "بورسعيد",
  "الإسماعيلية",
  "السويس",
  "شمال سيناء",
  "جنوب سيناء",
  "الفيوم",
  "بني سويف",
  "المنيا",
  "أسيوط",
  "سوهاج",
  "قنا",
  "الأقصر",
  "أسوان",
  "البحر الأحمر",
  "الوادي الجديد",
  "مطروح",
] as const;

export type Governorate = typeof EGYPT_GOVERNORATES[number];

// Normalize Arabic text for matching (ignores diacritics, alef/hamza variants, ta marbuta/ha, ya/alef maqsura)
export function normalizeArabicForMatch(text: string): string {
  return text
    .replace(/[ً-ْـ]/g, "") // Remove diacritics
    .replace(/[أإآ]/g, "ا") // Normalize alef variants
    .replace(/ة/g, "ه") // Normalize ta marbuta
    .replace(/ى/g, "ي") // Normalize alef maqsura
    .trim()
    .toLowerCase();
}

// Find the closest matching governorate (for DB values that don't exactly match)
export function findClosestGovernorate(value: string): Governorate | null {
  if (!value) return null;
  const normalized = normalizeArabicForMatch(value);
  const exact = EGYPT_GOVERNORATES.find((g) => normalizeArabicForMatch(g) === normalized);
  if (exact) return exact;
  // Fallback: contains match
  return EGYPT_GOVERNORATES.find((g) => normalizeArabicForMatch(g).includes(normalized) || normalized.includes(normalizeArabicForMatch(g))) ?? null;
}

// المحافظة من قيمة في ERPNext (State/Province أو Territory): تطابق كامل بس بعد التطبيع (من غير «محافظة»)، من غير تخمين
// A governorate from an ERPNext value (State/Province or Territory): an exact match after normalizing (no «محافظة»), no guessing
export function exactGovernorate(value: string | null | undefined): Governorate | null {
  const key = normalizeArabicForMatch((value ?? "").replace(/^\s*محافظ[ةه]\s+/, ""));
  return key ? EGYPT_GOVERNORATES.find((g) => normalizeArabicForMatch(g) === key) ?? null : null;
}

// «ش ابو عوف — ابو كير» + المحافظة ← «ش ابو عوف — ابو كير — القليوبية» (مش بتتكرر لو موجودة)
// Appends the governorate to an address line (not when one of its parts already is it)
export function withGovernorate(line: string, governorate: string | null): string {
  if (!governorate || !line) return line;
  const key = normalizeArabicForMatch(governorate);
  return line.split(" — ").some((part) => normalizeArabicForMatch(part) === key) ? line : `${line} — ${governorate}`;
}
