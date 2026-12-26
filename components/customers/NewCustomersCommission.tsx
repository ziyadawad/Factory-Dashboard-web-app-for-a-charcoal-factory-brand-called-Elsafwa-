"use client";

// 💰 عمولة العملاء الجدد: لكل مندوب في الشهر (شهر أول فاتورة) — المتأكدين بس في الإجمالي، والمستنيين لوحدهم. PDF / Excel. تقرير بس
// The new-customer commission: per rep per month (the first invoice's month) — only approved ones count, pending listed apart. A report only
import { useMemo, useRef, useState } from "react";
import { cairoDateOf, cairoToday } from "@/lib/cairo-day";
import { commissionOfFirst, earnsCommission, NEW_CUSTOMERS, type NewCustomerRow } from "@/lib/new-customers-types";
import { dashboardConfig } from "@/config/dashboard.config";
import { saveBlob } from "../ExportPreview";
import { pdfOf, shootPapers } from "../ready-reports/export";
import { commissionMonths, dmy, monthText, num, repColor, selectCls } from "./NewCustomersView";

type Group = { id: string; name: string; rows: NewCustomerRow[]; packets: number; total: number };
const HEADS = ["العميل", "تاريخ التأكيد", "أول فاتورة", "تاريخها", "باكت", "العمولة"];
const cellsOf = (r: NewCustomerRow): (string | number)[] => [
  r.name, r.decidedAt && r.status === "approved" ? dmy(cairoDateOf(r.decidedAt)) : "مستني", r.first?.invoice ?? "لسه مفيش", r.first ? dmy(r.first.date) : "—", r.first?.packets ?? 0, commissionOfFirst(r),
];
const sum = (rows: NewCustomerRow[], f: (r: NewCustomerRow) => number) => Math.round(rows.reduce((t, r) => t + f(r), 0) * 100) / 100;

export default function CommissionReport({ rows, salesOk }: { rows: NewCustomerRow[]; salesOk: boolean }) {
  const months = commissionMonths();
  const [month, setMonth] = useState(months[0]);
  const [rep, setRep] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const holder = useRef<HTMLDivElement>(null);
  const { groups, pending, waiting } = useMemo(() => {
    const mine = rows.filter((r) => earnsCommission(r) && (!rep || r.repId === rep));
    const counted = mine.filter((r) => r.status === "approved" && r.first?.date.startsWith(month));
    const groups: Group[] = dashboardConfig.sales.reps
      .map((x) => ({ id: x.id, name: x.name, rows: counted.filter((r) => r.repId === x.id).sort((a, b) => a.first!.date.localeCompare(b.first!.date)) }))
      .filter((g) => g.rows.length)
      .map((g) => ({ ...g, packets: sum(g.rows, (r) => r.first!.packets), total: sum(g.rows, commissionOfFirst) }));
    // المستني: فاتورته في الشهر ده، أو اتسجل فيه ولسه مشتراش - pending: first invoice in this month, or created in it with none yet
    const pending = mine.filter((r) => r.status === "pending" && (r.first?.date ?? r.day).startsWith(month));
    const waiting = mine.filter((r) => r.status === "approved" && !r.first).length;
    return { groups, pending, waiting };
  }, [rows, rep, month]);
  const total = Math.round(groups.reduce((t, g) => t + g.total, 0) * 100) / 100;
  const packets = Math.round(groups.reduce((t, g) => t + g.packets, 0) * 100) / 100;
  const base = `عمولة-العملاء-الجدد-${month}${rep ? `-${groups[0]?.name ?? rep}` : ""}`;

  // صفحات الـ PDF: السطور متقسمة 26 في الصفحة - the PDF pages: 26 lines each
  type Line = { kind: "head" | "row" | "sum" | "cols"; text?: string; cells?: (string | number)[]; color?: string };
  const pages = useMemo(() => {
    const lines: Line[] = [];
    const add = (title: string, color: string, list: NewCustomerRow[], foot?: Line) => {
      lines.push({ kind: "head", text: title, color }, { kind: "cols", cells: HEADS });
      list.forEach((r) => lines.push({ kind: "row", cells: cellsOf(r) }));
      if (foot) lines.push(foot);
    };
    groups.forEach((g) => add(`المندوب: ${g.name}`, repColor(g.id), g.rows, { kind: "sum", cells: [`إجمالي ${g.name} (${g.rows.length} عميل)`, "", "", "", g.packets, g.total] }));
    if (pending.length) add("⏳ مستنيين التأكيد — مش محسوبين في الإجمالي", "#B45309", pending);
    const out: Line[][] = [];
    while (lines.length) {
      let n = Math.min(26, lines.length);
      // عنوان مندوب عمره ما يبقى آخر سطر في الصفحة - a rep's title never ends a page
      while (n < lines.length && n > 1 && (lines[n - 1].kind === "head" || lines[n - 1].kind === "cols")) n--;
      out.push(lines.splice(0, n));
    }
    return out.length ? out : [[]];
  }, [groups, pending]);

  const save = async (kind: "pdf" | "xlsx") => {
    if (busy || !holder.current) return;
    setBusy(true);
    setNote(null);
    try {
      if (kind === "pdf") {
        const shots = await shootPapers(Array.from(holder.current.querySelectorAll<HTMLElement>("[data-page]")), () => {});
        saveBlob(await pdfOf(shots, base), `${base}.pdf`);
      } else saveBlob(await excel(month, groups, pending, packets, total), `${base}.xlsx`);
    } catch (e) {
      console.error("[new-customers] export failed:", e);
      setNote("⚠️ الملف ما اتعملش — جرب تاني");
    } finally {
      setBusy(false);
    }
  };
  const td = "border border-cardBorder px-2 py-2";
  const table = (list: NewCustomerRow[], foot?: Group) => (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] border-collapse text-center text-[15px] text-gray-100" style={{ borderCollapse: "collapse" }}>
        <thead><tr className="bg-white/[0.05] text-gray-300">{HEADS.map((h) => <th key={h} className={td}>{h}</th>)}</tr></thead>
        <tbody>
          {list.map((r) => <tr key={r.id}>{cellsOf(r).map((c, i) => <td key={i} className={`${td} ${i === 0 ? "text-start font-bold" : "font-numbers"} ${i === 5 ? "text-statusGreen" : ""}`} dir={i === 2 ? "ltr" : undefined}>{typeof c === "number" ? num(c) : c}</td>)}</tr>)}
          {foot && <tr className="bg-white/[0.05] font-extrabold"><td colSpan={4} className={`${td} text-start`}>الإجمالي ({foot.rows.length} عميل)</td><td className={`${td} font-numbers`}>{num(foot.packets)}</td><td className={`${td} font-numbers text-statusGreen`}>{num(foot.total)}</td></tr>}
        </tbody>
      </table>
    </div>
  );
  const btn = "h-11 rounded-xl px-4 text-[16px] font-extrabold text-white disabled:opacity-45";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <select aria-label="الشهر" value={month} onChange={(e) => setMonth(e.target.value)} className={selectCls}>
          {months.map((m) => <option key={m} value={m}>{monthText(m)}</option>)}
        </select>
        <select aria-label="المندوب" value={rep} onChange={(e) => setRep(e.target.value)} className={selectCls}>
          <option value="">كل المناديب</option>
          {dashboardConfig.sales.reps.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <button type="button" disabled={busy || !salesOk} onClick={() => save("pdf")} className={`${btn} bg-red-700`}>📄 PDF</button>
        <button type="button" disabled={busy || !salesOk} onClick={() => save("xlsx")} className={`${btn} bg-green-700`}>📊 Excel</button>
        {(busy || note) && <span className="text-[15px] font-bold text-gray-300">{busy ? "بيجهز الملف…" : note}</span>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        <p className="mb-3 text-[15px] text-gray-300">
          <b className="font-numbers">{NEW_CUSTOMERS.perPacket}</b> ج.م للباكت على <b>أول فاتورة</b> بس لكل عميل متأكد ✅ اتسجل من <b className="font-numbers">{dmy(NEW_CUSTOMERS.commissionFrom)}</b> (المرتجع مخصوم)، في شهر الفاتورة. تقرير بس، من غير قيود.
        </p>
        <div className="mb-3 flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-2xl border border-statusGreen/50 bg-statusGreen/10 px-4 py-3">
          <span className="text-[17px] font-bold text-white">إجمالي عمولة {monthText(month)}</span>
          <span className="font-numbers text-[30px] font-extrabold text-statusGreen">{salesOk ? num(total) : "—"} <span className="text-[16px]">ج.م</span></span>
          <span className="text-[15px] text-gray-300"><b className="font-numbers">{num(packets)}</b> باكت · <b className="font-numbers">{groups.reduce((t, g) => t + g.rows.length, 0)}</b> عميل</span>
        </div>
        {groups.length === 0 && <p className="py-6 text-center text-[16px] text-gray-400">{cairoToday() < NEW_CUSTOMERS.commissionFrom ? `العمولة بتبدأ من ${dmy(NEW_CUSTOMERS.commissionFrom)}` : "مفيش عمولات في الشهر ده لسه"}</p>}
        {groups.map((g) => (
          <section key={g.id} className="mb-4 rounded-2xl border bg-card p-3" style={{ borderColor: `${repColor(g.id)}88` }}>
            <h3 className="mb-2 text-[18px] font-extrabold" style={{ color: repColor(g.id) }}>{g.name} — <span className="font-numbers">{num(g.total)}</span> ج.م</h3>
            {table(g.rows, g)}
          </section>
        ))}
        {pending.length > 0 && (
          <section className="mb-4 rounded-2xl border border-dashed border-statusAmber/70 bg-card p-3">
            <h3 className="mb-2 text-[18px] font-extrabold text-statusAmber">⏳ مستنيين التأكيد — مش محسوبين في الإجمالي</h3>
            {table(pending)}
          </section>
        )}
        {waiting > 0 && <p className="text-[14px] text-gray-400">✅ <span className="font-numbers">{waiting}</span> عميل متأكد ولسه مشتراش (العمولة هتظهر في شهر أول فاتورة).</p>}
      </div>
      {/* الورق (للتصدير بس، برّه الشاشة) - the paper (export only, off screen) */}
      <div aria-hidden ref={holder} style={{ position: "fixed", top: 0, left: -20000, width: 794 }}>
        {pages.map((lines, p) => (
          <div key={p} data-page dir="rtl" style={{ width: 794, height: 1123, background: "#fff", color: "#111", padding: 36, fontFamily: "'Cairo Variable', sans-serif", display: "flex", flexDirection: "column" }}>
            <div style={{ borderBottom: "3px solid #FF7A00", paddingBottom: 10, marginBottom: 14 }}>
              <div style={{ fontSize: 24, fontWeight: 800 }}>عمولة العملاء الجدد — {monthText(month)}</div>
              <div style={{ fontSize: 14, color: "#444" }}>مصنع الصفوة · {NEW_CUSTOMERS.perPacket} ج.م للباكت على أول فاتورة لكل عميل متأكد (المرتجع مخصوم)</div>
            </div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, tableLayout: "fixed" }}>
              <colgroup>{[27, 14, 23, 13, 10, 13].map((w, i) => <col key={i} style={{ width: `${w}%` }} />)}</colgroup>
              <tbody>
                {lines.map((l, i) =>
                  l.kind === "head" ? (
                    <tr key={i}><td colSpan={6} style={{ padding: "8px 6px 4px", fontSize: 16, fontWeight: 800, color: l.color }}>{l.text}</td></tr>
                  ) : (
                    <tr key={i} style={{ background: l.kind === "cols" ? "#F3F4F6" : l.kind === "sum" ? "#FFF3E6" : "#fff", fontWeight: l.kind === "row" ? 500 : 800 }}>
                      {l.cells!.map((c, k) => <td key={k} dir={k === 2 && l.kind === "row" ? "ltr" : undefined} style={{ border: "1px solid #9CA3AF", padding: "5px 6px", height: 30, textAlign: k ? "center" : "right", overflow: "hidden", whiteSpace: "nowrap" }}>{typeof c === "number" ? num(c) : c}</td>)}
                    </tr>
                  )
                )}
              </tbody>
            </table>
            {p === pages.length - 1 && <div style={{ marginTop: 16, border: "2px solid #111", padding: "10px 14px", fontSize: 18, fontWeight: 800, display: "flex", justifyContent: "space-between" }}><span>الإجمالي (المتأكدين بس)</span><span>{num(packets)} باكت · {num(total)} ج.م</span></div>}
            <div style={{ marginTop: "auto", fontSize: 12, color: "#666", display: "flex", justifyContent: "space-between" }}><span>اتطبع {dmy(cairoToday())}</span><span>صفحة {p + 1} من {pages.length}</span></div>
          </div>
        ))}
      </div>
    </div>
  );
}

async function excel(month: string, groups: Group[], pending: NewCustomerRow[], packets: number, total: number): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "EL SAFWA";
  const ws = wb.addWorksheet("عمولة العملاء الجدد", { views: [{ rightToLeft: true }], pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  [18, 32, 16, 24, 14, 10, 14].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const add = (cells: (string | number)[], o: { bold?: boolean; bg?: string; size?: number } = {}) => {
    const row = ws.addRow(cells);
    row.eachCell((c) => {
      c.font = { bold: !!o.bold, size: o.size ?? 12 };
      c.alignment = { horizontal: "center", vertical: "middle", readingOrder: "rtl" };
      c.border = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
      if (typeof c.value === "number") c.numFmt = "#,##0.##";
      if (o.bg) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: o.bg } };
    });
    return row;
  };
  const title = add([`عمولة العملاء الجدد — ${monthText(month)}`], { bold: true, size: 16 });
  ws.mergeCells(title.number, 1, title.number, 7);
  add(["المندوب", ...HEADS], { bold: true, bg: "FFFFE0C2" });
  for (const g of groups) {
    g.rows.forEach((r) => add([g.name, ...cellsOf(r)]));
    add([`إجمالي ${g.name}`, `${g.rows.length} عميل`, "", "", "", g.packets, g.total], { bold: true, bg: "FFF3F4F6" });
  }
  add(["الإجمالي", "المتأكدين بس", "", "", "", packets, total], { bold: true, bg: "FFC6EFCE", size: 14 });
  if (pending.length) {
    ws.addRow([]);
    const t = add(["مستنيين التأكيد — مش محسوبين في الإجمالي"], { bold: true, bg: "FFFFEB9C" });
    ws.mergeCells(t.number, 1, t.number, 7);
    pending.forEach((r) => add([r.repName, ...cellsOf(r)]));
  }
  return new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
