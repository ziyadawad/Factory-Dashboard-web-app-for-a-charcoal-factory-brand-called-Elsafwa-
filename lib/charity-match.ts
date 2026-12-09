// الصندوق من كلام المستند (البيان / الملاحظات / العنوان) - which charity box a voucher text names
// من غير ERPNext خالص (بيستعمله الداشبورد والسكربتات) - no ERPNext here (used by the dashboard and the scripts)
//
// التوحيد: من غير HTML ولا تشكيل ولا تطويل، أ/إ/آ = ا، ة = ه، ى = ي، الأرقام العربي والفارسي = إنجليزي،
// الحروف والأرقام بيتفصلوا ("خارجيه1" = "خارجيه 1")، ومن غير "ال" / "وال" / "بال" / "لل" في أول الكلمة،
// وكلمة "رقم" بتتشال ("خارجيه رقم 1" = "خارجيه 1"). الكلمة لازم تيجي كاملة: "خ1" مش بتمسك في "بتاريخ 1"،
// و"خارجيه 1" مش بتمسك في "خارجيه 12".
// Normalizing: no HTML / diacritics / tatweel, unified alef / teh marbuta / alef maqsura, English digits, letters and
// digits split apart, no leading article, "رقم" dropped. Keywords match whole words only.
import { dashboardConfig } from "@/config/dashboard.config";

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
// كلمات بتتشال قبل المقارنة - filler words dropped before matching
const FILLER = new Set(["رقم", "no"]);

// توحيد الحروف (من غير تقطيع) - letter normalization only (no tokenizing)
export function normalizeArabic(text: unknown): string {
  return String(text ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/[ىی]/g, "ي")
    .replace(/ک/g, "ك")
    .replace(/[ً-ٰٟـ]/g, "")
    .toLowerCase();
}

// "ال" في أول الكلمة (والمسبوقة بـ و / ب / ف / ك، و "لل") - a leading article
const bareWord = (word: string) => word.replace(/^(?:وال|بال|فال|كال|لل|ال)(?=\S{2,})/, "");

// الكلام ككلمات موحدة - the text as normalized words
export function charityTokens(...texts: unknown[]): string[] {
  return normalizeArabic(texts.map((t) => String(t ?? "")).join(" "))
    .replace(/(\d)(?=\D)|(\D)(?=\d)/g, "$1$2 ")
    // أي حاجة غير حرف عربي / إنجليزي أو رقم بتفصل - anything but an Arabic / Latin letter or a digit separates words
    .split(/[^0-9a-zء-غف-ي]+/)
    .filter(Boolean)
    .map(bareWord)
    .filter((w) => !FILLER.has(w));
}

// الكلمات دي موجودة ورا بعض في الكلام؟ - do these words appear in a row?
function hasRun(tokens: string[], run: string[]): boolean {
  if (run.length === 0) return false;
  outer: for (let i = 0; i + run.length <= tokens.length; i++) {
    for (let j = 0; j < run.length; j++) if (tokens[i + j] !== run[j]) continue outer;
    return true;
  }
  return false;
}

type Box = { fund: string; keywords: string[][]; charityKeywords: string[][] };
const toRuns = (list: string[] | undefined) => (list ?? []).map((k) => charityTokens(k)).filter((r) => r.length > 0);

let compiled: { boxes: Box[]; unclear: string[][]; context: string[][] } | null = null;
function rules() {
  if (compiled) return compiled;
  const { boxes, unclearWords, unclearContext } = dashboardConfig.erp.charity;
  compiled = {
    boxes: boxes.map((b) => ({ fund: b.fund, keywords: toRuns(b.keywords), charityKeywords: toRuns(b.charityKeywords) })),
    unclear: toRuns(unclearWords),
    context: toRuns(unclearContext),
  };
  return compiled;
}

export type BoxMatch = {
  funds: string[]; // الصناديق اللي اتلقت - the boxes found
  fund: string | null; // صندوق واحد بس - exactly one box
  // none = مفيش صندوق، one = صندوق واحد، many = أكتر من صندوق، unclear = "خارجية" من غير رقم
  status: "none" | "one" | "many" | "unclear";
};

// isCharity = المستند صدقة أصلا (سطر على حساب الصدقات / نوع مصروف صدقات): الكلمات القصيرة (charityKeywords) بتتحسب كمان
// isCharity = the line is already known to be charity (charity account / charity expense type): charityKeywords count too
export function matchBox(texts: unknown[], isCharity: boolean): BoxMatch {
  const tokens = charityTokens(...texts);
  const { boxes, unclear, context } = rules();
  const funds = boxes
    .filter((b) => b.keywords.some((k) => hasRun(tokens, k)) || (isCharity && b.charityKeywords.some((k) => hasRun(tokens, k))))
    .map((b) => b.fund);
  if (funds.length === 1) return { funds, fund: funds[0], status: "one" };
  if (funds.length > 1) return { funds, fund: null, status: "many" };
  // "خارجية" من غير رقم: بس لو الكلام عن صدقات / خزنة (عشان "الصرف الخارجية" مش صدقة)
  // "خارجية" without a number: only when the text is about charity / a box ("الصرف الخارجية" is not charity)
  const vague = unclear.some((k) => hasRun(tokens, k)) && (isCharity || context.some((k) => hasRun(tokens, k)));
  return { funds, fund: null, status: vague ? "unclear" : "none" };
}

// الكونفج اتغير (للسكربتات اللي بتجرب) - reset the compiled rules (scripts that try other configs)
export function resetCharityRules() {
  compiled = null;
}
