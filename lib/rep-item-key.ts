// مفتاح الصنف في تطبيق المناديب (السيرفر والموبايل) - the item key in the rep app (server and phone)
// ===== 🏷️ الصنف في التطبيق = "name:" + الكود الجديد (= اسمه في ERPNext) =====
// أكواد قديمة في ERPNext بترجع لأصناف تانية ("باكت ربع" كان صغير وهيبقى ربع)، فالتطبيق مبيبعتش كود لوحده: "name:باكت ربع" = ربع
// دايما. كود من غير "name:" = اتعمل من أصناف قبل التغيير ده (فاتورة مستنية في طابور موبايل) = كود ERPNext القديم، فبيتقرا من
// الجدول ده بس (ثابت: الكود القديم ← الصنف وقتها)
// 🏷️ An app item = "name:" + the new code (= its ERPNext name). Old ERPNext codes get reused for other products
// ("باكت ربع" was صغير and becomes ربع), so the app never sends a bare code: "name:باكت ربع" is always ربع. A bare code
// was made from the items before this change (an invoice waiting in a phone's queue) = the OLD ERPNext code, read
// through this fixed table only (old code → the product it was then)
import { fixCasuarina } from "./casuarina";

export const ITEM_KEY = "name:";
const LEGACY_APP_CODES: Record<string, string> = {
  "باكت ربع": "باكت صغير",
  "باكت نص": "باكت وسط",
  "باكت كيلو": "باكت كبير",
  "باكت 2 كيلو": "باكت جامبو",
  "باكت ربع كامل": "باكت ربع",
  "باكت نص كامل": "باكت نص",
  "كرتونة 1 كيلو": "باكت 1 كيلو",
  "كرتونة 2 كيلو": "باكت 2 كيلو",
};
export const itemKey = (code: string) => ITEM_KEY + code;
// 🌲 مفتاح متخزن بالكتابة القديمة (فاتورة في الطابور) ← الكتابة الجديدة - a key stored in the old spelling (a queued invoice) → the new one
export const codeOfKey = (key: string) => fixCasuarina(key.startsWith(ITEM_KEY) ? key.slice(ITEM_KEY.length) : LEGACY_APP_CODES[key] ?? key);

// أي مفتاح (جديد أو قديم من طابور / نسخة قديمة) ← مفتاح التطبيق الحالي - any key (new, or an old queued one) → the current app key
export const appKey = (key: string) => itemKey(codeOfKey(key));
