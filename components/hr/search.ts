import { toEnglishDigits } from "@/lib/format";
// بحث عربي متسامح: أ/إ = ا، ة = ه، ى = ي - forgiving Arabic search
export const normalizeSearch = (s: string) => toEnglishDigits(s).replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim().toLowerCase();
