// 🗑️ المنتجات اللي الأدمن حذفها من «الأسعار» (كود الصنف، أو sack:<الاسم> لشيكارة صفحة العملاء): بتستخبى من كل القوايم المكتوبة في الكونفج.
// اللي من ERPNext بيختفي لوحده لما يتعطل / يتمسح
// Products an admin deleted on the prices tab (the item code, or sack:<name> for a customer-page sack): hidden from every config-written list.
// Lists read from ERPNext drop a disabled / deleted item on their own
let removed = new Set<string>();
// بيتملي مع كل قراية لملخص الإدارة (lib/control-store) - filled with every read of the control snapshot
export const setRemovedProducts = (m: Record<string, true> | undefined) => void (removed = new Set(Object.keys(m ?? {})));
export const isRemoved = (code: string) => removed.has(code);
export const removedCodes = () => Array.from(removed);
