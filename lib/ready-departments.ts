// 📑 أقسام «التقارير الجاهزة» (تاب في إدارة المصنع): كل قسم بصلاحية لوحده. من غير أي import (الـ middleware والسيرفر والمتصفح)
// ➕ قسم جديد = سطر هنا + اسم صلاحيته في ActionId (lib/perms) + شاشته في PANELS (components/ready-reports/ReadyReportsTab)
// The ready reports' departments (a tab on the control page), each with its own permission. No imports (middleware, server and
// browser). A new department = a row here + its permission's name in ActionId (lib/perms) + its panel in PANELS (ReadyReportsTab)
export type ReadyDeptId = "sales" | "hr" | "production" | "packing";
export type ReadyAction = "ready_reports" | "ready_hr" | "ready_production" | "ready_packing"; // ready_reports = المبيعات (الاسم القديم زي ما هو) - sales (the old name kept)
export const READY_DEPTS: { id: ReadyDeptId; action: ReadyAction; icon: string; title: string; color: string }[] = [
  { id: "sales", action: "ready_reports", icon: "💰", title: "تقارير المبيعات", color: "#FF7A00" },
  { id: "hr", action: "ready_hr", icon: "👥", title: "تقارير الـ HR", color: "#38BDF8" },
  { id: "production", action: "ready_production", icon: "🏭", title: "تقارير مصنع الإنتاج", color: "#34D399" },
  { id: "packing", action: "ready_packing", icon: "📦", title: "تقارير مصنع التعبئة", color: "#A78BFA" },
];
export const isReadyAction = (id: string): id is ReadyAction => READY_DEPTS.some((d) => d.action === id);
