// 🏷️ قسم الموظف متسجل على ملفه في ERPNext نفسه: سطر «قسم الحضور: <المصنع> — <القسم>» في الـ Bio (البايو كان أصلا أول قاعدة لصفحة
// الحضور، ويوزر الـ API مش مسموحله يعمل حقل جديد). السطر ده بيحدد القسم في صفحة الحضور وورق الـ HR مع بعض. من غير أي import من السيرفر
// An employee's section lives on the ERPNext Employee itself: a "قسم الحضور: <factory> — <section>" line in the Bio (the bio already was
// the attendance page's first rule, and the API user may not create fields). It decides the section on the attendance page and the HR
// papers alike. No server imports
import { HR_SECTIONS, type HrSection } from "./hr-daily-types";

export const FACTORY_BRANCH: Record<HrSection["report"], string> = { h1: "مصنع الانتاج", h2: "مصنع التعبئة" };
// قسم الورق ← كارت صفحة الحضور (البوفيه ملوش كارت: مع الإدارة) - the papers' section → the attendance page's card (the buffet has none: with management)
export const PAGE_SECTION: Record<string, "management" | "production" | "workshop" | "operators" | "packing" | "daily" | "drivers" | "reps" | "guards"> = {
  p_mgmt: "management", p_workshop: "workshop", p_operators: "operators", p_drivers: "drivers", p_workers: "production", p_buffet: "management", p_daily: "daily", p_guards: "guards",
  k_mgmt: "management", k_reps: "reps", k_workers: "packing", k_daily: "daily",
};
const NAMES: Record<string, string> = {
  p_mgmt: "الإدارة", p_workshop: "الورشة", p_operators: "الأوبريتر", p_drivers: "السائقين", p_workers: "العمال", p_buffet: "البوفيه والنظافة", p_daily: "عمال اليومية", p_guards: "الغفر",
  k_mgmt: "الإدارة", k_reps: "المناديب", k_workers: "العمال", k_daily: "عمال اليومية",
};
export const sectionName = (id: string) => NAMES[id] ?? id;
export const sectionFactory = (id: string) => HR_SECTIONS.find((s) => s.id === id)?.report ?? "h1";
export const sectionLabel = (id: string) => `${sectionFactory(id) === "h1" ? "الإنتاج" : "التعبئة"} — ${sectionName(id)}`;
export const isSection = (id: unknown): id is string => typeof id === "string" && HR_SECTIONS.some((s) => s.id === id);

const norm = (s: string) => s.replace(/&nbsp;/g, " ").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[\s\-–—]+/g, " ").trim();
const LINE = /قسم الحضور\s*:\s*([^<\n\r]+)/;
const BLOCK = /(<p[^>]*>\s*)?قسم الحضور\s*:\s*[^<\n\r]*(\s*<\/p>)?/g;
// البايو ← قسم الورق (null = مفيش سطر أو مكتوب غلط) - the bio → the papers' section (null = no line, or an unknown name)
export function markedSection(bio: string | null | undefined): string | null {
  const m = LINE.exec(String(bio ?? ""));
  if (!m) return null;
  const want = norm(m[1]);
  return HR_SECTIONS.find((s) => norm(sectionLabel(s.id)) === want)?.id ?? null;
}
// الباقي من البايو بيفضل زي ما هو - the rest of the bio stays as it was
export const bioWithout = (bio: string | null | undefined) => String(bio ?? "").replace(BLOCK, "").trim();
export const bioWith = (bio: string | null | undefined, id: string) => `${bioWithout(bio)}<p>قسم الحضور: ${sectionLabel(id)}</p>`;

// صفحة الحضور ← أقرب قسم في الورق (للي ملوش سطر ومش في الشيت) - the page's card → the closest paper section
export function sectionFromPage(page: string | undefined, branch: string | null | undefined): string | null {
  const packing = norm(String(branch ?? "")) === norm(FACTORY_BRANCH.h2);
  switch (page) {
    case "management": return packing ? "k_mgmt" : "p_mgmt";
    case "production": return "p_workers";
    case "workshop": return "p_workshop";
    case "operators": return "p_operators";
    case "packing": return "k_workers";
    case "daily": return packing ? "k_daily" : "p_daily";
    case "drivers": return "p_drivers";
    case "reps": return "k_reps";
    case "guards": return "p_guards";
    default: return null;
  }
}
