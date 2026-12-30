// شكل تقارير الحضور والمرتبات (نفس الشكل للـ PDF في المتصفح وللـ Excel على السيرفر) - من غير imports سيرفر
// The attendance / salary report model (one shape for the browser PDF and the server Excel) - no server imports

import type { EmployeeAttendance, EmployeeSalary } from "./types";

export type ReportKind = "treasury";

// نفس أنواع أعمدة excel-sheet.ts - the same column kinds as excel-sheet.ts
export type ColKind = "index" | "text" | "name" | "code" | "money" | "count" | "deduct" | "plus" | "final" | "grand" | "sign" | "mark";
export type ReportCol = { header: string; kind: ColKind };
export type ReportCell = string | number | null;
export type Tone = "default" | "green" | "red" | "amber" | "blue" | "orange" | "gray";

export type ReportStat = { label: string; value: number | string; unit?: string; tone?: Tone };

export type ReportBlock = (
  | { type: "heading"; title: string; note?: string; pageBreak?: true } // pageBreak = يبدأ صفحة جديدة - starts a new page
  | { type: "stats"; items: ReportStat[] }
  // sheet = اسم شيت الإكسيل - the Excel sheet name
  | { type: "table"; title?: string; sheet?: string; cols: ReportCol[]; rows: ReportCell[][]; totals?: ReportCell[] }
  | { type: "list"; title: string; items: string[]; tone?: Tone; empty: string }
  // تقويم شهر: كل خانة بلونها وملاحظتها - a month calendar: every cell with its colour and note
  | { type: "calendar"; title: string; offset: number; days: { day: number; note: string; tone: Tone | "none"; half?: boolean }[] }
  | { type: "profile"; name: string; initials: string; fields: [string, string][] }
  // ملخص المرتب: سطور ± والنهائي - the salary breakdown: ± lines and the final
  | { type: "breakdown"; title: string; rows: { label: string; value: number; sign: "" | "+" | "−"; unit?: string }[]; final: { label: string; value: number } | null; empty?: string }
) & { pdf?: false; excel?: false }; // pdf: false = في الإكسيل بس، excel: false = في الـ PDF بس

export interface HrReport {
  kind: ReportKind;
  title: string; // "حضور وغياب اليوم"
  range: string; // "الخميس 4/12/2026" / "من السبت 29/11 لحد الجمعة 5/12/2026"
  issued: string; // "صادر بتاريخ 05/12/2026 — 3:40 م"
  fileName: string; // من غير امتداد - without the extension
  orientation: "portrait" | "landscape";
  stats: ReportStat[];
  blocks: ReportBlock[];
}

// 👤 تقرير الموظف: الحضور والمرتب - the employee report: attendance and salary
export interface PersonReport {
  month: string;
  person: EmployeeAttendance;
  salary: EmployeeSalary | null;
  openToday: string | null;
}
// موظف في قايمة الاختيار - one employee in the picker
export interface ReportEmployee {
  id: string;
  name: string;
  code: string | null;
  section: string;
}
