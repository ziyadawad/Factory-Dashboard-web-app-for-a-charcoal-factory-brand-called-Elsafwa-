"use client";

// 👥 ورق تقارير الـ HR بنفس شكل الورق اللي بيتكتب باليد (الجداول، الأشرطة وألوانها، الأعمدة، التوقيعات). ستايل inline كله عشان
// التصدير، ومقاس A4 ثابت: بالطول 794×1123، وشبكة الشهر بالعرض 1123×794
// The HR reports' papers in the hand-kept sheets' look (tables, bands and colours, columns, signatures). All inline styles for the
// export, on a fixed A4: portrait 794×1123, and the month grid in landscape 1123×794
import type { CSSProperties, ReactNode } from "react";
import { statusText, LEAVE_BLUE, PAPER_YELLOW, type HrAttendance, type HrModel, type HrReportId } from "@/lib/hr-daily-types";
import { dayTotals, letterOf, type HrMonth, type HrMonthCell, type HrMonthPerson } from "@/lib/hr-month-types";
import { weekDay } from "@/lib/ready-reports-types";

export const TALL = { w: 794, h: 1123 };
export const WIDE = { w: 1123, h: 794 };
const FONT = "'Cairo Variable', 'Cairo Numbers', Arial, sans-serif";
const LINE = "1.6px solid #1a1a1a";
const FRAME = "2.4px solid #1a1a1a";
const TABLE_COLOR = { production: "#8E8B5E", packing: "#A9C4EC", saw: "#8DB1E6" } as const;
const TOTAL_LILAC = "#D9D0DA";
const RED = "#B01E28";
const PIE = ["#1F4FB0", "#9E1F3B", "#7DB02F", "#5B2A91", "#2E93BC", "#EE7D26", "#7C8BD9", "#8C564B", "#C2508F", "#5B7083", "#A89A2C", "#3F7F4F"];
const slashDate = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
const Ltr = ({ children }: { children: ReactNode }) => <span dir="ltr" style={{ unicodeBidi: "isolate", whiteSpace: "nowrap" }}>{children}</span>;

function Page({ size, children, style }: { size: typeof TALL; children: ReactNode; style?: CSSProperties }) {
  return (
    <div dir="rtl" lang="ar" style={{ position: "relative", width: size.w, height: size.h, overflow: "hidden", boxSizing: "border-box", background: "#fff", color: "#000", fontFamily: FONT, fontSize: 15, fontWeight: 500, lineHeight: 1.2, letterSpacing: 0, textAlign: "center", ...style }}>
      {children}
    </div>
  );
}
// اللوجو في أول كل ورقة - the logo heads every page
const Brand = ({ logo }: { logo: string }) => (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 72, marginBottom: 8 }}>
    <div style={{ textAlign: "right", lineHeight: 1.5 }}>
      <div style={{ fontWeight: 800, fontSize: 16 }}>مصنع الصفوة لإنتاج الفحم النباتي</div>
      <div style={{ fontWeight: 600, fontSize: 13, color: "#444" }}>إدارة الموارد البشرية</div>
    </div>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={logo} alt="" width={44} height={72} style={{ width: 44, height: 72, objectFit: "contain" }} />
  </div>
);
// أماكن التلات توقيعات - the three signature places
const Signs = ({ bottom = 34, side = 40 }: { bottom?: number; side?: number }) => (
  <div data-signs style={{ position: "absolute", bottom, left: side, right: side, display: "flex", justifyContent: "space-between" }}>
    {[0, 1, 2].map((i) => <div key={i} style={{ width: 170, borderBottom: "1.5px dotted #555", height: 34 }} />)}
  </div>
);

// ===== ① ② الحضور والغياب - attendance =====
const ATT_COLS = [36, 212, 108, 110, 76, 76, 96];
function Attendance({ id, day, m, logo }: { id: "h1" | "h2"; day: string; m: HrAttendance; logo: string }) {
  // كل الأسامي في صفحة واحدة مهما زادت: ارتفاع الصف من عددهم - every name fits one page: the row height follows their count
  const count = 2 + m.sections.reduce((n, s) => n + s.rows.length + 1, 0);
  const row = Math.min(id === "h1" ? 25 : 34, (TALL.h - 26 - 80 - 96) / count);
  const font = Math.min(15.5, row * 0.6);
  const td = (extra: CSSProperties = {}): CSSProperties => ({ border: LINE, height: row, padding: "0 3px", fontSize: font, lineHeight: 1, overflow: "hidden", whiteSpace: "nowrap", ...extra });
  const yellow = { background: PAPER_YELLOW, fontWeight: 700 };
  return (
    <Page size={TALL} style={{ padding: "26px 40px 0" }}>
      <Brand logo={logo} />
      <table style={{ width: 714, borderCollapse: "collapse", tableLayout: "fixed", border: FRAME }}>
        <colgroup>{ATT_COLS.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
        <tbody>
          <tr>
            <td colSpan={3} style={td({ fontSize: Math.min(font, 13.5), fontWeight: 700 })}>تقرير الحضور والغياب عن اليوم {weekDay(day)} ({id === "h1" ? "مصنع الانتاج" : "مصنع التعبئة"})</td>
            <td colSpan={4} style={td({ fontWeight: 800, fontSize: font * 1.1 })}><Ltr>{slashDate(day)}</Ltr></td>
          </tr>
          {m.sections.map((s, i) => [
            <tr key={`${s.def.id}-band`}>
              <td colSpan={7} style={td({ background: s.def.color, color: s.def.text ?? "#000", fontSize: font * 1.05, fontWeight: 700 })}>{s.def.band}</td>
            </tr>,
            i === 0 && (
              <tr key="head">
                {["م", "الاسم", "المسمى الوظيفي", "حضور / غياب", "حضور", "انصراف", "اضافي"].map((h, k) => <td key={k} style={td({ fontWeight: 700, fontSize: Math.min(12.3, font * 0.94) })}>{h}</td>)}
              </tr>
            ),
            ...s.rows.map((r) => (
              <tr key={`${s.def.id}-${r.key}`} data-hr-row={r.name || undefined}>
                <td style={td({ fontWeight: 700 })}>{r.no}</td>
                <td style={td({ fontWeight: 600, ...(r.name.length > 25 ? { fontSize: font * 0.86 } : {}) })}>{r.name}</td>
                <td style={td(r.title.length > 13 ? { fontSize: font * 0.8 } : {})}>{r.title}</td>
                <td style={td(r.status === "leave" ? (s.def.yellow ? yellow : { background: LEAVE_BLUE, fontWeight: 700 }) : {})}>
                  {statusText(r)}
                  {r.mark && <sup title={r.mark.reason} style={{ fontSize: 10, lineHeight: 0, color: "#7030A0", fontWeight: 700, marginInlineStart: 2 }}>✎</sup>}
                </td>
                <td style={td({ fontWeight: 700 })}>{r.in && <Ltr>{r.in}</Ltr>}</td>
                <td style={td({ fontWeight: 700 })}>{r.out && <Ltr>{r.out}</Ltr>}</td>
                <td style={td(r.hours ? yellow : {})}>{r.hours ? `${r.hours} ساعه` : ""}</td>
              </tr>
            )),
          ])}
        </tbody>
      </table>
      <Signs />
    </Page>
  );
}

// ===== ③ يومية عمال اليومية - the daily workers =====
const DAILY_COLS = [40, 226, 106, 114, 114, 114];
const DAILY_HEAD = ["م", "الاسم", "المصنع", "اليومية الجديدة", "مكان العمل", "ملاحظات"];
const SAW_HEAD = ["م", "الاسم", "مكان العمل", "اليومية", "الحاله", "ملاحظات"];
function Daily({ day, m, logo }: { day: string; m: HrModel["h3"]; logo: string }) {
  const count = m.tables.reduce((n, t) => n + t.rows.length, 0);
  const row = Math.min(36, (TALL.h - 26 - 80 - 440 - 80) / count);
  const td = (extra: CSSProperties = {}): CSSProperties => ({ border: LINE, height: row, padding: "0 4px", fontSize: Math.min(14.5, row * 0.5), lineHeight: 1.15, overflow: "hidden", ...extra });
  const bar: CSSProperties = { height: 38, fontSize: 17, fontWeight: 700 };
  return (
    <Page size={TALL} style={{ padding: "26px 40px 0" }}>
      <Brand logo={logo} />
      {m.tables.map((t) => (
        <table key={t.id} style={{ width: 714, borderCollapse: "collapse", tableLayout: "fixed", border: FRAME, marginBottom: 20 }}>
          <colgroup>{DAILY_COLS.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
          <tbody>
            {t.id === "production" && <tr><td colSpan={6} style={td({ ...bar, fontWeight: 800 })}>يومية عمال اليوميه {weekDay(day)} <Ltr>{slashDate(day)}</Ltr></td></tr>}
            <tr><td colSpan={6} style={td({ ...bar, background: TABLE_COLOR[t.id] })}>{t.id === "production" ? "مصنع الانتاج" : t.id === "packing" ? "مصنع التعبئة" : "المنشار"}</td></tr>
            {/* جدول التعبئة على الورق من غير صف عناوين - the packing table has no header row on the paper */}
            {t.id !== "packing" && <tr>{(t.id === "saw" ? SAW_HEAD : DAILY_HEAD).map((h, i) => <td key={i} style={td({ height: 32, fontSize: 13.5, fontWeight: 700, background: t.id === "saw" ? TABLE_COLOR.saw : undefined })}>{h}</td>)}</tr>}
            {t.rows.map((r) => (
              <tr key={r.no}>
                <td style={td({ fontWeight: 700 })}>{r.no}</td>
                <td style={td({ fontWeight: 600 })}>{r.name}</td>
                {(t.id === "saw" ? [r.work || r.place, r.amount, r.status, r.notes] : [r.place, r.amount, r.work, r.notes]).map((v, i) => <td key={i} style={td(v.length > 16 ? { fontSize: 12 } : {})}>{v}</td>)}
              </tr>
            ))}
            <tr>
              <td colSpan={3} style={td({ ...bar, background: TOTAL_LILAC })}>الاجمالي</td>
              <td colSpan={3} style={td({ ...bar, fontWeight: 800 })}>{t.total}</td>
            </tr>
            {t.id === "saw" && (
              <tr>
                <td colSpan={3} style={td({ ...bar, fontSize: 15, background: TOTAL_LILAC })}>اجمالي اليوميات للمصنعين + المنشار</td>
                <td colSpan={3} style={td({ ...bar, fontSize: 22, fontWeight: 800 })}>{m.total}</td>
              </tr>
            )}
          </tbody>
        </table>
      ))}
      <Signs bottom={24} />
    </Page>
  );
}

// ===== ④ إضافي العمال - overtime =====
function OverPie({ list, h }: { list: { name: string; v: number }[]; h: number }) {
  const w = 714;
  const r = h / 2 - 34;
  const [cx, cy] = [w / 2, h / 2];
  const total = list.reduce((s, x) => s + x.v, 0);
  let a = -Math.PI / 2;
  const all = list.map((x, i) => {
    const from = a;
    a += (x.v / total) * Math.PI * 2;
    return { ...x, i, from, to: a, mid: (from + a) / 2, color: PIE[i % PIE.length] };
  });
  const TEXT = 13;
  // الاسم جوه القطعة لو كبيرة، وإلا برّه على ناحيته من غير ما يركب على اللي جنبه - inside a big slice, else beside it on its own side,
  // never over its neighbour
  const size = (s: (typeof all)[number]) => Math.min(178, Math.max(s.name.length * 7 + 16, 60));
  const inside = (s: (typeof all)[number]) => list.length === 1 || (s.to - s.from > 0.95 && size(s) < r * 1.1);
  const outer = all.filter((s) => !inside(s)).map((s) => ({ ...s, right: Math.cos(s.mid) >= 0, y: cy + Math.sin(s.mid) * (r + 24) }));
  for (const right of [true, false]) {
    const side = outer.filter((s) => s.right === right).sort((x, y) => x.y - y.y);
    side.forEach((s, i) => (s.y = Math.max(20, s.y, i ? side[i - 1].y + 40 : 0)));
    for (let i = side.length - 1; i >= 0; i--) side[i].y = Math.min(side[i].y, i === side.length - 1 ? h - 20 : side[i + 1].y - 40);
  }
  const label = (s: (typeof all)[number], x: number, y: number) => (
    <g key={s.i}>
      <rect x={x - size(s) / 2} y={y - 18} width={size(s)} height={36} fill="#1c1c1c" fillOpacity={0.92} />
      <text x={x} y={y - 3} textAnchor="middle" direction="rtl" fontSize={TEXT} fontWeight={700} fill="#fff">{s.name},</text>
      <text x={x} y={y + 13} textAnchor="middle" fontSize={TEXT} fontWeight={800} fill="#fff">{s.v}</text>
    </g>
  );
  const p = (k: number, rr: number) => `${cx + Math.cos(k) * rr},${cy + Math.sin(k) * rr}`;
  return (
    <svg data-chart="h4-pie" width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: "block", direction: "ltr", fontFamily: FONT }}>
      <defs>
        <radialGradient id="h4-shine" cx="50%" cy="45%" r="55%">
          <stop offset="0.86" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.93" stopColor="#fff" stopOpacity="0.22" />
          <stop offset="1" stopColor="#000" stopOpacity="0.3" />
        </radialGradient>
      </defs>
      {all.map((s) => (list.length === 1 ? <circle key={s.i} cx={cx} cy={cy} r={r} fill={s.color} /> : <path key={s.i} d={`M${cx},${cy} L${p(s.from, r)} A${r},${r} 0 ${s.to - s.from > Math.PI ? 1 : 0} 1 ${p(s.to, r)} Z`} fill={s.color} stroke="#fff" strokeWidth={3} />))}
      <circle cx={cx} cy={cy} r={r} fill="url(#h4-shine)" />
      {all.filter(inside).map((s) => label(s, list.length === 1 ? cx : cx + Math.cos(s.mid) * r * 0.58, list.length === 1 ? cy : cy + Math.sin(s.mid) * r * 0.58))}
      {outer.map((s) => {
        // بعيد عن الدايرة عند ارتفاعه هو - clear of the circle at its own height
        const edge = Math.sqrt(Math.max(0, r * r - Math.max(0, Math.abs(s.y - cy) - 18) ** 2));
        return label(s, cx + (s.right ? 1 : -1) * (Math.max(edge, r * 0.35) + 14 + size(s) / 2), s.y);
      })}
    </svg>
  );
}
const Flame = () => (
  <svg width={52} height={52} viewBox="0 0 34 36" style={{ display: "block" }}>
    <path d="M17 1 C20 9 27 13 26 22 C25 28 21 30 17 30 C12 30 8 27 8 21 C8 15 15 11 17 1 Z" fill="#F0B024" />
    <path d="M17 11 C19 16 22 18 21.5 23 C21 27 19 28 17 28 C14 28 12.5 26 12.5 22.5 C12.5 18 16 17 17 11 Z" fill="#D4371C" />
    <path d="M5 28 L29 34 M29 28 L5 34" stroke="#7A3B1D" strokeWidth={3.6} strokeLinecap="round" />
  </svg>
);
const OVER_COLS = [38, 168, 96, 78, 72, 80, 182];
const OVER_HEAD = ["م", "اسم العامل", "الوظيفة", "ساعات الاضافى", "سعر الساعه", "الاجمالى", "الاعمال المكلف بها"];
function Overtime({ day, m, logo }: { day: string; m: HrModel["h4"]; logo: string }) {
  const rows = Math.max(7, m.rows.length);
  const row = Math.min(38, 430 / rows);
  const font = Math.min(14.5, row * 0.5);
  const pie = Math.min(300, TALL.h - 26 - 182 - 48 - rows * (row + 3) - 210);
  const td = (extra: CSSProperties = {}): CSSProperties => ({ border: "4px double #1a1a1a", height: row, padding: "0 4px", fontSize: font, fontWeight: 600, overflow: "hidden", lineHeight: 1.1, ...extra });
  const red = { color: RED, fontWeight: 700 };
  return (
    <Page size={TALL} style={{ padding: "26px 40px 0" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", height: 182 }}>
        <div style={{ width: 218 }}>
          <div style={{ background: "#CFCFCF", border: "1px solid #A6A6A6", borderRadius: 14, padding: "4px 8px", fontWeight: 700, fontSize: 13, lineHeight: 1.45 }}>
            مصنع الصفوه<br />ادارة الانتاج والتشغيل<br />قسم<br />الموارد البشريه<br />مصنع الانتاج – مصنع التعبئه
          </div>
          <div style={{ background: "#BFBFBF", fontWeight: 700, fontSize: 12.5, margin: "7px 0 2px", padding: "1px 0" }}>مصنع الانتاج</div>
          {[["اليوم", `( ${weekDay(day)} )`], ["الموافق", slashDate(day)]].map(([k, v], i) => (
            <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "0 4px 1px", fontWeight: 700, fontSize: 13, borderBottom: i ? undefined : "1.8px solid #000" }}>
              <span>{k}</span>
              <span style={{ width: 150 }}>{i ? <Ltr>{v}</Ltr> : v}</span>
            </div>
          ))}
        </div>
        <div style={{ marginTop: 72, color: RED, fontWeight: 800, fontSize: 23, borderBottom: `2.5px solid ${RED}`, padding: "0 6px 2px" }}>اضافى العمال</div>
        <div style={{ width: 218, display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 18 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logo} alt="" width={72} height={112} style={{ width: 72, height: 112, objectFit: "contain" }} />
          <div style={{ fontWeight: 700, fontSize: 12, marginTop: 4 }}>الصفوة لانتاج الفحم النباتى</div>
          <div dir="ltr" style={{ fontWeight: 700, fontSize: 11.5 }}>alsafwa for producing charcoal</div>
        </div>
      </div>
      <table style={{ width: 714, borderCollapse: "collapse", tableLayout: "fixed", marginTop: 6 }}>
        <colgroup>{OVER_COLS.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
        <tbody>
          <tr>{OVER_HEAD.map((h) => <td key={h} style={td({ height: 42, fontSize: 13.5, fontWeight: 700 })}>{h}</td>)}</tr>
          {Array.from({ length: rows }, (_, i) => {
            const r = m.rows[i];
            const long = (r?.tasks.length ?? 0) > 26;
            return (
              <tr key={i} data-over-row>
                <td style={td()}>{i + 1}</td>
                <td style={td({ fontWeight: 700, ...((r?.name.length ?? 0) > 22 ? { fontSize: font * 0.86 } : {}) })}>{r?.name}</td>
                <td style={td(red)}>{r?.title}</td>
                <td style={td()}>{r?.hours}</td>
                <td style={td(red)}>{r?.rate}</td>
                <td style={td({ fontWeight: 700 })}>{r?.total}</td>
                <td style={td({ ...red, ...(long ? { fontSize: Math.max(8, font * 0.78) } : {}) })}>{r?.tasks}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {m.pie.length > 0 && pie > 130 && <div style={{ position: "absolute", left: 40, right: 40, bottom: 168, height: pie }}><OverPie list={m.pie} h={pie} /></div>}
      <div style={{ position: "absolute", left: 40, right: 40, bottom: 92, height: 62, borderBottom: "5px double #000", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ lineHeight: 1.7, textAlign: "right" }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>القليوبية - مركز الخانكة - منطقة الصفا الصناعية</div>
          <div dir="ltr" style={{ fontWeight: 600, fontSize: 11.5 }}>Alqalyubiat - markaz alkhanikat - mintaqat alsafa alsinaeia</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ lineHeight: 1.6 }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>الصفوة لانتاج الفحم النباتى</div>
            <div dir="ltr" style={{ fontWeight: 700, fontSize: 12.5, whiteSpace: "nowrap" }}>alsafwa for producing charcoal</div>
          </div>
          <Flame />
        </div>
      </div>
      <Signs bottom={26} />
    </Page>
  );
}

export function HrPaper({ id, day, m, logo }: { id: HrReportId; day: string; m: HrModel; logo: string }) {
  if (id === "h1" || id === "h2") return <Attendance id={id} day={day} m={m[id]} logo={logo} />;
  return id === "h3" ? <Daily day={day} m={m.h3} logo={logo} /> : <Overtime day={day} m={m.h4} logo={logo} />;
}

// ===== ⑤ الحضور الشهري: من يوم 1 لحد اليوم المختار - the month: from the 1st to the chosen day =====
export function untilDay(m: HrMonth, day: string): HrMonth {
  const days = m.days.filter((d) => d <= day);
  const cut = (p: HrMonthPerson): HrMonthPerson => {
    const cells = p.cells.slice(0, days.length);
    return { ...p, cells, present: cells.reduce((s, c) => s + (c === "p" ? 1 : c === "h" ? 0.5 : 0), 0), absent: cells.filter((c) => c === "a").length };
  };
  return { ...m, days, sections: m.sections.map((s) => ({ ...s, people: s.people.map(cut).filter((p) => p.cells.some(Boolean)) })).filter((s) => s.people.length) };
}
const ROWS = 28;
type MonthRow = { section: string } | { person: HrMonthPerson; n: number };
export function monthPages(m: HrMonth): MonthRow[][] {
  const pages: MonthRow[][] = [[]];
  for (const s of m.sections)
    s.people.forEach((person, i) => {
      if (pages[pages.length - 1].length >= ROWS - (i ? 0 : 1)) pages.push([]);
      const page = pages[pages.length - 1];
      if (i === 0 || !page.length) page.push({ section: s.label });
      page.push({ person, n: i + 1 });
    });
  // سطرين المجاميع محتاجين مكان - the two totals rows need room
  if (pages[pages.length - 1].length > ROWS - 2) pages.push([]);
  return pages;
}
const CELL: Record<HrMonthCell, [sign: string, ink: string, back?: string]> = { p: ["✓", "#0B5D2A", "#CDEFD8"], h: ["½", "#8A4B00", "#FCE3B0"], a: ["✗", "#A11212", "#F9C9C9"], o: ["—", "#7B8494", "#EEF0F3"], "": ["", "#000"] };
export function MonthPaper({ m, rows, page, pages, logo }: { m: HrMonth; rows: MonthRow[]; page: number; pages: number; logo: string }) {
  const everyone = m.sections.flatMap((s) => s.people);
  const last = m.days[m.days.length - 1];
  const cell: CSSProperties = { border: "1px solid #6b7280", textAlign: "center", padding: 0, fontSize: 11, height: 22, lineHeight: 1 };
  const all = (k: "present" | "absent") => everyone.reduce((s, p) => s + p[k], 0);
  return (
    <Page size={WIDE} style={{ padding: "16px 24px 0" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, height: 58, marginBottom: 6, textAlign: "right" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo} alt="" width={36} height={58} style={{ width: 36, height: 58, objectFit: "contain" }} />
        <b style={{ fontSize: 19, fontWeight: 800, flex: 1 }}>الحضور الشهري — من <Ltr>{slashDate(m.days[0])}</Ltr> إلى <Ltr>{slashDate(last)}</Ltr></b>
        <span style={{ fontSize: 12, fontWeight: 600 }}>✓ حضر · ½ نص يوم · ✗ غاب · — إجازة / جمعة</span>
        <span style={{ fontSize: 12, fontWeight: 600 }}>صفحة {page} من {pages}</span>
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
        <colgroup><col style={{ width: 24 }} /><col style={{ width: 176 }} />{m.days.map((d) => <col key={d} />)}<col style={{ width: 42 }} /><col style={{ width: 42 }} /></colgroup>
        <thead>
          <tr style={{ background: "#8E8B5E" }}>
            <th style={cell}>م</th><th style={cell}>الاسم</th>
            {m.days.map((d) => <th key={d} style={{ ...cell, height: 28, fontSize: 10, lineHeight: 1.2 }}>{Number(d.slice(8))}<br />{letterOf(d)}</th>)}
            <th style={cell}>حضور</th><th style={cell}>غياب</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, k) =>
            "section" in r ? (
              <tr key={k}><td colSpan={m.days.length + 4} style={{ ...cell, background: "#8DB1E6", fontWeight: 800, fontSize: 12 }}>{r.section}</td></tr>
            ) : (
              <tr key={k} data-month-person>
                <td style={cell}>{r.n}</td>
                <td style={{ ...cell, textAlign: "right", padding: "0 5px", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", ...(r.person.name.length > 26 ? { fontSize: 9 } : {}) }}>{r.person.name.slice(0, 38)}</td>
                {r.person.cells.map((c, j) => <td key={j} style={{ ...cell, color: CELL[c][1], fontWeight: 800, background: CELL[c][2] }}>{CELL[c][0]}</td>)}
                <td style={{ ...cell, fontWeight: 800 }}>{r.person.present}</td><td style={{ ...cell, fontWeight: 800, color: "#A11212" }}>{r.person.absent}</td>
              </tr>
            )
          )}
          {page === pages && (["present", "absent"] as const).map((k) => (
            <tr key={k} style={{ background: TOTAL_LILAC, fontWeight: 800 }}>
              <td colSpan={2} style={cell}>{k === "present" ? "حضور اليوم" : "غياب اليوم"}</td>
              {m.days.map((d, j) => <td key={d} style={cell}>{dayTotals(everyone, j)[k] || ""}</td>)}
              <td colSpan={2} style={cell}>{all(k)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Signs bottom={16} side={60} />
    </Page>
  );
}
