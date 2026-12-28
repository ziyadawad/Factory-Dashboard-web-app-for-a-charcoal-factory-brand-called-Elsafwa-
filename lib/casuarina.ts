// 🌲 «جازوارينا» هي الكتابة الواحدة في كل حتة. أي كتابة قديمة (كازوارينا، كازورينا، جازورينا...) بتتحول ليها وقت القراية،
// فالمستندات القديمة في ERPNext سطورها زي ما هي والداشبورد بيعرض الاسم الجديد، والبحث بالكلمة القديمة لسه بيلاقي الصنف
// 🌲 «جازوارينا» is the one spelling everywhere. Every old spelling is mapped to it when read, so old ERPNext documents keep
// their stored text while the dashboard shows the new name, and searching an old spelling still finds the item
// من غير أي import عشان السكريبتات والمتصفح يستخدموه - no imports, so the scripts and the browser can use it
export const CASUARINA = "جازوارينا";
export const CASUARINA_OLD = ["كازوارينا", "كازورينا", "كازوارينه", "كازورينة", "كازوريا", "جازورينا"];
const OLD = /(?:كازوا?رين[اةه]|كازوريا|جازورين[اةه]|جازوارين[ةه])(?![ء-ي])/g;

export const fixCasuarina = (text: string): string => text.replace(OLD, CASUARINA);
// نص البحث: الاسم + الكتابات القديمة (عشان نص الكلمة كمان يلاقي) - search text: the name plus the old spellings, so partial typing matches too
export const withOldCasuarina = (text: string): string => {
  const fixed = fixCasuarina(text);
  return fixed.includes(CASUARINA) ? `${fixed} ${CASUARINA_OLD.join(" ")}` : fixed;
};
