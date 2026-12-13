// تحليل بحث الخزنة: الملخص (شهور، تفصيل بالبند / العربية / نوع المصروف) وتقرير PDF / Excel بنفس الأرقام
// - من غير imports سيرفر (المتصفح بيعمل الـ PDF، والسيرفر بيعمل الـ Excel من نفس الدالة)
// The treasury-search analysis: the summary (months, breakdown by line / vehicle / expense type) and the PDF / Excel
// report with the same numbers - no server imports (the browser builds the PDF, the server the Excel, from one function)
import type { HrReport, ReportCell } from "./hr-report-types";
import type { SearchAnalysis, SearchEntry } from "./treasury-search-types";

export type Part = { label: string; amount: number; pct: number; count: number };
export interface SearchSummary {
  direction: "out" | "in"; // الاتجاه الأساسي (الأكبر) - the main (larger) direction
  total: number; // إجمالي الاتجاه الأساسي - the main direction's total
  out: number;
  in: number;
  count: number;
  avgPerMonth: number;
  months: { month: string; total: number; count: number }[];
  byDesc: Part[];
  byVehicle: Part[];
  byType: Part[];
}

const round = (v: number) => Math.round(v * 100) / 100;
const OTHER = "تاني";

function parts(entries: SearchEntry[], sign: number, total: number, key: (e: SearchEntry) => string, limit = 12): Part[] {
  const map = new Map<string, Part>();
  for (const e of entries) {
    const label = key(e).trim();
    if (!label) continue;
    const p = map.get(label) ?? { label, amount: 0, pct: 0, count: 0 };
    p.amount += sign * e.amount;
    p.count += 1;
    map.set(label, p);
  }
  let list = Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  if (list.length > limit) {
    const rest = list.slice(limit - 1);
    list = [...list.slice(0, limit - 1), { label: OTHER, amount: rest.reduce((s, p) => s + p.amount, 0), pct: 0, count: rest.reduce((s, p) => s + p.count, 0) }];
  }
  return list.map((p) => ({ ...p, amount: round(p.amount), pct: total > 0 ? Math.round((p.amount / total) * 1000) / 10 : 0 }));
}

// الملخص من السطور (للمدى كله، أو لشهر واحد لو اتحدد) - the summary from the lines (whole range, or one month)
export function summarize(data: SearchAnalysis, month: string | null = null): SearchSummary {
  const all = month ? data.entries.filter((e) => e.date.startsWith(month)) : data.entries;
  const out = all.reduce((s, e) => s + (e.amount > 0 ? e.amount : 0), 0);
  const inn = all.reduce((s, e) => s + (e.amount < 0 ? -e.amount : 0), 0);
  // الاتجاه من المدى كله عشان الأعمدة متقلبش لما تختار شهر - the direction comes from the whole range so it never flips
  const fullOut = data.entries.reduce((s, e) => s + (e.amount > 0 ? e.amount : 0), 0);
  const fullIn = data.entries.reduce((s, e) => s + (e.amount < 0 ? -e.amount : 0), 0);
  const direction = fullOut >= fullIn ? "out" : "in";
  const sign = direction === "out" ? 1 : -1;
  const main = all.filter((e) => sign * e.amount > 0);
  const total = direction === "out" ? out : inn;
  const months = data.months.map((m) => {
    const list = data.entries.filter((e) => e.date.startsWith(m) && sign * e.amount > 0);
    return { month: m, total: round(list.reduce((s, e) => s + sign * e.amount, 0)), count: list.length };
  });
  const rangeTotal = months.reduce((s, m) => s + m.total, 0);
  return {
    direction,
    total: round(total),
    out: round(out),
    in: round(inn),
    count: all.length,
    avgPerMonth: round(month ? total : data.months.length ? rangeTotal / data.months.length : 0),
    months,
    byDesc: parts(main, sign, total, (e) => e.desc),
    byVehicle: parts(main, sign, total, (e) => e.vehicle),
    byType: parts(main, sign, total, (e) => e.type),
  };
}

// ===== التسميات - labels =====
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1] ?? m} ${m.slice(0, 4)}`;
export const dayLabel = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}/${d.slice(0, 4)}`;
export const scopeLabel = (data: Pick<SearchAnalysis, "scope" | "account">) => (data.scope === "this" ? `${data.account} بس` : "كل الخزن والمحافظ");
export const KIND_LABEL: Record<SearchAnalysis["kind"], string> = { party: "جهة", type: "نوع مصروف", account: "حساب", text: "بحث" };

function issuedText(): string {
  const now = new Date();
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", day: "2-digit", month: "2-digit", year: "numeric" }).format(now);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo", hour: "numeric", minute: "2-digit", hour12: true })
    .format(now)
    .replace("AM", "ص")
    .replace("PM", "م");
  return `صادر بتاريخ ${date} — ${time}`;
}

// ===== التقرير (PDF / Excel) - the report =====
export function searchReport(data: SearchAnalysis, month: string | null = null): HrReport {
  const s = summarize(data, month);
  const entries = month ? data.entries.filter((e) => e.date.startsWith(month)) : data.entries;
  const word = s.direction === "out" ? "المنصرف" : "الوارد";
  const range = `${month ? monthLabel(month) : `من ${dayLabel(data.from)} لحد ${dayLabel(data.to)}`} — ${scopeLabel(data)}`;
  const partsTable = (title: string, sheet: string, list: Part[]) =>
    list.length
      ? [
          {
            type: "table" as const,
            title,
            sheet,
            cols: [
              { header: "م", kind: "index" as const },
              { header: "البند", kind: "name" as const },
              { header: "عدد", kind: "count" as const },
              { header: "المبلغ", kind: "money" as const },
              { header: "النسبة %", kind: "text" as const },
            ],
            rows: list.map((p, i): ReportCell[] => [i + 1, p.label, p.count, p.amount, `${p.pct}%`]),
          },
        ]
      : [];
  // إجمالي متراكم (الأحدث الأول زي الشاشة) - a running subtotal (newest first, like the screen)
  let running = 0;
  const rows = entries.map((e, i): ReportCell[] => {
    running += e.amount;
    return [i + 1, dayLabel(e.date), e.voucherNo, [e.desc, e.detail].filter(Boolean).join(" — "), e.type || e.account, e.party, e.amount, Math.round(running * 100) / 100, e.owner];
  });
  return {
    kind: "treasury",
    title: `تحليل ${KIND_LABEL[data.kind]}: ${data.label}`,
    range,
    issued: issuedText(),
    fileName: `تحليل ${data.label} ${data.from} ${data.to}`.replace(/[\\/:*?"<>|]+/g, " "),
    orientation: "landscape",
    stats: [
      { label: `إجمالي ${word}`, value: s.total, unit: "ج.م", tone: s.direction === "out" ? "red" : "green" },
      { label: "عدد السطور", value: s.count },
      ...(month ? [] : [{ label: "المتوسط الشهري", value: s.avgPerMonth, unit: "ج.م" }]),
      ...(s.direction === "out" && s.in > 0 ? [{ label: "وارد", value: s.in, unit: "ج.م", tone: "green" as const }] : []),
      ...(s.direction === "in" && s.out > 0 ? [{ label: "منصرف", value: s.out, unit: "ج.م", tone: "red" as const }] : []),
    ],
    blocks: [
      ...(month
        ? []
        : [
            {
              type: "table" as const,
              title: "كل شهر",
              sheet: "الشهور",
              cols: [
                { header: "الشهر", kind: "name" as const },
                { header: "عدد", kind: "count" as const },
                { header: `${word}`, kind: "money" as const },
              ],
              rows: s.months.map((m): ReportCell[] => [monthLabel(m.month), m.count, m.total]),
              totals: ["الإجمالي", s.months.reduce((a, m) => a + m.count, 0), s.months.reduce((a, m) => a + m.total, 0)] as ReportCell[],
            },
          ]),
      ...partsTable("حسب البند", "حسب البند", s.byDesc),
      ...partsTable("حسب العربية / المعدة", "حسب المعدة", s.byVehicle),
      ...partsTable("حسب نوع المصروف", "حسب النوع", s.byType),
      {
        type: "table",
        title: "السطور (الأحدث الأول)",
        sheet: "السطور",
        cols: [
          { header: "م", kind: "index" },
          { header: "التاريخ", kind: "code" },
          { header: "رقم المستند", kind: "code" },
          { header: "البيان", kind: "text" },
          { header: "النوع / الحساب", kind: "text" },
          { header: "الجهة", kind: "text" },
          { header: "المبلغ (+ منصرف / − وارد)", kind: "money" },
          { header: "الإجمالي المتراكم", kind: "money" },
          { header: "سجّلها", kind: "text" },
        ],
        rows,
        totals: ["", "", "", "الإجمالي", "", "", Math.round(entries.reduce((a, e) => a + e.amount, 0) * 100) / 100, null, ""],
      },
    ],
  };
}
