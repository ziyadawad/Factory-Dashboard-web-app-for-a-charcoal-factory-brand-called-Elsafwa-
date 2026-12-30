import { notFound } from "next/navigation";
import ServerPapers, { type PaperData } from "@/components/ready-reports/ServerPapers";
import { cairoToday, isDay } from "@/lib/cairo-day";
import { withErpTimeout } from "@/lib/erp";
import { hrDay } from "@/lib/hr-daily";
import { HR_REPORTS } from "@/lib/hr-daily-types";
import { hrMonth } from "@/lib/hr-month";
import { personReport } from "@/lib/hr-reports";
import { paperAllowed } from "@/lib/paper-sign";
import { REPORTS } from "@/lib/ready-reports-types";
import { generate, hiddenParts, overridesOf, savedSnapshot } from "@/lib/ready-reports-store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "تقرير", robots: { index: false, follow: false } };

// 🔒 ورق التقرير للسيرفر نفسه وهو بيعمل الـ PDF: من غير توقيع سليم (3 دقايق) = الصفحة مش موجودة. قراية بس
// A report's papers for the server's own PDF maker: without a valid signature (3 minutes) the page doesn't exist. Read only
async function load(report: string, day: string, employee: string): Promise<PaperData> {
  const [dept, id] = report.split(":");
  if (dept === "sales") {
    const [saved, overrides, hidden] = await Promise.all([savedSnapshot(day), overridesOf(day), hiddenParts()]);
    const ids = REPORTS.map((r) => r.id).filter((x) => (id === "all" ? !hidden.includes(x) : x === id));
    return { kind: "sales", ids, snapshot: saved ?? (await generate(day, "auto")), overrides, hidden: hidden.filter((x) => x !== id) };
  }
  if (id === "month") return { kind: "month", day, data: await hrMonth(day.slice(0, 7)) };
  if (id === "person") return { kind: "person", data: await personReport(employee, day.slice(0, 7)) };
  return { kind: "day", ids: HR_REPORTS.map((r) => r.id).filter((x) => id === "all" || x === id), day, data: await hrDay(day, false) };
}
export default async function ReportPaperPage({ searchParams: p }: { searchParams: Record<string, string | undefined> }) {
  const ask = { report: p.report ?? "", day: p.day ?? "", employee: p.employee ?? "" };
  if (!paperAllowed(ask, p.exp ?? "", p.sig ?? "") || !isDay(ask.day) || ask.day > cairoToday()) notFound();
  let data: PaperData;
  try {
    data = await withErpTimeout(40_000, () => load(ask.report, ask.day, ask.employee));
  } catch (e) {
    console.error("[report-paper] failed:", ask.report, e instanceof Error ? e.message : e);
    return <p data-paper-error>ERPNext مردش والتقرير ما اتعملش</p>;
  }
  return <ServerPapers data={data} />;
}
