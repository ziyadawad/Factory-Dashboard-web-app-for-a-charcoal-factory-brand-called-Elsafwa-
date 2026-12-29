// 👤 مين عمل المستند في ERPNext: اللي من تطبيقاتنا بالاسم المكتوب في الملاحظات، والباقي «يدوي» باسم صاحب اليوزر (من غير الإيميل)
// Who made an ERPNext document: our apps' ones by the name stamped in the remarks, the rest are manual, with the user's own name (never the e-mail)
import { fullNames } from "./account-details";
import { actorInRemark } from "./actor-context";
import type { SaleBy } from "./rep-types";
import { currentName } from "./user-names";

export const isAppUser = (user: string) => /^(dashboard|sales)@/i.test(user) || user === "Administrator" || user === "Guest" || !user;
const names = new Map<string, string>();
export async function peopleOf(owners: string[]): Promise<(owner: string, remarks?: string | null) => SaleBy> {
  const missing = Array.from(new Set(owners)).filter((o) => !isAppUser(o) && !names.has(o));
  if (missing.length) (await fullNames(missing)).forEach((v, k) => names.set(k, v));
  return (owner, remarks) => {
    if (!isAppUser(owner)) return { manual: true, who: names.get(owner) ?? owner.replace(/@.*/, "") };
    const by = actorInRemark(String(remarks ?? ""));
    return { manual: false, who: by ? currentName(by) : null };
  };
}
