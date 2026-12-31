// 📲 فواتير المصنع على جروبات الواتساب: الأنواع المشتركة بين السيرفر والشاشات - factory invoices on the WhatsApp groups: types shared by the server and the screens
export type WaTarget = "retail" | "packets" | "sacks";
export const WA_TARGETS: { id: WaTarget; title: string }[] = [
  { id: "retail", title: "🏪 فواتير القطاعي" },
  { id: "packets", title: "📦 المخزن الرئيسي — باكتات" },
  { id: "sacks", title: "🛍️ المخزن الرئيسي — شكاير" },
];
export type WaAgent = "on" | "off" | "old"; // old = بيبعت الفاتورة كلام من غير صورة لحد ما يتحدّث - sends the invoice as text, no picture, until updated
// waiting = بتتجهز أو في الطابور، dropped = اتلغت قبل ما تتبعت - being made or queued; cancelled before it was ever sent
export type WaState = "sent" | "waiting" | "failed" | "dropped";
export interface InvoiceWa {
  state: WaState;
  cancelled: boolean; // الحالة دي بتاعة رسالة الإلغاء - this is the cancel message's state
  groups: string[];
  error: string | null;
}
export interface WaGroupSetting { id: string; name: string }
export interface WaGroupsSettings {
  groups: Record<WaTarget, WaGroupSetting | null>;
  list: WaGroupSetting[];
  agent: WaAgent;
}
export const waText = (w: InvoiceWa) =>
  w.state === "dropped" ? "اتلغت قبل ما تتبعت" : `${w.state === "sent" ? "✅ اتبعت" : w.state === "waiting" ? "⏳ مستني" : "❌ ما اتبعتش"}${w.cancelled ? " (الإلغاء)" : ""}`;
