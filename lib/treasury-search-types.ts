// بحث الخزنة (لوحة رصيد الخزنة والمحافظ): الشكل المشترك بين السيرفر والمتصفح - من غير imports سيرفر
// Treasury search (the treasury / wallet panels): the shape shared by the server and the browser - no server imports

export type SearchKind = "party" | "type" | "account" | "text";
export type SearchScope = "this" | "all";

// اقتراح في قايمة البحث - one autocomplete suggestion
export interface SearchSuggestion {
  kind: SearchKind;
  value: string; // اللي بيتبعت للتحليل - what the analysis is asked for
  label: string; // اللي بيظهر - what is shown
  note: string; // "مورد" / "عميل" / "موظف" / "نوع مصروف" ... - a small hint
  count: number; // عدد السطور في آخر 13 شهر - lines in the last 13 months
  total: number; // إجمالي المبالغ (منصرف + وارد) - the total amount (out + in)
}

export interface SearchSuggestions {
  q: string;
  groups: { kind: SearchKind; title: string; items: SearchSuggestion[] }[];
}

// سطر واحد في التحليل: سطر مطالبة مصروفات لوحده، أو حساب في قيد، أو دفعة - one line in the analysis: a single expense
// claim line, an account of a journal entry, or a payment
export interface SearchEntry {
  id: string;
  date: string; // YYYY-MM-DD
  voucherType: string;
  voucherNo: string;
  desc: string; // البيان / وصف السطر - the line's description
  detail: string; // معلومة زيادة (أصناف فاتورة الشراء، البيان الكامل) - extra information (purchase invoice items, full remarks)
  type: string; // نوع المصروف (Expense Claim Type) - the expense type
  vehicle: string; // العربية / المعدة - the vehicle / equipment
  party: string;
  account: string; // الحساب المقابل - the counter account
  amount: number; // موجب = منصرف، سالب = وارد - positive = paid out, negative = received
  owner: string; // سجّلها - recorded by
}

export interface SearchAnalysis {
  kind: SearchKind;
  value: string;
  label: string;
  from: string;
  to: string;
  today: string;
  scope: SearchScope;
  account: string; // اسم الحساب اللي اللوحة مفتوحة عليه - the panel's account name
  erpUrl: string;
  months: string[]; // كل شهور المدى بالترتيب ("2026-07") - every month in the range, in order
  entries: SearchEntry[]; // الأحدث الأول - newest first
  truncated: boolean; // اتقص عند الحد الأقصى - cut at the maximum
}

// ===== توحيد النص العربي - Arabic normalization =====
// أ/إ/آ→ا، ة→ه، ى→ي، من غير تشكيل ولا تطويل، والمسافات الزيادة بتتشال - hamza forms → ا, ة → ه, ى → ي, no diacritics,
// no tatweel, extra spaces collapsed
export function normalizeAr(text: string | null | undefined): string {
  return String(text ?? "")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// كلمات البحث: كل كلمة لازم تكون موجودة، و"ال" في أولها مش شرط ("المحروقات" = "محروقات")
// Query words: every word must be present; a leading "ال" is optional ("المحروقات" = "محروقات")
export function queryTokens(q: string): string[] {
  return normalizeAr(q)
    .split(" ")
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.startsWith("ال") ? w.slice(2) : w));
}

export const matchesTokens = (haystack: string, tokens: string[]) => tokens.length > 0 && tokens.every((t) => haystack.includes(t));
