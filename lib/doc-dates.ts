// 📅 حارس التواريخ: تاريخ المستند قصاد يوم تسجيله (من غير أي import) - the date guard: a document's date against the day it was entered (no imports)
export type OddDate = { kind: "future" | "old"; days: number; likely: string | null };
const DAY = 86_400_000;
const utc = (day: string) => Date.parse(`${day.slice(0, 10)}T00:00:00Z`);
export const OLD_DAYS = 10; // أقدم من كده بيتنبّه عليه - older than this is flagged

// تاريخ لسه مجاش وقت التسجيل، أو أقدم من OLD_DAYS. likely = نفس اليوم في شهر جنبه لو قريب من يوم التسجيل (غلطة شهر: 30/12 بدل 30/11)
// Dated after the day it was entered, or more than OLD_DAYS before it. likely = the same day in a nearby month when that is close to
// the entry day (a month typo: 30/12 for 30/11)
export function oddDate(posted: string, created: string): OddDate | null {
  const gap = Math.round((utc(posted) - utc(created)) / DAY);
  if (!Number.isFinite(gap) || (gap <= 0 && gap >= -OLD_DAYS)) return null;
  const [y, m, d] = posted.slice(0, 10).split("-").map(Number);
  let likely: string | null = null;
  for (let k = 1; k <= 12 && !likely; k++) {
    const t = new Date(Date.UTC(y, m - 1 + (gap > 0 ? -k : k), d));
    const back = Math.round((utc(created) - t.getTime()) / DAY);
    if (t.getUTCDate() === d && back >= 0 && back <= 5) likely = t.toISOString().slice(0, 10);
  }
  return { kind: gap > 0 ? "future" : "old", days: Math.abs(gap), likely };
}
export const dmyOf = (day: string) => day.slice(0, 10).split("-").reverse().join("/");
export const oddText = (o: OddDate) =>
  `${o.kind === "future" ? `تاريخه بعد يوم تسجيله بـ ${o.days} يوم` : `تاريخه قبل يوم تسجيله بـ ${o.days} يوم`}${o.likely ? ` — غالبًا الصح ${dmyOf(o.likely)}` : ""}`;
