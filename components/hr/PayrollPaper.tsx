"use client";

// 💰 ورقة كشف المرتبات: A4 بالعرض، قسم قسم بإجمالي لكل قسم وإجمالي عام في الآخر. القسط والمكافأة سطر صغير تحت رقمهم عشان الصف يتجمع
// The payroll paper: A4 landscape, section by section with a subtotal each and a grand total at the end. An installment or a bonus is a
// small line under its number, so every row adds up
import type { CSSProperties } from "react";
import { formatNumber } from "@/lib/format";
import { paySums, type Payroll, type PayRow, type PaySums } from "@/lib/payroll-types";
import { reportMonth } from "../AttendanceReport";
import { barCell, BODY, cell, headCell, HrSheet, INK, Ltr, slashDate, tableStyle, TONE, totalCell, WIDE, zebra, type Stat } from "../ready-reports/hr-sheet";
import type { ViewerPage } from "./ReportViewer";

export const PAY_HEAD = ["م", "الاسم", "الوظيفة", "المرتب الأساسي", "أيام الحضور", "الغياب", "خصم الغياب", "بدل الجمعة", "خصومات", "سلف", "صافي المرتب", "إضافي الأسبوع ده", "الإجمالي"];
export const PAY_SIGNS = ["مدير المصنع", "المدير العام"];
const COLS = [30, 190, 98, 82, 58, 52, 72, 66, 76, 72, 90, 94, 0];
const RED = "#A11212";
const GREEN = "#0B5E2B";
const ROWS = 21; // أكتر عدد صفوف في الصفحة - the most rows on a page
const HEAD_H = 36;
const MAX_H = 40; // صفحة فيها ناس قليلة متبقاش صفوفها ضخمة - a page of a few people keeps sane rows
export const money = (n: number) => formatNumber(Math.round(n * 100) / 100);
type Line = { bar: string } | { row: PayRow; no: number } | { sub: string; sums: PaySums } | { grand: PaySums };
// أيام أسبوع الإضافي: 26/12 → 31/12 - the overtime week's days
export const weekText = (p: Payroll) => (p.week ? `${slashDate(p.week.start).slice(0, 5)} → ${slashDate(p.week.end).slice(0, 5)}` : null);
// أقل عدد صفحات، والصفوف متقسمة عليهم بالتساوي عشان كل صفحة تتملي - the fewest pages, with the rows shared evenly so every page fills up
export function payrollPages(p: Payroll): Line[][] {
  const fewest = split(p, ROWS);
  for (let rows = Math.ceil(fewest.flat().length / fewest.length); rows < ROWS; rows++) {
    const even = split(p, rows);
    if (even.length === fewest.length) return even;
  }
  return fewest;
}
function split(p: Payroll, max: number): Line[][] {
  const pages: Line[][] = [[]];
  const room = () => max - pages[pages.length - 1].length;
  const put = (x: Line) => pages[pages.length - 1].push(x);
  for (const s of p.sections) {
    // القسم مبيبدأش في آخر الصفحة من غير حد تحته - a section never starts at the foot of a page with nobody under it
    if (room() < 3) pages.push([]);
    put({ bar: s.label });
    s.rows.forEach((row, i) => {
      // الإجمالي بيفضل مع آخر واحد - the subtotal stays with the last person
      if (room() < (i === s.rows.length - 1 ? 2 : 1)) {
        pages.push([]);
        put({ bar: `${s.label} (تابع)` });
      }
      put({ row, no: i + 1 });
    });
    put({ sub: s.label, sums: paySums(s.rows) });
  }
  // الإجمالي العام والسطر اللي تحته - the grand total and the line under it
  if (room() < 2) pages.push([]);
  put({ grand: paySums(p.sections.flatMap((s) => s.rows)) });
  return pages;
}

const Small = ({ children, color }: { children: string; color: string }) => <div style={{ fontSize: 8.5, fontWeight: 800, lineHeight: 1, color }}>{children}</div>;
// تحت الخصومات: القسط، وكام «ربع يوم» جواها - under the deductions: the installment, and how many quarter days are inside
const under = (v: { installments: number; quarters: number }) =>
  v.installments > 0 ? `+ قسط ${money(v.installments)}${v.quarters ? ` · ¼×${v.quarters}` : ""}` : v.quarters === 1 ? "فيها ربع يوم" : `فيها ربع يوم ×${v.quarters}`;
function Cells({ v, style, monthly = true, ot = true }: { v: PaySums; style: (extra?: CSSProperties) => CSSProperties; monthly?: boolean; ot?: boolean }) {
  const n = (x: number, color?: string, sign = "") => <Ltr><span style={{ color: x && color ? color : undefined }}>{x ? `${sign}${money(x)}` : "0"}</span></Ltr>;
  return (
    <>
      <td style={style()}>{n(v.base)}{!monthly && <span style={{ fontSize: 10 }}> / يوم</span>}</td>
      <td style={style()}>{n(v.present, GREEN)}</td>
      <td style={style(monthly && v.absent && ot ? { background: "#F8DADA" } : {})}>{n(v.absent, RED)}</td>
      <td style={style()}>{n(v.absence, RED)}</td>
      <td style={style()}>{n(v.friday, GREEN)}</td>
      <td style={style(v.installments > 0 || v.quarters > 0 ? { fontSize: 11, lineHeight: 1.2 } : {})}>{n(v.cuts, RED)}{(v.installments > 0 || v.quarters > 0) && <Small color={v.installments > 0 ? RED : TONE.quarter.color}>{under(v)}</Small>}</td>
      <td style={style()}>{n(v.advances, RED)}</td>
      <td style={style({ fontWeight: 900, ...(v.bonuses > 0 ? { fontSize: 11, lineHeight: 1.2 } : {}), ...(ot ? { background: TONE.present.background } : {}) })}><Ltr><span style={{ color: v.net < 0 ? RED : undefined }}>{money(v.net)}</span></Ltr>{v.bonuses > 0 && <Small color={GREEN}>{`منه مكافأة ${money(v.bonuses)}`}</Small>}</td>
      <td style={style()}>{n(v.overtime)}</td>
      <td style={style({ fontWeight: 900, ...(ot ? { background: TONE.over.background } : {}) })}><Ltr>{money(v.total)}</Ltr></td>
    </>
  );
}
export function payrollPapers(p: Payroll, logo: string): ViewerPage[] {
  const pages = payrollPages(p);
  const all = paySums(p.sections.flatMap((s) => s.rows));
  const people = p.sections.reduce((n, s) => n + s.rows.length, 0);
  const missing = p.sections.some((s) => s.rows.some((r) => r.kind === "none"));
  const stats: Stat[] = [
    { label: "موظف", value: people, tone: "plain" },
    { label: "خصم الغياب", value: money(all.absence), tone: "absent" },
    { label: "سلف", value: money(all.advances), tone: "half" },
    { label: "صافي المرتبات", value: money(all.net), tone: "present" },
    { label: "إضافي الأسبوع", value: money(all.overtime), tone: "leave" },
    { label: "الإجمالي", value: money(all.total), tone: "over" },
  ];
  const week = weekText(p);
  return pages.map((lines, k) => {
    // الصفوف بتاخد طول الصفحة كله (السطر اللي تحت الجدول في الصفحة الأخيرة ليه مكانه) - the rows take the page's whole height (the last
    // page keeps room for the line under the table)
    const last = k === pages.length - 1;
    const H = Math.min(MAX_H, Math.floor(((BODY.wide.h - HEAD_H - (last ? 40 : 4)) / (lines.length + (last ? 0.35 : 0))) * 10) / 10);
    const big = Math.min(1.6, Math.max(0, (H - 19) * 0.2)); // الخط بيكبر شوية مع الصف - the text grows a little with the row
    const td = (extra: CSSProperties = {}) => cell(H, { fontSize: 12.5 + big, padding: "0 3px", fontWeight: 700, lineHeight: 1.55, ...extra });
    const sub = (extra: CSSProperties = {}) => totalCell(H, { fontSize: 12.5 + big, padding: "0 3px", lineHeight: 1.55, ...extra });
    const grand = (extra: CSSProperties = {}) => headCell(H * 1.35, { fontSize: 13.5, padding: "0 3px", lineHeight: 1, fontWeight: 900, ...extra });
    return {
    key: `p${k + 1}`, ...WIDE,
    paper: (
      <HrSheet size={WIDE} logo={logo} title="كشف المرتبات" sub={`شهر ${reportMonth(p.month)}`} date={<>من <Ltr>{slashDate(`${p.month}-01`)}</Ltr> إلى <Ltr>{slashDate(p.until)}</Ltr></>} stats={stats} page={k + 1} pages={pages.length} signs={PAY_SIGNS}>
        <table style={tableStyle}>
          <colgroup>{COLS.map((w, i) => <col key={i} style={w ? { width: w } : undefined} />)}</colgroup>
          <thead>
            <tr>{PAY_HEAD.map((h) => <th key={h} style={headCell(HEAD_H, { fontSize: 12, padding: "0 2px", whiteSpace: "normal", lineHeight: 1.15 })}>{h === "إضافي الأسبوع ده" ? <span style={{ fontSize: 10.5 }}>{h}</span> : h}{h === "إضافي الأسبوع ده" && week && <div style={{ fontSize: 9, fontWeight: 700, lineHeight: 1.3 }}><Ltr>{week}</Ltr></div>}</th>)}</tr>
          </thead>
          <tbody>
            {lines.map((x, i) => {
              if ("bar" in x) return <tr key={i}><td colSpan={13} style={barCell(H, { fontSize: 14, lineHeight: 1.5 })}>{x.bar}</td></tr>;
              if ("row" in x)
                return (
                  <tr key={i} data-pay-row={x.row.id} style={zebra(x.no + 1)}>
                    <td style={td()}>{x.no}</td>
                    <td style={td({ fontWeight: 800, textAlign: "right", padding: "0 6px", ...(x.row.name.length > 32 ? { fontSize: 9 } : x.row.name.length > 24 ? { fontSize: 10.5 } : {}) })}>{x.row.name}</td>
                    <td style={td(x.row.title.length > 13 ? { fontSize: 9.5 } : { fontSize: 11.5 })}>{x.row.title}</td>
                    {x.row.kind === "none" ? (
                      <>
                        <td colSpan={8} style={td({ ...TONE.half })}>المرتب مش متسجل في السيستم</td>
                        <td style={td()}>{money(x.row.overtime)}</td>
                        <td style={td({ fontWeight: 900 })}>{money(x.row.total)}</td>
                      </>
                    ) : <Cells v={x.row} style={td} monthly={x.row.kind === "monthly"} />}
                  </tr>
                );
              if ("sub" in x) return <tr key={i} data-pay-sub={x.sub}><td colSpan={3} style={sub()}>إجمالي {x.sub}</td><Cells v={x.sums} style={sub} ot={false} /></tr>;
              // أبيض على كحلي - white on navy
              const g = x.grand;
              return (
                <tr key={i} data-pay-grand>
                  <td colSpan={3} style={grand({ fontSize: 15, lineHeight: 1.5 })}>الإجمالي العام</td>
                  {[g.base, g.present, g.absent, g.absence, g.friday, g.cuts, g.advances, g.net, g.overtime, g.total].map((n, j) => (
                    <td key={j} style={grand(j === 7 || j === 9 ? { color: "#FFD58A" } : {})}><Ltr>{money(n)}</Ltr>{j === 5 && (g.installments > 0 || g.quarters > 0) && <Small color="#fff">{under(g)}</Small>}{j === 7 && g.bonuses > 0 && <Small color="#fff">{`منه مكافأة ${money(g.bonuses)}`}</Small>}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {last && (
          <p style={{ margin: "4px 0 0", fontSize: 10.5, fontWeight: 700, lineHeight: 1.4, color: INK.soft }}>
            صافي المرتب = {p.full ? "المرتب الأساسي كامل" : `الأساسي ÷ 30 × ${p.days} يوم لحد دلوقتي`} − الغياب (اليوم = الأساسي ÷ 30) − الخصومات − الأقساط − السلف + بدل الجمعة + المكافآت · المتعيّن في نص الشهر: من يوم تعيينه · الإجمالي = الصافي + إضافي الأسبوع ده بس (اللي قبله اتقبض كاش) · عامل اليومية: أيام الحضور × اليومية{missing ? " · «مش متسجل» = مالوش مرتب في السيستم" : ""}
            {p.live ? " · النهارده محسوب: اللي لسه مبصمش بيتحسب غايب لحد ما يبصم" : ""}
          </p>
        )}
      </HrSheet>
    ),
    };
  });
}
