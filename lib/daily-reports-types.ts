// 🗓️ «التقارير اليومية»: كتالوج التقارير، واسم الملف، وشكل الصفوف. من غير import سيرفر (المتصفح بيستخدمه)
// The scheduled daily reports: the catalogue, the file name and the rows' shape. No server imports (the browser uses it)
import { HR_REPORTS } from "./hr-daily-types";
import { dmyDash, REPORTS, weekDay } from "./ready-reports-types";

export const DAILY_API = "/api/control/daily-reports";
// ➕ تقرير جديد في أي قسم = سطر هنا + ورقته في components/ready-reports/ServerPapers - a new report = a row here + its paper in ServerPapers
export interface DailyDef { id: string; dept: string; icon: string; title: string; staff?: true } // staff = محتاج موظف - needs an employee
export const DAILY_CATALOG: DailyDef[] = [
  ...REPORTS.map((r) => ({ id: `sales:${r.id}`, dept: "💰 المبيعات", icon: r.icon, title: r.title })),
  { id: "sales:all", dept: "💰 المبيعات", icon: "🗂️", title: "كل تقارير المبيعات" },
  ...HR_REPORTS.map((r) => ({ id: `hr:${r.id}`, dept: "👥 الـ HR", icon: r.icon, title: r.title })),
  { id: "hr:all", dept: "👥 الـ HR", icon: "🗂️", title: "التقرير اليومي المفصل" },
  { id: "hr:month", dept: "👥 الـ HR", icon: "📅", title: "الحضور الشهري" },
  { id: "hr:person", dept: "👥 الـ HR", icon: "👤", title: "تقرير الموظف (الشهر)", staff: true },
];
export const dailyDef = (id: unknown) => DAILY_CATALOG.find((d) => d.id === id) ?? null;

export const FILE_TOKENS = ["{التاريخ}", "{اليوم}", "{الشهر}"] as const;
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
export const cleanFileName = (t: string) => t.replace(/\.pdf$/i, "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
export const fileNameOf = (template: string, day: string) =>
  `${cleanFileName(template.split("{التاريخ}").join(dmyDash(day)).split("{اليوم}").join(weekDay(day)).split("{الشهر}").join(MONTHS[Number(day.slice(5, 7)) - 1])) || "تقرير"}.pdf`;

// اتبعت؟ - was it sent?
export type DailyState = "never" | "running" | "waiting" | "sent" | "failed";
export interface DailyRow {
  id: number;
  report: string;
  employee: { id: string; name: string } | null;
  groupId: string;
  groupName: string;
  at: string; // HH:MM القاهرة - Cairo
  fileName: string; // بالأقواس - with its tokens
  on: boolean;
  state: DailyState;
  stateAt: string | null; // ISO
  error: string | null;
}
// برنامج الواتساب على كمبيوتر الـ IT: بيبعت ملفات / مقفول / نسخة قديمة بتبعت كلام بس - the IT PC's program: sends files / off / an old text-only version
export type DailyAgent = "on" | "off" | "old";
export interface DailyPayload { rows: DailyRow[]; agent: DailyAgent; today: string }
export interface DailyInput { id?: number; report: string; employee?: { id: string; name: string } | null; groupId: string; at: string; fileName: string }
