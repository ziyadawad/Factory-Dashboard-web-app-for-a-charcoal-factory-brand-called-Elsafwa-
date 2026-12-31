// 🗑️ المنتجات اللي الأدمن حذفها من «الأسعار» (كود الصنف، أو sack:<الاسم> لشيكارة صفحة العملاء): بتستخبى من كل القوايم المكتوبة في الكونفج.
// اللي من ERPNext بيختفي لوحده لما يتعطل / يتمسح
// Products an admin deleted on the prices tab (the item code, or sack:<name> for a customer-page sack): hidden from every config-written list.
// Lists read from ERPNext drop a disabled / deleted item on their own
let removed = new Set<string>();
// بيتملي مع كل قراية لملخص الإدارة (lib/control-store) - filled with every read of the control snapshot
export const setRemovedProducts = (m: Record<string, true> | undefined) => void (removed = new Set(Object.keys(m ?? {})));
export const isRemoved = (code: string) => removed.has(code);
export const removedCodes = () => Array.from(removed);

// 🚫 «مش للبيع»: مستخبي من الأسعار و/prices وكل الفواتير، وبيفضل في أرصدة المخازن وتحميل العربيات. القيمة = إمتى اتعلّم (ISO)
// Not for sale: hidden from the prices, /prices and every invoice, but still in the stock pages and van loading. The value = when it was marked (ISO)
let unsold: Record<string, string> = {};
export const setNotForSale = (m: Record<string, string> | undefined) => void (unsold = m ?? {});
export const notForSale = (code: string) => code in unsold;
export const offSale = (code: string) => isRemoved(code) || notForSale(code);
// فاتورة من طابور الموبايل اتعملت قبل ما الصنف يتعلّم بتعدّي (البضاعة اتسلمت) - a phone-queued invoice made before the mark still passes (the goods were handed over)
export const soldBefore = (code: string, madeAt: unknown) => Date.parse(String(madeAt ?? "")) < Date.parse(unsold[code] ?? "");
