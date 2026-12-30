"use client";

// 📅 شاشة «حضور وغياب الشهر»: الموظفين بالأقسام × أيام الشهر، بمجاميع لكل موظف ولكل يوم. طباعة (A4 بالعرض) + Excel
// The month's attendance: employees by section × the month's days, totals per employee and per day. Print (A4 landscape) + Excel
import { Fragment, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";
import { X } from "lucide-react";
import { dayTotals, letterOf, type HrMonth, type HrMonthCell, type HrMonthPerson } from "@/lib/hr-month-types";
import { btn, btnMain, btnPlain, errorText, field, getJson } from "../control/ui";
import MonthPicker from "../customers/MonthPicker";
import { cairoToday, shiftDay } from "../DatePick";
import { saveBlob } from "../ExportPreview";
import { printShots, sheetWriter, shootPapers } from "../ready-reports/export";

const MARK: Record<HrMonthCell, string> = { p: "✅", h: "½", a: "❌", o: "—", "": "" };
const TITLE: Record<HrMonthCell, string> = { p: "حضر", h: "نص يوم", a: "غاب", o: "إجازة / جمعة", "": "" };
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const nameOf = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const sum = (list: HrMonthPerson[], k: "present" | "absent") => list.reduce((s, p) => s + p[k], 0);

// الأيام المختارة من شهر أو شهرين: نفس الشبكة، والمجاميع بتاعة الأيام دي بس - the chosen days of one or two months: the same grid, totals of
// those days only
function daysOf(months: HrMonth[], from: string, to: string): HrMonth {
  const keep = months.map((m) => m.days.map((d, i) => ({ d, i })).filter((x) => x.d >= from && x.d <= to));
  const width = keep.map((k) => k.length);
  const sections = new Map<string, Map<string, HrMonthPerson>>();
  months.forEach((m, n) => {
    const before = width.slice(0, n).reduce((s, x) => s + x, 0);
    const after = width.slice(n + 1).reduce((s, x) => s + x, 0);
    for (const s of m.sections) {
      const people = sections.get(s.label) ?? new Map<string, HrMonthPerson>();
      sections.set(s.label, people);
      for (const p of s.people) {
        const cells = keep[n].map((x) => p.cells[x.i]);
        const had = people.get(p.id);
        people.set(p.id, { ...p, cells: had ? [...had.cells.slice(0, before), ...cells, ...had.cells.slice(before + cells.length)] : [...Array<HrMonthCell>(before).fill(""), ...cells, ...Array<HrMonthCell>(after).fill("")] });
      }
    }
  });
  const count = (p: HrMonthPerson) => ({ ...p, present: p.cells.reduce((s, c) => s + (c === "p" ? 1 : c === "h" ? 0.5 : 0), 0), absent: p.cells.filter((c) => c === "a").length });
  return {
    month: from.slice(0, 7), today: months[0].today, start: months[0].start, days: keep.flatMap((k) => k.map((x) => x.d)),
    sections: Array.from(sections, ([label, people]) => ({ label, people: Array.from(people.values()).filter((p) => p.cells.some(Boolean)).map(count) })).filter((s) => s.people.length),
  };
}
const endOf = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
const dmy = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}/${d.slice(0, 4)}`;
// شهر كامل باسمه، وغير كده من / إلى - a whole month by its name, otherwise from / to
const whole = (from: string, to: string) => from !== to && from.endsWith("-01") && from.slice(0, 7) === to.slice(0, 7) && (to === endOf(to.slice(0, 7)) || to === cairoToday());
const periodName = (from: string, to: string) => (whole(from, to) ? `شهر ${nameOf(from.slice(0, 7))}` : from === to ? `يوم ${dmy(from)}` : `من ${dmy(from)} إلى ${dmy(to)}`);

export default function MonthSheet({ from, to, onClose }: { from: string; to: string; onClose: () => void }) {
  const [range, setRange] = useState({ from, to });
  const month = range.from.slice(0, 7);
  const setMonth = (m: string) => setRange({ from: `${m}-01`, to: endOf(m) });
  const file = `حضور-وغياب-${whole(range.from, range.to) ? month : range.from === range.to ? range.from : `${range.from}-${range.to}`}`;
  const title = periodName(range.from, range.to);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [papers, setPapers] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const months: string[] = [];
  for (let m = month; m <= range.to.slice(0, 7); m = shiftDay(endOf(m), 1).slice(0, 7)) months.push(m);
  const { data, error, isValidating, mutate } = useSWR<HrMonth[]>(["hr-month", ...months], () => Promise.all(months.map((m) => getJson<HrMonth>(`/api/hr-reports?kind=month&month=${m}`))), { revalidateOnFocus: false });
  const ready = useMemo(() => (data ? daysOf(data, range.from, range.to) : null), [data, range]);
  const sections = useMemo(() => {
    const words = q.trim().split(/\s+/).filter(Boolean);
    return (ready?.sections ?? []).map((s) => ({ ...s, people: s.people.filter((p) => words.every((w) => p.name.includes(w) || p.code === w)) })).filter((s) => s.people.length);
  }, [ready, q]);
  const everyone = sections.flatMap((s) => s.people);
  const run = async (what: string, work: () => Promise<void>) => {
    setBusy(what);
    setNote(null);
    try {
      await work();
    } catch (e) {
      console.error("[hr-month] export failed:", e);
      setNote("⚠️ الملف ما اتعملش — جرب تاني");
    } finally {
      setBusy(null);
      setPapers(false);
    }
  };
  const print = () =>
    run("بيجهز الورق…", async () => {
      setPapers(true);
      await new Promise((r) => setTimeout(r, 120)); // الورق بيترسم الأول - the papers render first
      const nodes = Array.from(holder.current?.querySelectorAll<HTMLElement>("[data-month-paper]") ?? []);
      await printShots(await shootPapers(nodes, (i) => setBusy(`صفحة ${i} من ${nodes.length}…`)), file);
    });
  const excel = () => run("بيجهز الإكسيل…", async () => saveBlob(await workbook(ready!, sections, title), `${file}.xlsx`));
  const th = "sticky top-0 z-20 border-b border-cardBorder bg-card px-1 py-1.5 text-center font-bold text-gray-300";
  const total = "border-t border-cardBorder bg-background px-1 py-1 text-center font-numbers font-bold";
  return createPortal(
    <div data-hr-month className="m-keep fixed inset-0 below-hdr z-[95] flex flex-col bg-[#05070c]" dir="rtl" role="dialog" aria-modal="true" aria-label="حضور وغياب الشهر">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-cardBorder bg-card px-3 py-2">
        <h3 className="min-w-0 flex-1 text-[20px] font-extrabold text-white max-[639px]:basis-[calc(100%-60px)] max-[639px]:text-[17px]">📅 حضور وغياب {title}</h3>
        <MonthPicker className="max-[639px]:order-2" value={month} onChange={setMonth} loading={isValidating && !ready} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 موظف…" aria-label="بحث عن موظف" className={`${field} w-[170px] max-[639px]:order-2 max-[639px]:w-0 max-[639px]:flex-1`} />
        <button type="button" disabled={!ready || !!busy} onClick={print} className={`${btnMain} max-[639px]:order-3 max-[639px]:flex-1`}>🖨️ طباعة</button>
        <button type="button" disabled={!ready || !!busy} onClick={excel} className={`${btn} border-green-600 bg-green-700 text-white hover:bg-green-600 max-[639px]:order-3 max-[639px]:flex-1`}>📊 Excel</button>
        <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white max-[639px]:order-1"><X className="h-5 w-5" /></button>
      </div>
      <p className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-[14px] font-bold text-gray-300">
        <span>✅ حضر</span><span>½ نص يوم</span><span>❌ غاب</span><span>— إجازة / جمعة</span>
        {ready && <span className="ms-auto text-white"><span className="font-numbers">{everyone.length}</span> موظف · حضور <span className="font-numbers text-statusGreen">{sum(everyone, "present")}</span> · غياب <span className="font-numbers text-statusRed">{sum(everyone, "absent")}</span></span>}
        {(busy || note) && <span role="status" className="basis-full text-brandOrange">{busy ?? note}</span>}
      </p>
      {ready && ready.days[0] < ready.start && <p className="px-4 pb-2 text-[13px] text-statusAmber">البصمة متسجلة من <span className="font-numbers">{ready.start.split("-").reverse().join("/")}</span>، والأيام اللي قبلها فاضية</p>}
      <div className="min-h-0 flex-1 overflow-auto px-3 pb-4 max-[639px]:px-0">
        {!ready ? (
          error ? (
            <div className="grid place-items-center gap-3 py-16 text-center text-[17px] font-bold text-statusRed">{errorText(error)}<button type="button" onClick={() => void mutate()} className={btnPlain}>🔄 جرب تاني</button></div>
          ) : (
            <div className="flex flex-col gap-2 pt-2" role="status" aria-label="جاري التحميل">{Array.from({ length: 12 }, (_, i) => <span key={i} className="h-9 animate-pulse rounded-lg bg-white/[0.06]" />)}</div>
          )
        ) : (
          <table className="w-full border-separate border-spacing-0 text-[13px] text-gray-100">
            <thead>
              <tr>
                <th className={`${th} !z-30 min-w-[170px] max-[639px]:min-w-[118px] !text-start`} style={{ insetInlineStart: 0 }}>الاسم</th>
                {ready.days.map((d) => <th key={d} className={`${th} min-w-[29px] ${d === ready.today ? "!text-brandOrange" : ""}`}><span className="block font-numbers text-[14px]">{Number(d.slice(8))}</span><span className="block text-[11px] font-normal text-gray-500">{letterOf(d)}</span></th>)}
                <th className={`${th} min-w-[48px] !text-statusGreen`}>حضور</th>
                <th className={`${th} min-w-[44px] !text-statusRed`}>غياب</th>
              </tr>
            </thead>
            <tbody>
              {sections.map((s) => (
                <Fragment key={s.label}>
                  <tr><td colSpan={ready.days.length + 3} className="bg-brandOrange/10 px-2 py-1.5 text-[15px] font-extrabold text-brandOrange"><span className="sticky right-2">{s.label} <span className="font-numbers text-gray-300">({s.people.length})</span></span></td></tr>
                  {s.people.map((p) => (
                    <tr key={p.id} data-month-person className="hover:bg-white/[0.04]">
                      <td className="sticky right-0 z-10 border-b border-cardBorder/50 bg-[#0b0f18] px-2 py-1 font-bold max-[639px]:text-[12px]">{p.name}{p.code && <span className="ms-1.5 font-numbers text-[11px] font-normal text-gray-500">{p.code}</span>}</td>
                      {p.cells.map((c, i) => <td key={i} title={TITLE[c] && `${Number(ready.days[i].slice(8))}: ${TITLE[c]}`} className={`border-b border-cardBorder/50 text-center text-[13px] ${c === "a" ? "bg-statusRed/10" : c === "h" ? "font-bold text-amber-300" : c === "o" ? "text-gray-600" : ""}`}>{MARK[c]}</td>)}
                      <td className="border-b border-cardBorder/50 text-center font-numbers text-[15px] font-bold text-statusGreen">{p.present}</td>
                      <td className="border-b border-cardBorder/50 text-center font-numbers text-[15px] font-bold text-statusRed">{p.absent}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
            <tfoot>
              {(["present", "absent"] as const).map((k) => (
                <tr key={k} data-month-total={k}>
                  <td className={`${total} sticky right-0 z-10 !text-start !font-sans ${k === "present" ? "text-statusGreen" : "text-statusRed"}`}>{k === "present" ? "حضور اليوم" : "غياب اليوم"}</td>
                  {ready.days.map((d, i) => <td key={d} className={`${total} ${k === "present" ? "text-statusGreen" : "text-statusRed"}`}>{dayTotals(everyone, i)[k] || ""}</td>)}
                  <td className={`${total} text-white`} colSpan={2}>{sum(everyone, k)}</td>
                </tr>
              ))}
            </tfoot>
          </table>
        )}
      </div>
      {papers && ready && <div ref={holder} aria-hidden style={{ position: "fixed", left: -20000, top: 0 }}><Papers m={ready} sections={sections} title={title} /></div>}
    </div>,
    document.body
  );
}

// 🖨️ ورق A4 بالعرض: 30 سطر في الصفحة، والقسم بيكمّل بعنوانه - A4 landscape: 30 rows a page, a section continues under its title
const ROWS = 30;
type Row = { section: string } | { person: HrMonthPerson; n: number };
function Papers({ m, sections, title }: { title: string; m: HrMonth; sections: HrMonth["sections"] }) {
  const everyone = sections.flatMap((s) => s.people);
  const pages: Row[][] = [[]];
  for (const s of sections)
    s.people.forEach((person, i) => {
      if (pages[pages.length - 1].length >= ROWS - (i ? 0 : 1)) pages.push([]);
      const page = pages[pages.length - 1];
      if (i === 0 || !page.length) page.push({ section: s.label });
      page.push({ person, n: i + 1 });
    });
  const cell = { border: "1px solid #94a3b8", textAlign: "center" as const, padding: "1px 0", fontSize: 11, height: 20 };
  const ink: Record<HrMonthCell, string> = { p: "#15803d", h: "#b45309", a: "#dc2626", o: "#94a3b8", "": "#000" };
  const sign: Record<HrMonthCell, string> = { p: "✓", h: "½", a: "✗", o: "—", "": "" };
  return pages.map((rows, i) => (
    <div key={i} data-month-paper dir="rtl" style={{ width: 1123, height: 794, background: "#fff", color: "#111", padding: "22px 24px 0", fontFamily: "Cairo, sans-serif", boxSizing: "border-box" }}>
      <div style={{ display: "flex", alignItems: "baseline", marginBottom: 8 }}>
        <b style={{ fontSize: 20, flex: 1 }}>حضور وغياب {title}</b>
        <span style={{ fontSize: 12 }}>✓ حضر · ½ نص يوم · ✗ غاب · — إجازة / جمعة</span>
        <span style={{ fontSize: 12, marginInlineStart: 20 }}>صفحة {i + 1} من {pages.length}</span>
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
        <colgroup><col style={{ width: 24 }} /><col style={{ width: 176 }} />{m.days.map((d) => <col key={d} />)}<col style={{ width: 38 }} /><col style={{ width: 34 }} /></colgroup>
        <thead>
          <tr style={{ background: "#1f2937", color: "#fff" }}>
            <th style={cell}>م</th><th style={cell}>الاسم</th>
            {m.days.map((d) => <th key={d} style={{ ...cell, fontSize: 10, lineHeight: 1.15 }}>{Number(d.slice(8))}<br />{letterOf(d)}</th>)}
            <th style={cell}>حضور</th><th style={cell}>غياب</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, k) =>
            "section" in r ? (
              <tr key={k}><td colSpan={m.days.length + 4} style={{ ...cell, textAlign: "right", padding: "1px 8px", background: "#ffedd5", fontWeight: 800, fontSize: 12 }}>{r.section}</td></tr>
            ) : (
              <tr key={k}>
                <td style={cell}>{r.n}</td>
                <td style={{ ...cell, textAlign: "right", padding: "1px 6px", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden" }}>{r.person.name}</td>
                {r.person.cells.map((c, j) => <td key={j} style={{ ...cell, color: ink[c], fontWeight: 800, background: c === "a" ? "#fee2e2" : undefined }}>{sign[c]}</td>)}
                <td style={{ ...cell, fontWeight: 800 }}>{r.person.present}</td><td style={{ ...cell, fontWeight: 800, color: "#dc2626" }}>{r.person.absent}</td>
              </tr>
            )
          )}
          {i === pages.length - 1 && (["present", "absent"] as const).map((k) => (
            <tr key={k} style={{ background: "#f1f5f9", fontWeight: 800 }}>
              <td colSpan={2} style={cell}>{k === "present" ? "حضور اليوم" : "غياب اليوم"}</td>
              {m.days.map((d, j) => <td key={d} style={cell}>{dayTotals(everyone, j)[k] || ""}</td>)}
              <td colSpan={2} style={cell}>{sum(everyone, k)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ));
}

async function workbook(m: HrMonth, sections: HrMonth["sections"], title: string): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "EL SAFWA";
  const ws = wb.addWorksheet(`حضور ${m.month}`, { views: [{ rightToLeft: true, state: "frozen", xSplit: 3, ySplit: 2 }], pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:2" } });
  const put = sheetWriter(ws);
  const last = m.days.length + 5;
  [5, 28, 8, ...m.days.map(() => 4.2), 8, 8].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  put(1, 1, `حضور وغياب ${title}`, { size: 16, bg: "#FFEDD5" }, [1, last]);
  const head = { bg: "#1F2937", color: "#FFFFFF", size: 11 };
  ["م", "الاسم", "الكود", ...m.days.map((d) => `${Number(d.slice(8))}\n${letterOf(d)}`), "حضور", "غياب"].forEach((t, i) => put(2, i + 1, t, head));
  ws.getRow(2).height = 32;
  let r = 3;
  const sign: Record<HrMonthCell, string> = { p: "✓", h: "½", a: "✗", o: "—", "": "" };
  const color: Record<HrMonthCell, string> = { p: "#15803D", h: "#B45309", a: "#DC2626", o: "#94A3B8", "": "#000000" };
  for (const s of sections) {
    put(r, 1, s.label, { bg: "#FED7AA", size: 13 }, [r, last]);
    r++;
    s.people.forEach((p, n) => {
      put(r, 1, n + 1, { size: 11 });
      put(r, 2, p.name, { size: 12 });
      put(r, 3, p.code && /^\d+$/.test(p.code) ? Number(p.code) : p.code, { size: 11 });
      p.cells.forEach((c, i) => put(r, i + 4, sign[c], { size: 12, color: color[c], bg: c === "a" ? "#FEE2E2" : undefined }));
      put(r, last - 1, p.present, { size: 12, color: "#15803D" });
      put(r, last, p.absent, { size: 12, color: "#DC2626" });
      r++;
    });
  }
  const everyone = sections.flatMap((s) => s.people);
  for (const k of ["present", "absent"] as const) {
    put(r, 1, k === "present" ? "حضور اليوم" : "غياب اليوم", { bg: "#F1F5F9", size: 12 }, [r, 3]);
    m.days.forEach((_, i) => put(r, i + 4, dayTotals(everyone, i)[k], { bg: "#F1F5F9", size: 11 }));
    put(r, last - 1, sum(everyone, k), { bg: "#F1F5F9", size: 12 }, [r, last]);
    r++;
  }
  return new Blob([(await wb.xlsx.writeBuffer()) as ArrayBuffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
