// أسامي قديمة لمناديب: "مصطفى الصافوري" = اسلام عوض (خط 3). الاسم القديم عمره ما بيظهر، بأي كتابة
// (مصطفى / مصطفي، الصافوري / الصافورى، "مصطفى محمود الصافورى"...). من غير imports عشان السكريبتات تستخدمه
// Old rep names: "مصطفى الصافوري" = اسلام عوض (route 3). The old name is never shown, in any spelling. No imports, so
// the scripts can use it too

export const REP_ALIASES: { tokens: string[]; repId: string; name: string }[] = [
  // الاسم الأول والعيلة لازم الاتنين (فيه "فاطمه طلال الصافورى" محاسبة، و"عطارة هشام الصافوري" عميل)
  // Both the first name and the family name are required ("فاطمه طلال الصافورى" is an accountant, and a customer is "عطارة هشام الصافوري")
  { tokens: ["مصطفي", "صافوري"], repId: "islam", name: "اسلام عوض" },
];

// كلمة بعد التوحيد: ي/ى، ه/ة، أ/ا، من غير تشكيل ومن غير "ال" في الأول - a word normalized (ى/ي، ة/ه، أ/ا, no diacritics, no leading "ال")
const word = (w: string) =>
  w
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/^ال(?=..)/, "");
const words = (text: string) => text.split(/[^ء-ي]+/).filter(Boolean).map(word);

// اسم مندوب قديم ← id المندوب (أو null) - an old rep name → the rep id (or null)
export function aliasRepId(name: string | null | undefined): string | null {
  if (!name) return null;
  const have = new Set(words(name));
  return REP_ALIASES.find((a) => a.tokens.every((t) => have.has(t)))?.repId ?? null;
}

// أي نص فيه الاسم القديم ← بالاسم الجديد ("خزنة مصطفى الصافورى" → "خزنة اسلام عوض")
// Any text holding the old name → the new name ("خزنة مصطفى الصافورى" → "خزنة اسلام عوض")
const OLD_NAME = /مصطف[ىي]\s+(?:[ء-ي]+\s+)?(?:ال)?صافور[ىي]/g;
export function aliasText<T extends string | null | undefined>(text: T): T {
  if (!text) return text;
  return text.replace(OLD_NAME, REP_ALIASES[0].name) as T;
}
