// 🔔 تغييرات العملاء (تعديل / لوكيشن / شيل من الخط): الأنواع والأسباب المشتركة بين تطبيق المناديب والداشبورد
// Customer changes (edit / location / leaving a route): the types and reasons shared by the rep app and the dashboard
export const REMOVE_REASONS = [
  { id: "closed", label: "اتقفل" },
  { id: "far", label: "بعيد" },
  { id: "not_buying", label: "مش بيشتري" },
  { id: "other_rep", label: "اتنقل لمندوب تاني" },
  { id: "other", label: "تاني" },
] as const;
export type RemoveReason = (typeof REMOVE_REASONS)[number]["id"];
export const reasonLabel = (id: string) => REMOVE_REASONS.find((r) => r.id === id)?.label ?? id;
// «تاني» لازم يتكتب معاه السبب - "other" needs the reason written
export const reasonText = (reason: string, note: string) => [reasonLabel(reason), note].filter(Boolean).join(" — ");
// من كام جنيه تبقى مديونية مفتوحة (نفس حد قايمة التحصيل) - from how much it counts as an open debt (the collection list's limit)
export const OPEN_DEBT = 0.5;

export type ChangeKind = "edit" | "location" | "remove";
// pending = مستني موافقة الأدمن (عليه مديونية)، cancelled = المندوب سحب الطلب، undone = المندوب رجّعه
// pending = waiting for the admin (open debt); cancelled = the rep withdrew the request; undone = the rep took him back
export type ChangeStatus = "done" | "pending" | "approved" | "rejected" | "cancelled" | "undone";
export interface FieldChange {
  field: string;
  from: string;
  to: string;
}
export interface CustomerChange {
  id: number;
  at: string;
  customerId: string;
  name: string;
  kind: ChangeKind;
  status: ChangeStatus;
  repId: string | null; // الخط وقت التغيير - the route at the time
  by: string;
  byKind: "rep" | "user";
  changes: FieldChange[];
  reason: string;
  note: string;
  debt: number;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string;
  unseen?: boolean; // للأدمن اللي داخل - for the signed-in admin
}
export interface CustomerChangesPayload {
  rows: CustomerChange[];
  pending: number;
  unseen: number;
}
export const changeText = (c: FieldChange) => `${c.field}: من ${c.from || "—"} لـ ${c.to || "—"}`;
