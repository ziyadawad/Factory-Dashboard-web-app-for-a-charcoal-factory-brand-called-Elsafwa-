"use client";

// 👥 ورق تقارير الـ HR: نفس الورق اللي بيتكتب باليد (الجداول، الأشرطة وألوانها، الأعمدة والترتيب). ستايل inline كله عشان التصدير،
// ومقاس A4 ثابت (بالطول 794×1123 أو بالعرض 1123×794)
// The HR reports' papers: the same as the hand-kept sheets (tables, bands and colours, columns, order). All inline styles for the
// export, on a fixed A4 (portrait 794×1123 or landscape 1123×794)
import type { CSSProperties, ReactNode } from "react";
import { HR_REPORTS, HR_STATUS, LEAVE_BLUE, OVERTIME_PURPLE, round2, type HrAttendance, type HrModel, type HrReportId } from "@/lib/hr-daily-types";
import { weekDay } from "@/lib/ready-reports-types";

export const hrSize = (id: HrReportId) => (HR_REPORTS.find((r) => r.id === id)?.landscape ? { w: 1123, h: 794 } : { w: 794, h: 1123 });
export const slashDate = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
export const attendanceTitle = (id: "h1" | "h2", day: string) => `تقرير الحضور والغياب عن اليوم ${weekDay(day)} (${id === "h1" ? "مصنع الانتاج" : "مصنع التعبئة"})`;
export const DAILY_HEAD = ["م", "الاسم", "المصنع", "اليومية الجديدة", "مكان العمل", "ملاحظات"];
export const SAW_HEAD = ["م", "الاسم", "مكان العمل", "اليومية", "الحاله", "ملاحظات"];
export const OVER_HEAD = ["م", "اسم العامل", "الوظيفة", "ساعات الاضافي", "سعر الساعة", "الاجمالي", "الاعمال المكلف بها"];
export const TABLE_COLOR = { production: "#BFA878", packing: "#C1CCE0", saw: "#C1CCE0" } as const;
export const TOTAL_PINK = "#F2DCDB";
export const OVER_RED = "#D3202A";
export const PIE = ["#3A56B0", "#B01E28", "#7A9A2E", "#6A4C93", "#2E8B9A", "#D9822B", "#8C564B", "#C2508F", "#5B7083", "#A89A2C", "#3F7F4F", "#7D3C3C"];
const CALIBRI = "Calibri, Arial, 'Cairo Variable', sans-serif";
const TIMES = "'Times New Roman', 'Cairo Variable', serif";
const LINE = "1.6px solid #1a1a1a";
const Ltr = ({ children }: { children: ReactNode }) => <span dir="ltr" style={{ unicodeBidi: "isolate", whiteSpace: "nowrap" }}>{children}</span>;

function Page({ id, children, style }: { id: HrReportId; children: ReactNode; style?: CSSProperties }) {
  const { w, h } = hrSize(id);
  return (
    <div data-paper={id} dir="rtl" lang="ar" style={{ position: "relative", width: w, height: h, overflow: "hidden", boxSizing: "border-box", background: "#fff", color: "#000", fontFamily: CALIBRI, fontSize: 15, fontWeight: 400, lineHeight: 1.15, letterSpacing: 0, textAlign: "center", ...style }}>
      {children}
    </div>
  );
}

// ===== تقرير 1 و 2: الحضور والغياب - reports 1 and 2: attendance =====
export const ATT_COLS = [36, 208, 106, 112, 78, 78, 96];
function Attendance({ id, day, m }: { id: "h1" | "h2"; day: string; m: HrAttendance }) {
  // كل الأسامي في صفحة واحدة مهما زادت: ارتفاع الصف من عددهم - every name fits one page: the row height follows their count
  const count = 3 + m.sections.reduce((n, s) => n + s.rows.length + 1, 0) - 1;
  const row = Math.min(id === "h1" ? 24 : 32, (1123 - 46 - 104) / count);
  const font = Math.min(17, row * 0.64);
  const td = (extra: CSSProperties = {}): CSSProperties => ({ border: LINE, height: row, padding: "0 3px", fontSize: font, overflow: "hidden", whiteSpace: "nowrap", ...extra });
  const band = (s: (typeof m.sections)[number]) => (
    <tr key={`${s.def.id}-band`}>
      <td colSpan={7} style={td({ background: s.def.color, color: s.def.text ?? "#000", fontSize: font * 1.06 })}>{s.def.band}</td>
    </tr>
  );
  const head = (
    <tr key="head">
      {["م", "الاسم", "المسمى الوظيفي", "حضور / غياب", "حضور", "انصراف", "اضافي"].map((h, i) => <td key={i} style={td({ fontWeight: 600 })}>{h}</td>)}
    </tr>
  );
  return (
    <Page id={id} style={{ padding: "46px 40px 0" }}>
      <table style={{ width: 714, borderCollapse: "collapse", tableLayout: "fixed", border: "2.2px solid #1a1a1a" }}>
        <colgroup>{ATT_COLS.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
        <tbody>
          <tr>
            <td colSpan={3} style={td({ fontSize: font * 0.95 })}>{attendanceTitle(id, day)}</td>
            <td colSpan={4} style={td({ fontWeight: 700 })}><Ltr>{slashDate(day)}</Ltr></td>
          </tr>
          {m.sections.map((s, i) => [
            band(s),
            ...(i === 0 ? [head] : []),
            ...s.rows.map((r) => (
              <tr key={`${s.def.id}-${r.key}`} data-hr-row={r.name || undefined}>
                <td style={td({ fontWeight: 600 })}>{r.no}</td>
                <td style={td(r.name.length > 25 ? { fontSize: font * 0.86 } : {})}>{r.name}</td>
                <td style={td(r.title.length > 13 ? { fontSize: font * 0.8 } : {})}>{r.title}</td>
                <td style={td(r.status === "leave" ? { background: LEAVE_BLUE } : {})}>
                  {HR_STATUS[r.status]}
                  {r.mark && <sup title={r.mark.reason} style={{ fontSize: 10, lineHeight: 0, color: "#7030A0", fontWeight: 700, marginInlineStart: 2 }}>✎</sup>}
                </td>
                <td style={td({ fontWeight: 600 })}>{r.in && <Ltr>{r.in}</Ltr>}</td>
                <td style={td({ fontWeight: 600 })}>{r.out && <Ltr>{r.out}</Ltr>}</td>
                <td style={td(r.hours ? { background: OVERTIME_PURPLE } : {})}>{r.hours ? `${r.hours} ساعه` : ""}</td>
              </tr>
            )),
          ])}
        </tbody>
      </table>
      {/* أماكن التلات توقيعات - the three signature places */}
      <div style={{ position: "absolute", bottom: 34, left: 40, right: 40, display: "flex", justifyContent: "space-between" }}>
        {[0, 1, 2].map((i) => <div key={i} style={{ width: 170, borderBottom: "1.5px dotted #555", height: 40 }} />)}
      </div>
    </Page>
  );
}

// ===== تقرير 3: يومية عمال اليومية - report 3: the daily workers =====
const DAILY_COLS = [40, 226, 106, 114, 114, 114];
function Daily({ day, m }: { day: string; m: HrModel["h3"] }) {
  const count = m.tables.reduce((n, t) => n + t.rows.length, 0);
  const row = Math.min(38, (1123 - 440 - 110) / count);
  const td = (extra: CSSProperties = {}): CSSProperties => ({ border: LINE, height: row, padding: "0 4px", fontSize: 15.5, overflow: "hidden", ...extra });
  const bar: CSSProperties = { height: 42, fontSize: 19, fontWeight: 600 };
  return (
    <Page id="h3" style={{ padding: "46px 40px 0" }}>
      {m.tables.map((t) => (
        <table key={t.id} style={{ width: 714, borderCollapse: "collapse", tableLayout: "fixed", border: "2.2px solid #1a1a1a", marginBottom: 26 }}>
          <colgroup>{DAILY_COLS.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
          <tbody>
            {t.id === "production" && <tr><td colSpan={6} style={td({ ...bar, fontWeight: 700 })}>يومية عمال اليوميه {weekDay(day)} <Ltr>{slashDate(day)}</Ltr></td></tr>}
            <tr><td colSpan={6} style={td({ ...bar, background: TABLE_COLOR[t.id] })}>{t.id === "production" ? "مصنع الانتاج" : t.id === "packing" ? "مصنع التعبئة" : "المنشار"}</td></tr>
            {/* جدول التعبئة على الورق من غير صف عناوين - the packing table has no header row on the paper */}
            {t.id !== "packing" && <tr>{(t.id === "saw" ? SAW_HEAD : DAILY_HEAD).map((h, i) => <td key={i} style={td({ height: 34, fontWeight: 600, background: t.id === "saw" ? TABLE_COLOR.saw : undefined })}>{h}</td>)}</tr>}
            {t.rows.map((r) => (
              <tr key={r.no}>
                <td style={td({ fontWeight: 600 })}>{r.no}</td>
                <td style={td({ fontSize: 17 })}>{r.name}</td>
                {(t.id === "saw" ? [r.work || r.place, r.amount, r.status, r.notes] : [r.place, r.amount, r.work, r.notes]).map((v, i) => <td key={i} style={td(v.length > 16 ? { fontSize: 13 } : {})}>{v}</td>)}
              </tr>
            ))}
            <tr>
              <td colSpan={3} style={td({ ...bar, background: TOTAL_PINK })}>الاجمالي</td>
              <td colSpan={3} style={td({ ...bar, fontWeight: 700 })}>{t.total}</td>
            </tr>
            {t.id === "saw" && (
              <tr>
                <td colSpan={3} style={td({ ...bar, background: TOTAL_PINK })}>اجمالي اليوميات للمصنعين + المنشار</td>
                <td colSpan={3} style={td({ ...bar, fontSize: 23, fontWeight: 700 })}>{m.total}</td>
              </tr>
            )}
          </tbody>
        </table>
      ))}
    </Page>
  );
}

// ===== تقرير 4: إضافي العمال - report 4: overtime =====
function OverPie({ list }: { list: { name: string; v: number }[] }) {
  const [w, h, r] = [560, 236, 108];
  const [cx, cy] = [w / 2, h / 2];
  const total = list.reduce((s, x) => s + x.v, 0);
  let a = -Math.PI / 2;
  const all = list.map((x, i) => {
    const from = a;
    a += (x.v / total) * Math.PI * 2;
    return { ...x, from, to: a, mid: (from + a) / 2, color: PIE[i % PIE.length] };
  });
  // الاسم جوه القطعة لو كبيرة، وإلا برّه - the name sits in the slice when it is big enough, else beside it
  const label = (s: (typeof all)[number]) => {
    const big = s.to - s.from > 0.62;
    const [x, y] = [cx + Math.cos(s.mid) * (list.length === 1 ? 0 : big ? r * 0.58 : r + 58), cy + Math.sin(s.mid) * (list.length === 1 ? 0 : big ? r * 0.58 : r - 4)];
    const t = `${s.name}, ${s.v}`;
    const bw = Math.min(190, t.length * 7.2 + 12);
    return (
      <g key={s.name}>
        <rect x={x - bw / 2} y={y - 11} width={bw} height={22} fill="#161616" fillOpacity={0.9} />
        <text x={x} y={y + 5} textAnchor="middle" direction="rtl" fontSize={13} fontWeight={700} fill="#fff" textLength={t.length * 7.2 + 12 > 190 ? 182 : undefined} lengthAdjust="spacingAndGlyphs">{t}</text>
      </g>
    );
  };
  const p = (k: number, rr: number) => `${cx + Math.cos(k) * rr},${cy + Math.sin(k) * rr}`;
  return (
    <svg data-chart="h4-pie" width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: "block", margin: "0 auto", direction: "ltr", fontFamily: CALIBRI }}>
      <defs>
        <radialGradient id="h4-shine" cx="50%" cy="45%" r="55%">
          <stop offset="0.86" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.93" stopColor="#fff" stopOpacity="0.22" />
          <stop offset="1" stopColor="#000" stopOpacity="0.3" />
        </radialGradient>
      </defs>
      {all.map((s) => (list.length === 1 ? <circle key={s.name} cx={cx} cy={cy} r={r} fill={s.color} /> : <path key={s.name} d={`M${cx},${cy} L${p(s.from, r)} A${r},${r} 0 ${s.to - s.from > Math.PI ? 1 : 0} 1 ${p(s.to, r)} Z`} fill={s.color} stroke="#fff" strokeWidth={3} />))}
      {all.length > 0 && <circle cx={cx} cy={cy} r={r} fill="url(#h4-shine)" />}
      {all.map(label)}
    </svg>
  );
}
const Flame = () => (
  <svg width={34} height={36} viewBox="0 0 34 36" style={{ display: "inline-block", verticalAlign: "bottom", marginLeft: -9 }}>
    <path d="M17 1 C20 9 27 13 26 22 C25 28 21 30 17 30 C12 30 8 27 8 21 C8 15 15 11 17 1 Z" fill="#F08A24" />
    <path d="M17 11 C19 16 22 18 21.5 23 C21 27 19 28 17 28 C14 28 12.5 26 12.5 22.5 C12.5 18 16 17 17 11 Z" fill="#D4371C" />
    <path d="M5 28 L29 34 M29 28 L5 34" stroke="#7A3B1D" strokeWidth={3.6} strokeLinecap="round" />
  </svg>
);
const OVER_COLS = [48, 250, 138, 96, 96, 118, 297];
function Overtime({ day, m, logo }: { day: string; m: HrModel["h4"]; logo: string }) {
  const rows = Math.max(12, m.rows.length);
  const row = Math.min(23.5, 282 / rows);
  const td = (extra: CSSProperties = {}): CSSProperties => ({ border: "3px double #1a1a1a", height: row, padding: "0 4px", fontSize: Math.min(15.5, row * 0.72), fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", lineHeight: 1, ...extra });
  const red = { color: "#C00000" };
  return (
    <Page id="h4" style={{ padding: "18px 40px 0" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", height: 150 }}>
        <div style={{ width: 300 }}>
          <div style={{ background: "#D9D9D9", border: "1px solid #A6A6A6", borderRadius: 14, padding: "4px 8px", fontWeight: 700, fontSize: 14.5, lineHeight: 1.25 }}>
            مصنع الصفوه<br />ادارة الانتاج والتشغيل<br />قسم الموارد البشرية<br />مصنع الانتاج - مصنع التعبئه
          </div>
          <div style={{ background: "#BFBFBF", fontWeight: 700, fontSize: 13.5, margin: "4px 0 2px" }}>مصنع الصفوه</div>
          {[["اليوم", weekDay(day)], ["الموافق", slashDate(day)]].map(([k, v], i) => (
            <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "0 6px 1px", fontWeight: 700, fontSize: 14, borderBottom: i ? undefined : "1.6px solid #000" }}>
              <span>{k}</span>
              <span style={{ width: 190 }}><Ltr>{v}</Ltr></span>
            </div>
          ))}
        </div>
        <div style={{ alignSelf: "center", color: OVER_RED, fontWeight: 700, fontSize: 27, textDecoration: "underline", textUnderlineOffset: 6 }}>اضافى العمال</div>
        <div style={{ width: 300, display: "flex", flexDirection: "column", alignItems: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logo} alt="" width={96} height={96} style={{ width: 96, height: 96, objectFit: "contain" }} />
          <div style={{ fontWeight: 700, fontSize: 12.5 }}>الصفوة لانتاج الفحم النباتى</div>
          <div dir="ltr" style={{ fontWeight: 700, fontSize: 12.5 }}>alsafwa for producing charcoal</div>
        </div>
      </div>
      <table style={{ width: 1043, borderCollapse: "collapse", tableLayout: "fixed", marginTop: 8 }}>
        <colgroup>{OVER_COLS.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
        <tbody>
          <tr>{OVER_HEAD.map((h) => <td key={h} style={td({ height: 32, background: OVER_RED, fontSize: 15.5 })}>{h}</td>)}</tr>
          {Array.from({ length: rows }, (_, i) => {
            const r = m.rows[i];
            return (
              <tr key={i}>
                <td style={td()}>{i + 1}</td>
                <td style={td({ textDecoration: "underline" })}>{r?.name}</td>
                <td style={td(red)}>{r?.title}</td>
                <td style={td()}>{r?.hours}</td>
                <td style={td(red)}>{r?.rate}</td>
                <td style={td()}>{r?.total}</td>
                <td style={td({ ...red, ...((r?.tasks.length ?? 0) > 38 ? { fontSize: 11 } : {}) })}>{r?.tasks}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 68, height: 236 }}>{m.pie.length > 0 && <OverPie list={m.pie} />}</div>
      <div style={{ position: "absolute", left: 40, right: 40, bottom: 12, height: 52, borderTop: "4px double #000", borderBottom: "4px double #000", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0 14px" }}>
        <div style={{ lineHeight: 1.35 }}>
          <div style={{ fontSize: 15 }}>القليوبية - مركز الخانكة - منطقة الصفا الصناعية</div>
          <div dir="ltr" style={{ fontFamily: "Arial, sans-serif", fontWeight: 700, fontSize: 13.5 }}>Alqalyubiat - markaz alkhanikat - mintaqat alsafa alsinaeia</div>
        </div>
        <div style={{ lineHeight: 1.2, fontFamily: TIMES }}>
          <div style={{ fontSize: 17 }}>الصفوة لانتاج الفحم النباتى</div>
          <div dir="ltr" style={{ fontWeight: 700, fontSize: 16, whiteSpace: "nowrap" }}>alsafwa for producing charcoal</div>
        </div>
        <Flame />
      </div>
    </Page>
  );
}

export function HrPaper({ id, day, m, logo }: { id: HrReportId; day: string; m: HrModel; logo: string }) {
  if (id === "h1" || id === "h2") return <Attendance id={id} day={day} m={m[id]} />;
  return id === "h3" ? <Daily day={day} m={m.h3} /> : <Overtime day={day} m={m.h4} logo={logo} />;
}
export const overtimeTotal = (m: HrModel) => round2(m.h4.rows.reduce((s, r) => s + r.total, 0));
