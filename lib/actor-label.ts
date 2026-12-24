// 👤 اسم اللي عمل العملية في سجلاتنا بنفس شكل «سجّلها» في ERPNext (يتستخدم في الواجهة كمان، مفيش imports سيرفر)
// The actor of one of our records, in the same form as ERPNext's "recorded by" (client-safe, no server imports)
export function opActorLabel(actor: string, kind: string): string {
  const a = (actor ?? "").trim();
  if (kind === "user") return `Dashboard · ${a || "؟"}`;
  if (kind === "rep") return `Sales App · ${a.replace(/^مندوب\s+/, "") || "؟"}`;
  if (kind === "operator") return a && a !== "الأوبريتر" ? `Operator · ${a}` : "Operator";
  if (kind === "share") return `Dashboard · لينك ${a.replace(/^share:/, "")}`;
  return a || "؟";
}
