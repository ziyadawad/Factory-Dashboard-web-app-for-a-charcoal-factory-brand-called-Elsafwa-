"use client";

// 👥 ورق تقارير الـ HR: نفس بيانات وأعمدة وترتيب الورق اللي بيتكتب باليد، جوه الشكل الموحد (hr-sheet). مقاس A4 ثابت: بالطول 794×1123،
// وشبكة الشهر بالعرض 1123×794
// The HR reports' papers: the hand-kept sheets' data, columns and order inside the shared look (hr-sheet). A fixed A4: portrait 794×1123,
// and the month grid in landscape 1123×794
import type { CSSProperties } from "react";
import { HR_REPORTS, statusText, type HrAttendance, type HrModel, type HrReportId, type HrRow } from "@/lib/hr-daily-types";
import { dayTotals, letterOf, type HrMonth, type HrMonthCell, type HrMonthPerson } from "@/lib/hr-month-types";
import { weekDay } from "@/lib/ready-reports-types";
import { barCell, BODY, cell, FONT, headCell, HrSheet, Ltr, slashDate, TALL, tableStyle, TONE, totalCell, WIDE, zebra, type Stat, type ToneId } from "./hr-sheet";

export { TALL, WIDE };
const PIE = ["#1F4FB0", "#9E1F3B", "#7DB02F", "#5B2A91", "#2E93BC", "#EE7D26", "#7C8BD9", "#8C564B", "#C2508F", "#5B7083", "#A89A2C", "#3F7F4F"];
const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = (list: number[]) => r2(list.reduce((s, x) => s + x, 0));
const fullDate = (day: string) => <>{weekDay(day)} <Ltr>{slashDate(day)}</Ltr></>;
interface PaperProps { day: string; logo: string; page: number; pages: number }

// ===== ① ② الحضور والغياب - attendance =====
// عمود الاسم بياخد الباقي - the name column takes what is left
const ATT_COLS = [36, 220, 116, 110, 80, 80, 96];
const toneOf = (r: HrRow): ToneId | null => (r.half ? "half" : r.quarter ? "quarter" : r.status || null);
function Attendance({ id, day, m, ...rest }: PaperProps & { id: "h1" | "h2"; m: HrAttendance }) {
  // كل الأسامي في صفحة واحدة مهما زادت: ارتفاع الصف من عددهم - every name fits one page: the row height follows their count
  const count = 1.3 + m.sections.reduce((n, s) => n + s.rows.length + 1, 0);
  const row = Math.min(id === "h1" ? 25 : 32, (BODY.tall.h - 6) / count);
  const font = Math.min(15, row * 0.62);
  const td = (extra: CSSProperties = {}) => cell(row, { fontSize: font, ...extra });
  const people = m.sections.flatMap((s) => s.rows).filter((r) => r.name);
  const has = (s: HrRow["status"]) => people.filter((r) => r.status === s).length;
  const parts = [[people.filter((r) => r.half).length, "نص يوم"], [people.filter((r) => r.quarter).length, "ربع يوم"]].filter(([n]) => n).map(([n, t]) => `${n} ${t}`);
  const stats: Stat[] = [
    { label: "حاضر", value: has("present"), tone: "present", ...(parts.length ? { note: `(منهم ${parts.join(" · ")})` } : {}) },
    { label: "غايب", value: has("absent"), tone: "absent" },
    { label: "إجازة", value: has("leave"), tone: "leave" },
    ...(has("off") ? [{ label: "راحة", value: has("off"), tone: "off" as const }] : []),
    { label: "ساعة إضافي", value: sum(people.map((r) => r.hours)), tone: "over" },
  ];
  return (
    <HrSheet size={TALL} {...rest} title="تقرير الحضور والغياب" sub={id === "h1" ? "مصنع الانتاج" : "مصنع التعبئة"} date={fullDate(day)} stats={stats}>
      <table style={tableStyle}>
        <colgroup>{ATT_COLS.map((w, i) => <col key={i} style={{ width: i === 1 ? undefined : w }} />)}</colgroup>
        <tbody>
          <tr>{["م", "الاسم", "المسمى الوظيفي", "حضور / غياب", "حضور", "انصراف", "اضافي"].map((h, k) => <td key={k} style={headCell(row * 1.3, { fontSize: Math.min(12.2, font) })}>{h}</td>)}</tr>
          {m.sections.map((s) => [
            <tr key={`${s.def.id}-band`}><td colSpan={7} style={barCell(row, { fontSize: font * 1.04 })}>{s.def.band || "الإدارة"}</td></tr>,
            ...s.rows.map((r, i) => {
              const tone = toneOf(r);
              return (
                <tr key={`${s.def.id}-${r.key}`} data-hr-row={r.name || undefined} style={zebra(i)}>
                  <td style={td({ fontWeight: 700 })}>{r.no}</td>
                  <td style={td({ fontWeight: 700, ...(r.name.length > 25 ? { fontSize: font * 0.86 } : {}) })}>{r.name}</td>
                  <td style={td(r.title.length > 13 ? { fontSize: font * 0.8 } : {})}>{r.title}</td>
                  <td data-status={tone ?? undefined} style={td(tone ? { ...TONE[tone], fontWeight: 800 } : {})}>
                    {statusText(r)}
                    {r.mark && <sup title={r.mark.reason} style={{ fontSize: 10, lineHeight: 0, fontWeight: 700, marginInlineStart: 2 }}>✎</sup>}
                  </td>
                  <td style={td({ fontWeight: 700 })}>{r.in && <Ltr>{r.in}</Ltr>}</td>
                  <td style={td({ fontWeight: 700 })}>{r.out && <Ltr>{r.out}</Ltr>}</td>
                  <td style={td(r.hours ? { ...TONE.over, fontWeight: 800 } : {})}>{r.hours ? `${r.hours} ساعه` : ""}</td>
                </tr>
              );
            }),
          ])}
        </tbody>
      </table>
    </HrSheet>
  );
}

// ===== ③ يومية عمال اليومية - the daily workers =====
const DAILY_COLS = [40, 230, 108, 118, 118, 124];
const DAILY_HEAD = ["م", "الاسم", "المصنع", "اليومية الجديدة", "مكان العمل", "ملاحظات"];
const SAW_HEAD = ["م", "الاسم", "مكان العمل", "اليومية", "الحاله", "ملاحظات"];
const PLACE = { production: "مصنع الانتاج", packing: "مصنع التعبئة", saw: "المنشار" } as const;
function Daily({ day, m, ...rest }: PaperProps & { m: HrModel["h3"] }) {
  const count = m.tables.reduce((n, t) => n + t.rows.length, 0);
  const row = Math.min(36, (BODY.tall.h - 370) / count);
  const td = (extra: CSSProperties = {}) => cell(row, { fontSize: Math.min(14.5, row * 0.5), lineHeight: 1.15, whiteSpace: "normal", ...extra });
  const stats: Stat[] = [{ label: "عامل", value: m.tables.reduce((n, t) => n + t.rows.filter((r) => r.name).length, 0), tone: "present" }, ...m.tables.map((t) => ({ label: PLACE[t.id], value: t.total, tone: "plain" as const })), { label: "الاجمالي", value: m.total, tone: "over" }];
  return (
    <HrSheet size={TALL} {...rest} title="يومية عمال اليوميه" date={fullDate(day)} stats={stats}>
      {m.tables.map((t) => (
        <table key={t.id} style={{ ...tableStyle, margin: "0 2px 16px" }}>
          <colgroup>{DAILY_COLS.map((w, i) => <col key={i} style={{ width: i === 1 ? undefined : w }} />)}</colgroup>
          <tbody>
            <tr><td colSpan={6} style={barCell(34, { fontSize: 17 })}>{PLACE[t.id]}</td></tr>
            {/* جدول التعبئة على الورق من غير صف عناوين - the packing table has no header row on the paper */}
            {t.id !== "packing" && <tr>{(t.id === "saw" ? SAW_HEAD : DAILY_HEAD).map((h, i) => <td key={i} style={headCell(30, { fontSize: 13.5 })}>{h}</td>)}</tr>}
            {t.rows.map((r, k) => (
              <tr key={r.no} style={zebra(k)}>
                <td style={td({ fontWeight: 700 })}>{r.no}</td>
                <td style={td({ fontWeight: 700 })}>{r.name}</td>
                {(t.id === "saw" ? [r.work || r.place, r.amount, r.status, r.notes] : [r.place, r.amount, r.work, r.notes]).map((v, i) => (
                  <td key={i} style={td({ ...(v.length > 16 ? { fontSize: 12 } : {}), ...(t.id === "saw" && i === 2 && v ? { ...TONE[v === "نص يوم" ? "half" : "present"], fontWeight: 800 } : {}) })}>{v}</td>
                ))}
              </tr>
            ))}
            <tr>
              <td colSpan={3} style={totalCell(34, { fontSize: 16 })}>الاجمالي</td>
              <td colSpan={3} style={totalCell(34, { fontSize: 18 })}>{t.total}</td>
            </tr>
            {t.id === "saw" && (
              <tr>
                <td colSpan={3} style={headCell(40, { fontSize: 15 })}>اجمالي اليوميات للمصنعين + المنشار</td>
                <td colSpan={3} style={headCell(40, { fontSize: 22, fontWeight: 900 })}>{m.total}</td>
              </tr>
            )}
          </tbody>
        </table>
      ))}
    </HrSheet>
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
  // أسامي كتير على ناحية: المسافة والخط بيصغروا عشان ولا اسم يتقص - many names on one side: the gap and font shrink so none is cut
  const gap = Math.min(40, (h - 4) / Math.max(1, outer.filter((s) => s.right).length, outer.filter((s) => !s.right).length));
  const k = gap / 40;
  const edgeY = gap / 2;
  for (const right of [true, false]) {
    const side = outer.filter((s) => s.right === right).sort((x, y) => x.y - y.y);
    side.forEach((s, i) => (s.y = Math.max(edgeY, s.y, i ? side[i - 1].y + gap : 0)));
    for (let i = side.length - 1; i >= 0; i--) side[i].y = Math.min(side[i].y, i === side.length - 1 ? h - edgeY : side[i + 1].y - gap);
  }
  const label = (s: (typeof all)[number], x: number, y: number) => (
    <g key={s.i}>
      <rect x={x - size(s) / 2} y={y - 18 * k} width={size(s)} height={36 * k} fill="#1c1c1c" fillOpacity={0.92} />
      <text x={x} y={y - 3 * k} textAnchor="middle" direction="rtl" fontSize={TEXT * k} fontWeight={700} fill="#fff">{s.name},</text>
      <text x={x} y={y + 13 * k} textAnchor="middle" fontSize={TEXT * k} fontWeight={800} fill="#fff">{s.v}</text>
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
const OVER_COLS = [38, 172, 98, 80, 74, 84, 192];
const OVER_HEAD = ["م", "اسم العامل", "الوظيفة", "ساعات الاضافى", "سعر الساعه", "الاجمالى", "الاعمال المكلف بها"];
function Overtime({ day, m, ...rest }: PaperProps & { m: HrModel["h4"] }) {
  const rows = Math.max(7, m.rows.length);
  const row = Math.min(40, 400 / rows);
  const font = Math.min(14.5, row * 0.5);
  const pie = Math.min(360, BODY.tall.h - 44 - rows * (row + 1) - 16);
  const td = (extra: CSSProperties = {}) => cell(row, { fontSize: font, lineHeight: 1.1, whiteSpace: "normal", ...extra });
  const red = { color: "#A11212", fontWeight: 800 };
  const stats: Stat[] = [{ label: "عامل", value: m.rows.length, tone: "present" }, { label: "ساعة إضافي", value: sum(m.rows.map((r) => r.hours)), tone: "over" }, { label: "اجمالي الاضافي (ج.م)", value: sum(m.rows.map((r) => r.total)), tone: "plain" }];
  return (
    <HrSheet size={TALL} {...rest} title="اضافى العمال" sub="مصنع الانتاج – مصنع التعبئه" date={fullDate(day)} stats={stats}>
      <table style={tableStyle}>
        <colgroup>{OVER_COLS.map((w, i) => <col key={i} style={{ width: i === 1 ? undefined : w }} />)}</colgroup>
        <tbody>
          <tr>{OVER_HEAD.map((h) => <td key={h} style={headCell(40, { fontSize: 13.5, whiteSpace: "normal" })}>{h}</td>)}</tr>
          {Array.from({ length: rows }, (_, i) => {
            const r = m.rows[i];
            const long = (r?.tasks.length ?? 0) > 26;
            return (
              <tr key={i} data-over-row style={zebra(i)}>
                <td style={td()}>{i + 1}</td>
                <td style={td({ fontWeight: 800, ...((r?.name.length ?? 0) > 22 ? { fontSize: font * 0.86 } : {}) })}>{r?.name}</td>
                <td style={td(red)}>{r?.title}</td>
                <td style={td({ fontWeight: 700 })}>{r?.hours}</td>
                <td style={td(red)}>{r?.rate}</td>
                <td style={td({ fontWeight: 800 })}>{r?.total}</td>
                <td style={td({ ...red, ...(long ? { fontSize: Math.max(8, font * 0.78) } : {}) })}>{r?.tasks}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {m.pie.length > 0 && pie > 130 && <div style={{ position: "absolute", left: 12, bottom: 0, height: pie }}><OverPie list={m.pie} h={pie} /></div>}
    </HrSheet>
  );
}

export function HrPaper({ id, day, m, logo, page = 1, pages = 1 }: { id: HrReportId; day: string; m: HrModel; logo: string; page?: number; pages?: number }) {
  const p = { day, logo, page, pages };
  if (id === "h1" || id === "h2") return <Attendance id={id} m={m[id]} {...p} />;
  return id === "h3" ? <Daily m={m.h3} {...p} /> : <Overtime m={m.h4} {...p} />;
}
// ورق اليوم بأرقام صفحاته - the day's papers with their page numbers
export const dayPapers = (ids: HrReportId[], day: string, m: HrModel, logo: string) =>
  HR_REPORTS.filter((r) => ids.includes(r.id)).map((r, i, all) => ({ key: r.id, ...TALL, paper: <HrPaper id={r.id} day={day} m={m} logo={logo} page={i + 1} pages={all.length} /> }));

// ===== ⑤ الحضور الشهري: من يوم 1 لحد اليوم المختار - the month: from the 1st to the chosen day =====
export function untilDay(m: HrMonth, day: string): HrMonth {
  const days = m.days.filter((d) => d <= day);
  const cut = (p: HrMonthPerson): HrMonthPerson => {
    const cells = p.cells.slice(0, days.length);
    return { ...p, cells, present: cells.reduce((s, c) => s + (c === "p" ? 1 : c === "h" ? 0.5 : 0), 0), absent: cells.filter((c) => c === "a").length };
  };
  return { ...m, days, sections: m.sections.map((s) => ({ ...s, people: s.people.map(cut).filter((p) => p.cells.some(Boolean)) })).filter((s) => s.people.length) };
}
const ROWS = 26;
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
const CELL: Record<HrMonthCell, [sign: string, tone: ToneId]> = { p: ["✓", "present"], h: ["½", "half"], q: ["¼", "quarter"], a: ["✗", "absent"], l: ["إج", "leave"], o: ["—", "off"], "": ["", "plain"] };
const LEGEND: [HrMonthCell, string][] = [["p", "حضر"], ["h", "نص يوم"], ["q", "ربع يوم"], ["a", "غاب"], ["l", "إجازة"], ["o", "جمعة / إجازة رسمية"]];
export function MonthPaper({ m, rows, page, pages, logo }: { m: HrMonth; rows: MonthRow[]; page: number; pages: number; logo: string }) {
  const everyone = m.sections.flatMap((s) => s.people);
  const last = m.days[m.days.length - 1];
  const td = (extra: CSSProperties = {}) => cell(19.5, { padding: 0, fontSize: 11, lineHeight: 1, ...extra });
  const all = (k: "present" | "absent") => everyone.reduce((s, p) => s + p[k], 0);
  const off = everyone.reduce((s, p) => s + p.cells.filter((c) => c === "l").length, 0);
  const quarters = everyone.reduce((s, p) => s + p.cells.filter((c) => c === "q").length, 0);
  const stats: Stat[] = [{ label: "موظف", value: everyone.length, tone: "plain" }, { label: "يوم حضور", value: all("present"), tone: "present" }, { label: "يوم غياب", value: all("absent"), tone: "absent" }, { label: "يوم إجازة", value: off, tone: "leave" }, ...(quarters ? [{ label: "ربع يوم", value: quarters, tone: "quarter" as const }] : [])];
  return (
    <HrSheet size={WIDE} logo={logo} title="الحضور الشهري" date={<>من <Ltr>{slashDate(m.days[0])}</Ltr> إلى <Ltr>{slashDate(last)}</Ltr></>} stats={stats} page={page} pages={pages}>
      <div style={{ display: "flex", justifyContent: "center", gap: 14, height: 18, marginBottom: 3, fontSize: 11, fontWeight: 700, lineHeight: "16px" }}>
        {LEGEND.map(([c, label]) => <span key={c} style={{ display: "inline-flex", gap: 4 }}><b style={{ ...TONE[CELL[c][1]], width: 20, height: 16, borderRadius: 3, border: "1px solid #6b7280" }}>{CELL[c][0]}</b>{label}</span>)}
      </div>
      <table style={tableStyle}>
        <colgroup><col style={{ width: 24 }} /><col style={{ width: 176 }} />{m.days.map((d) => <col key={d} />)}<col style={{ width: 42 }} /><col style={{ width: 42 }} /></colgroup>
        <thead>
          <tr>
            {["م", "الاسم"].map((h) => <th key={h} style={headCell(27, { padding: 0, fontSize: 11.5 })}>{h}</th>)}
            {m.days.map((d) => <th key={d} style={headCell(27, { padding: 0, fontSize: 10, lineHeight: 1.2 })}>{Number(d.slice(8))}<br />{letterOf(d)}</th>)}
            {["حضور", "غياب"].map((h) => <th key={h} style={headCell(27, { padding: 0, fontSize: 11.5 })}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, k) =>
            "section" in r ? (
              <tr key={k}><td colSpan={m.days.length + 4} style={barCell(19.5, { fontSize: 12.5 })}>{r.section}</td></tr>
            ) : (
              <tr key={k} data-month-person style={zebra(r.n + 1)}>
                <td style={td()}>{r.n}</td>
                <td style={td({ textAlign: "right", padding: "0 5px", fontWeight: 800, ...(r.person.name.length > 26 ? { fontSize: 9 } : {}) })}>{r.person.name.slice(0, 38)}</td>
                {r.person.cells.map((c, j) => <td key={j} style={td({ ...(c ? TONE[CELL[c][1]] : {}), fontWeight: 800 })}>{CELL[c][0]}</td>)}
                <td style={td({ fontWeight: 800, color: TONE.present.color })}>{r.person.present}</td><td style={td({ fontWeight: 800, color: "#A11212" })}>{r.person.absent}</td>
              </tr>
            )
          )}
          {page === pages && (["present", "absent"] as const).map((k) => (
            <tr key={k}>
              <td colSpan={2} style={totalCell(19.5, { fontSize: 11.5 })}>{k === "present" ? "حضور اليوم" : "غياب اليوم"}</td>
              {m.days.map((d, j) => <td key={d} style={totalCell(19.5, { padding: 0, fontSize: 11 })}>{dayTotals(everyone, j)[k] || ""}</td>)}
              <td colSpan={2} style={totalCell(19.5, { padding: 0, fontSize: 12 })}>{all(k)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </HrSheet>
  );
}
