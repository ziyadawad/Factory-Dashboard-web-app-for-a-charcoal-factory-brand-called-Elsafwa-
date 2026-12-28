// 🏷️ كتابة قسم الموظف على ملفه في ERPNext (البايو + الفرع) — من صفحة الموظفين ومن «الأسامي» في بيانات الـ HR
// Writing an employee's section on the ERPNext record (bio + branch) — from the employees page and from the HR data's "names" tab
import { erpGet, erpUpdateEmployee } from "./erp";
import { bioWith, FACTORY_BRANCH, sectionFactory } from "./hr-sections";

const plain = (s: string | null | undefined) => String(s ?? "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/\s+/g, " ").trim();
// الفرع بيتغير بين المصنعين بس (شركة النقل مثلا بتفضل زي ما هي) - the branch only switches between the two factories (others stay)
export function sectionValues(section: string, now: { bio?: string | null; branch?: string | null }): Record<string, string> {
  const want = FACTORY_BRANCH[sectionFactory(section)];
  const have = plain(now.branch);
  const values: Record<string, string> = { bio: bioWith(now.bio, section) };
  if (have !== plain(want) && (!have || Object.values(FACTORY_BRANCH).some((b) => plain(b) === have))) values.branch = want;
  return values;
}
export async function setEmployeeSection(id: string, section: string): Promise<void> {
  const { data } = await erpGet<{ data: { bio?: string | null; branch?: string | null } }>(`/api/resource/Employee/${encodeURIComponent(id)}`);
  await erpUpdateEmployee(id, sectionValues(section, data));
}
