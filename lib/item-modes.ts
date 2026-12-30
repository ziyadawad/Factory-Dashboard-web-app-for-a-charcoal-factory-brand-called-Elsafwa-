// ⚖️ طريقة بيع الصنف اللي الأدمن اختارها من «الأسعار»: بالوزن (كيلو / طن / الاتنين) أو بالوحدة. من غير اختيار = من أسعاره
// How an item is sold, as the admin chose on the prices tab: by weight (kilo / ton / both) or by the unit. No choice = from its prices
export type PriceMode = "kg" | "ton" | "both" | "unit";
export const isPriceMode = (v: unknown): v is PriceMode => v === "kg" || v === "ton" || v === "both" || v === "unit";
let chosen: Record<string, PriceMode> = {};
// بيتملي مع كل قراية لملخص الإدارة (lib/control-store) - filled with every read of the control snapshot
export const setItemModes = (m: Record<string, PriceMode> | undefined) => void (chosen = m ?? {});
export const itemMode = (code: string): PriceMode | null => (isPriceMode(chosen[code]) ? chosen[code] : null);
