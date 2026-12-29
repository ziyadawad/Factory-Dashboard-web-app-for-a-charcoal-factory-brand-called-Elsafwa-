"use client";

// 📑 ورق التقارير الجاهزة: نفس شكل شيتات الإكسيل بتاعة المصنع (الألوان والخطوط والترتيب)، ستايل inline كله عشان التصدير.
// كل ورقة مقاس A4 ثابت (بالطول 794×1123 أو بالعرض 1123×794)، والشاشة بتصغرها بـ transform
// The ready reports' papers: the factory Excel sheets' look (colours, fonts, order), all inline styles for the export. Each
// paper is a fixed A4 (portrait 794×1123 or landscape 1123×794); the screen scales it with a transform
import { sideText } from "@/lib/retail";
import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { dmyDash, monthNo, REPORTS, weekDay, type Cell, type ReadySnapshot, type ReportId, type ReportModel } from "@/lib/ready-reports-types";

export const sizeOf = (id: ReportId) => (REPORTS.find((r) => r.id === id)?.landscape ? { w: 1123, h: 794 } : { w: 794, h: 1123 });
const TIMES = "'Times New Roman', 'Cairo Variable', serif";
const CAMBRIA = "Cambria, 'Times New Roman', 'Cairo Variable', serif";
const CALIBRI = "Calibri, Arial, 'Cairo Variable', sans-serif";
const RED = "#FF0000";

// ✏️ وضع التعديل (ziyad بس): كل رقم بيبقى زرار - edit mode (ziyad only): every number becomes a button
export const EditContext = createContext<((cell: Cell) => void) | null>(null);
const show = (n: number) => String(Math.round(n * 100) / 100);
function V({ c, suffix = "", underline = false }: { c: Cell; suffix?: string; underline?: boolean }) {
  const onEdit = useContext(EditContext);
  const body = (
    <span dir="ltr" style={{ unicodeBidi: "isolate", whiteSpace: "nowrap", textDecoration: underline ? "underline" : undefined }}>
      {c.text ?? show(c.v)}
      {suffix}
    </span>
  );
  // ✎ = متعدلة يدوي - a manual override
  const mark = c.over ? <sup style={{ fontSize: 10, lineHeight: 0, color: "#7030A0", fontWeight: 700, marginInlineStart: 2 }}>✎</sup> : null;
  if (!onEdit)
    return (
      <span data-cell={c.id} title={c.over ? `متعدل — الأصل ${c.over.original ?? "—"} (${c.over.reason})` : undefined}>
        {body}
        {mark}
      </span>
    );
  return (
    <span
      role="button"
      tabIndex={0}
      data-cell={c.id}
      onClick={() => onEdit(c)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onEdit(c))}
      style={{ cursor: "pointer", outline: "1.5px dashed #2563EB", outlineOffset: 1, borderRadius: 3, padding: "0 3px", background: c.over ? "#F3E8FF" : undefined }}
    >
      {body}
      {mark}
    </span>
  );
}
const Num = ({ children }: { children: ReactNode }) => (
  <span dir="ltr" style={{ unicodeBidi: "isolate", whiteSpace: "nowrap" }}>
    {children}
  </span>
);
function Page({ id, children, style }: { id: ReportId; children: ReactNode; style?: CSSProperties }) {
  const { w, h } = sizeOf(id);
  return (
    <div data-paper={id} dir="rtl" lang="ar" style={{ position: "relative", width: w, height: h, overflow: "hidden", boxSizing: "border-box", background: "#fff", color: "#000", fontFamily: TIMES, fontSize: 16, fontWeight: 400, lineHeight: 1.25, letterSpacing: 0, textAlign: "center", ...style }}>
      {children}
    </div>
  );
}

// ===== 📊 رسومات SVG - SVG charts =====
const nice = (max: number) => {
  if (max <= 0) return { top: 1, step: 1 };
  const raw = max / 5;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= raw)!;
  return { top: Math.ceil(max / step) * step, step };
};
type Bar = { name: string; v: number; label?: string };
export function Bars({ title, bars, w, h, color, grid = false, chart, bold = false }: { title: string; bars: Bar[]; w: number; h: number; color: string | string[]; grid?: boolean; chart: string; bold?: boolean }) {
  const { top, step } = nice(Math.max(0, ...bars.map((b) => b.v)));
  const left = grid ? 58 : 14;
  const tilt = bars.length > 5;
  const y0 = h - (tilt ? 62 : 30);
  const y1 = 52;
  const slot = (w - left - 14) / Math.max(1, bars.length);
  const at = (v: number) => y0 - (Math.max(0, v) / top) * (y0 - y1);
  const lines = grid ? Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) : [];
  return (
    <svg data-chart={chart} width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: "block", direction: "ltr", fontFamily: CALIBRI }}>
      <rect x={0.5} y={0.5} width={w - 1} height={h - 1} fill="#fff" stroke="#D0D0D0" />
      <text x={w / 2} y={27} textAnchor="middle" fontSize={17} fill="#595959">{title}</text>
      {lines.map((v) => (
        <g key={v}>
          <line x1={left} x2={w - 14} y1={at(v)} y2={at(v)} stroke="#D9D9D9" />
          <text x={left - 8} y={at(v) + 4} textAnchor="end" fontSize={11} fill="#595959">{v}</text>
        </g>
      ))}
      <line x1={left} x2={w - 14} y1={y0} y2={y0} stroke="#A6A6A6" />
      {bars.map((b, i) => {
        const x = left + slot * (i + 0.5);
        const bw = Math.min(46, slot * 0.42);
        return (
          <g key={i}>
            <rect x={x - bw / 2} y={at(b.v)} width={bw} height={y0 - at(b.v)} fill={Array.isArray(color) ? color[i % color.length] : color} />
            <text x={x} y={at(b.v) - 6} textAnchor="middle" fontSize={12} fontWeight={bold ? 700 : 400} fill="#000">{b.label ?? show(b.v)}</text>
            {tilt ? (
              <text transform={`translate(${x},${y0 + 24}) rotate(-32)`} textAnchor="middle" fontSize={11} fontWeight={bold ? 700 : 400} fill="#333">{b.name}</text>
            ) : (
              <text x={x} y={y0 + 19} textAnchor="middle" fontSize={12.5} fontWeight={bold ? 700 : 400} fill="#333">{b.name}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
type Slice = { name: string; v: number; color: string; dark?: string };
const TAU = Math.PI * 2;
const slicesOf = (list: Slice[]) => {
  const total = list.reduce((s, x) => s + Math.max(0, x.v), 0);
  let a = -Math.PI / 2;
  return list.map((x) => {
    const from = a;
    a += total ? (Math.max(0, x.v) / total) * TAU : 0;
    return { ...x, from, to: a, share: total ? Math.round((Math.max(0, x.v) / total) * 100) : 0 };
  });
};
function Legend({ list, y, w }: { list: Slice[]; y: number; w: number }) {
  const slot = Math.min(92, (w - 16) / list.length);
  const x0 = w / 2 - (slot * list.length) / 2;
  return (
    <>
      {list.map((s, i) => (
        <g key={s.name}>
          <rect x={x0 + slot * i + slot - 11} y={y - 8} width={8} height={8} fill={s.color} stroke={s.dark ?? "#888"} strokeWidth={0.6} />
          <text x={x0 + slot * i + (slot - 13) / 2} y={y} textAnchor="middle" fontSize={11} fill="#595959">{s.name}</text>
        </g>
      ))}
    </>
  );
}
function Pie({ title, list, w, h }: { title: string; list: Slice[]; w: number; h: number }) {
  const all = slicesOf(list);
  const [cx, cy, r] = [w / 2, h / 2 + 6, Math.min(w, h) / 2 - 48];
  const p = (a: number, k = 1) => `${cx + Math.cos(a) * r * k},${cy + Math.sin(a) * r * k}`;
  return (
    <svg data-chart="r1-share" width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: "block", direction: "ltr", fontFamily: CALIBRI }}>
      <rect x={0.5} y={0.5} width={w - 1} height={h - 1} fill="#fff" stroke="#D0D0D0" />
      <text x={w / 2} y={27} textAnchor="middle" fontSize={17} fill="#595959">{title}</text>
      {!all.some((s) => s.v > 0) && <text x={cx} y={cy} textAnchor="middle" fontSize={15} fill="#7F7F7F">مفيش مبيعات اليوم ده</text>}
      {all.map((s) => {
        const mid = (s.from + s.to) / 2;
        if (s.to - s.from < 0.0001) return null;
        return (
          <g key={s.name}>
            {s.to - s.from > TAU - 0.001 ? <circle cx={cx} cy={cy} r={r} fill={s.color} stroke={s.dark} /> : <path d={`M${cx},${cy} L${p(s.from)} A${r},${r} 0 ${s.to - s.from > Math.PI ? 1 : 0} 1 ${p(s.to)} Z`} fill={s.color} stroke={s.dark} />}
            <text x={cx + Math.cos(mid) * (r + 20)} y={cy + Math.sin(mid) * (r + 14) + 5} textAnchor="middle" fontSize={14} fill="#404040">{s.share}%</text>
          </g>
        );
      })}
      <Legend list={list} y={h - 12} w={w} />
    </svg>
  );
}
// 🥧 3D زي الإكسيل: قطع ناقص + جنب بارز قدام - the Excel 3D look: ellipse slices with an extruded front side
function Pie3D({ list, w, h }: { list: Slice[]; w: number; h: number }) {
  const all = slicesOf(list);
  const [cx, cy, rx, ry, depth] = [w / 2, h / 2 - 12, w * 0.19, h * 0.24, 17];
  const pt = (a: number, dy = 0) => `${cx + Math.cos(a) * rx},${cy + Math.sin(a) * ry + dy}`;
  // الأسامي متتركبش على بعض: كل جنب بيتوزع بالطول - labels never overlap: each side is spread vertically
  const labels = all.filter((s) => s.share > 0).map((s) => ({ ...s, mid: (s.from + s.to) / 2, y: 0 }));
  for (const right of [true, false]) {
    const side = labels.filter((l) => Math.cos(l.mid) >= 0 === right).sort((a, b) => Math.sin(a.mid) - Math.sin(b.mid));
    let min = 16;
    for (const l of side) {
      l.y = Math.max(min, cy + Math.sin(l.mid) * (ry + 22));
      min = l.y + 34;
    }
  }
  return (
    <svg data-chart="r5-split" width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: "block", direction: "ltr", fontFamily: CALIBRI }}>
      <rect width={w} height={h} fill="#fff" />
      {all.map((s) => {
        const [a, b] = [Math.max(s.from, 0), Math.min(s.to, Math.PI)];
        if (b - a < 0.0001) return null;
        return <path key={`side-${s.name}`} d={`M${pt(a)} A${rx},${ry} 0 0 1 ${pt(b)} L${pt(b, depth)} A${rx},${ry} 0 0 0 ${pt(a, depth)} Z`} fill={s.dark} />;
      })}
      {all.map((s) =>
        s.to - s.from < 0.0001 ? null : s.to - s.from > TAU - 0.001 ? (
          <ellipse key={s.name} cx={cx} cy={cy} rx={rx} ry={ry} fill={s.color} />
        ) : (
          <path key={s.name} d={`M${cx},${cy} L${pt(s.from)} A${rx},${ry} 0 ${s.to - s.from > Math.PI ? 1 : 0} 1 ${pt(s.to)} Z`} fill={s.color} stroke={s.dark} strokeWidth={0.6} />
        )
      )}
      {labels.map((l) => {
        const right = Math.cos(l.mid) >= 0;
        const x = cx + (right ? 1 : -1) * (rx + 48);
        return (
          <g key={`t-${l.name}`} fontSize={13} fill="#1F497D">
            <polyline points={`${pt(l.mid)} ${x - (right ? 1 : -1) * 28},${l.y + 6}`} fill="none" stroke="#95B3D7" />
            <text x={x} y={l.y + 2} textAnchor="middle">{l.name}</text>
            <text x={x} y={l.y + 17} textAnchor="middle">{l.share} %</text>
          </g>
        );
      })}
      <Legend list={list} y={h - 7} w={w} />
    </svg>
  );
}

// ===== 🧾 تقرير 1 و 2 =====
const TINT: Record<"r1" | "r2", [string, string][]> = {
  r1: [["#FFF2CC", "#FFE699"], ["#DEEBF7", "#BDD7EE"], ["#EDEDED", "#C9C9C9"], ["#D9E1F2", "#B4C6E7"]],
  r2: [["#FBE5D6", "#F8CBAD"], ["#E2F0D9", "#C5E0B4"], ["#F2F2F2", "#D9D9D9"], ["#DEEBF7", "#BDD7EE"], ["#FFF2CC", "#FFE699"], ["#D9E1F2", "#B4C6E7"], ["#EADCF4", "#D5B8EA"], ["#E7E6E6", "#D0CECE"]],
};
const PIE: [string, string][] = [["#9DC3E6", "#5B9BD5"], ["#A9D18E", "#70AD47"], ["#F4B183", "#ED7D31"], ["#FFD966", "#E2AC00"], ["#C9C9C9", "#8C8C8C"]];
const REP_PIE: Record<string, [string, string]> = { karim: ["#9DC3E6", "#5B9BD5"], mostafa: ["#F4B183", "#ED7D31"], islam: ["#C9C9C9", "#8C8C8C"], ibrahim: ["#FFD966", "#E2AC00"] };
const HEADS = ["عدد", "النقديه", "المتحصل", "الباقي"] as const;
const COL = ["packets", "value", "paid", "credit"] as const;

function Daily({ id, s, m, logo, hidden, coal = null }: { id: "r1" | "r2"; s: ReadySnapshot; m: NonNullable<ReportModel["r1"]>; logo: string; hidden: Set<string>; coal?: ReportModel["coal"] }) {
  const first = id === "r1";
  const W = 734; // جوه الهامش - inside the margin
  const cw = 162;
  const gap = (W - cw * 4) / 3;
  const n = m.rows.length;
  const compact = n > 5;
  const rowGap = compact ? 6 : 13;
  const rowH = Math.min(first ? 62 : 64, Math.floor((compact ? 322 : 300) / n) - rowGap);
  const oval = first ? "#ADB9CA" : "#BDD7EE";
  const box: CSSProperties = { border: "2px solid #000", background: "#fff" };
  const charts = !hidden.has(`${id}.charts`);
  const td: CSSProperties = { border: "2px solid #000", height: compact ? 36 : 41, width: "50%", fontSize: 18, padding: 0, verticalAlign: "middle", fontFamily: CALIBRI };
  const summary: [string, Cell, CSSProperties, CSSProperties][] = [
    ["اجمالي المبيعات", m.packets, {}, {}],
    ["متوسط سعر", m.avg, { background: first ? "#FFE699" : "#C5E0B4" }, {}],
    ["قيمه المبيعات", m.value, {}, {}],
    ["اجمالي التحصيل", m.paid, { background: oval }, { color: RED }],
    ["اجمالي الباقي", m.credit, {}, { color: RED }],
  ];
  return (
    <Page id={id} style={{ padding: "22px 30px 0" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logo} alt="" width={96} height={96} style={{ display: "block", width: 96, height: 96, margin: "0 auto 6px" }} />
      <div style={{ ...box, width: 236, margin: "0 auto", color: RED, fontWeight: 700, fontSize: 19, padding: "5px 0", fontFamily: CALIBRI }}>مصنع الصفوه - مصنع التعبئة</div>
      <div style={{ position: "relative", height: 132 }}>
        <div style={{ position: "absolute", top: -2, left: W / 2 - 66, width: 132, boxSizing: "border-box", ...box, fontFamily: CALIBRI, fontWeight: first ? 400 : 700 }}>
          <div style={{ borderBottom: "2px solid #000", padding: "4px 2px", fontSize: 15 }}>{first ? "تقرير يومي لمبيعات المناديب" : "تقرير يومي لمبيعات الموزعين"}</div>
          <div style={{ padding: "4px 2px", fontSize: 15 }}>
            {weekDay(s.day)} الموافق
            <br />
            <Num>{dmyDash(s.day)}</Num>
          </div>
        </div>
        {HEADS.map((h, i) => {
          const center = W - (cw / 2 + i * (cw + gap)) + (i === 1 ? 16 : i === 2 ? -16 : 0);
          return (
            <div key={h} style={{ position: "absolute", top: 12, left: center - 50, width: 100 }}>
              <div style={{ boxSizing: "border-box", width: 100, height: 76, borderRadius: "50%", background: oval, border: "1.5px solid #2F5597", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 18 }}>{h}</div>
              <svg width={100} height={28} viewBox="0 0 100 28" style={{ display: "block" }}>
                {[[27, 22], [73, 78]].map(([a, b]) => (
                  <g key={a} stroke="#5B9BD5" fill="#5B9BD5">
                    <line x1={a} y1={4} x2={b} y2={20} strokeWidth={1.2} />
                    <path d={`M${b - 4},18 L${b + 4},18 L${b},27 Z`} stroke="none" />
                  </g>
                ))}
              </svg>
            </div>
          );
        })}
      </div>
      <div style={{ position: "relative", marginTop: 6 }}>
        <div style={{ position: "absolute", left: W / 2, top: 0, bottom: 0, width: 0, borderLeft: "1.5px solid #000" }} />
        {m.rows.map((r, i) => {
          const [light, dark] = TINT[id][i % TINT[id].length];
          return (
            <div key={r.key} style={{ display: "flex", justifyContent: "space-between", marginBottom: rowGap }}>
              {COL.map((k) => (
                <div key={k} style={{ width: cw, height: rowH, background: k === "paid" ? dark : light, display: "flex", flexDirection: "column", justifyContent: "center", fontFamily: CALIBRI, lineHeight: 1.15, overflow: "hidden" }}>
                  <div style={{ fontSize: compact ? 14 : 18, fontWeight: first ? 400 : 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</div>
                  <div style={{ fontSize: compact ? 16 : 21, fontWeight: first ? 400 : 700 }}>
                    <V c={r[k]} />
                  </div>
                </div>
              ))}
            </div>
          );
        })}
        {charts && (
          <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 4 }}>
            <Bars chart={`${id}-bars`} w={360} h={compact ? 222 : 244} color={first ? "#E2AC00" : "#5B9BD5"} bold={!first} title={first ? "عدد الباكت لكل مندوب" : "قيمة مبيعات كل موزع"} bars={m.rows.map((r) => ({ name: r.name, v: first ? r.packets.v : r.value.v }))} />
            {first ? (
              <Pie w={360} h={244} title="نسبة مبيعات كل مندوب" list={m.rows.map((r, i) => { const [color, dark] = REP_PIE[r.key] ?? PIE[i % PIE.length]; return { name: r.name, v: r.value.v, color, dark }; })} />
            ) : (
              <Bars chart="r2-share" w={360} h={compact ? 222 : 244} color={["#9DC3E6", "#F4B183", "#C9C9C9", "#FFD966", "#A9D18E", "#B4C6E7", "#D5B8EA"]} title="نسبة مبيعات كل موزع" bars={m.rows.map((r, i) => ({ name: r.name, v: m.share[i], label: `${m.share[i]}%` }))} />
            )}
          </div>
        )}
      </div>
      {!hidden.has(`${id}.summary`) && (
        <table style={{ width: 340, margin: "10px auto 0", borderCollapse: "collapse", tableLayout: "fixed" }}>
          <tbody>
            <tr>
              <td colSpan={2} style={{ ...td, color: RED, fontSize: 20 }}>{first ? "بيان تفصيلي للمبيعات" : "بيان تفصيلي مبيعات الموزعين والقطاعي"}</td>
            </tr>
            {summary.map(([label, c, row, num], i) => (
              <tr key={label} style={row}>
                <td style={{ ...td, ...row, fontWeight: i === 4 ? 700 : 400 }}>{label}</td>
                <td style={{ ...td, ...row, ...num, fontSize: 20 }}>
                  <V c={c} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {/* 🛍️ شكاير المصنع لوحدها (مش في إجمالي الباكت) - the factory's sacks, apart from the packet totals */}
      {!!coal?.day.count.v && (
        <div data-coal style={{ ...box, width: 620, margin: "8px auto 0", padding: "4px 6px", fontSize: 17, fontWeight: 700, fontFamily: CALIBRI }}>
          شكاير الفحم (المصنع): <span style={{ color: RED }}><V c={coal.day.count} /></span> شيكارة بقيمة <span style={{ color: RED }}><V c={coal.day.value} /></span> جنيه — غير إجمالي الباكت
        </div>
      )}
      {!first && s.sources && (
        <div data-sources style={{ ...box, width: 620, margin: "8px auto 0", padding: "4px 6px", fontSize: 15, fontWeight: 700, fontFamily: CALIBRI }}>
          <div>بيع المصنع — قطاعي: {sideText(s.sources.retail)}</div>
          <div>بيع المصنع — المخزن الرئيسي: {sideText(s.sources.main)}</div>
        </div>
      )}
    </Page>
  );
}

// ===== 📒 تقرير 3 و 4 =====
function Debt({ id, s, m, hidden }: { id: "r3" | "r4"; s: ReadySnapshot; m: NonNullable<ReportModel["r3"]> | NonNullable<ReportModel["r4"]>; hidden: Set<string> }) {
  const reps = id === "r3";
  const last = !reps && !hidden.has("r4.last");
  // «قديم» في المناديب بيظهر بس لو فيه مديونية أقدم من الـ 3 شهور - for reps, "old" shows only when there is older debt
  const old = !reps || m.old.v !== 0;
  const W = reps ? 900 : 1010;
  const line = reps ? "3px double #1a1a1a" : "1.5px solid #000";
  const base: CSSProperties = { border: line, height: 48, padding: "0 3px", verticalAlign: "middle", fontFamily: CAMBRIA, fontWeight: 700, fontSize: 19 };
  const head: CSSProperties = { ...base, background: "#8DB4E2", fontFamily: TIMES, fontSize: 16, height: 52, lineHeight: 1.3 };
  const tot: CSSProperties = { ...base, background: "#8DB4E2", fontSize: 24, height: 50 };
  const heads = ["", ...(old ? ["قديم"] : []), ...m.months];
  const colName = reps ? 160 : 168;
  return (
    <Page id={id} style={{ padding: `${reps ? 72 : 50}px ${(1123 - W) / 2}px 0` }}>
      <table style={{ width: W, borderCollapse: reps ? "separate" : "collapse", borderSpacing: 0, tableLayout: "fixed", border: reps ? "1.5px solid #1a1a1a" : undefined }}>
        <colgroup>
          <col style={{ width: colName }} />
          {heads.slice(1).map((h) => (
            <col key={h} />
          ))}
          <col style={{ width: 150 }} />
          <col style={{ width: 118 }} />
          {last && <col style={{ width: 118 }} />}
          {last && <col style={{ width: 104 }} />}
        </colgroup>
        <tbody>
          <tr>
            <td colSpan={heads.length + 2 + (last ? 2 : 0)} style={{ ...base, background: "#C4BD97", fontFamily: TIMES, fontSize: 32, height: 58 }}>
              {reps ? "تقرير مديونية المناديب حتى يوم" : "تقرير مديونية الموزعين حتى"} <Num>{dmyDash(s.day)}</Num>
            </td>
          </tr>
          <tr>
            <td style={{ ...head, fontSize: 21 }}>{reps ? "اسم المندوب" : "الاسم"}</td>
            {heads.slice(1).map((h) => (
              <td key={h} style={head}>
                {h === "قديم" ? "قديم" : (
                  <>
                    مديونية شهر
                    <br />
                    <Num>{monthNo(h)}{h.slice(0, 4) !== s.day.slice(0, 4) ? `/${h.slice(0, 4)}` : ""}</Num>
                  </>
                )}
              </td>
            ))}
            <td style={head}>اجمالي المديونية</td>
            <td style={head}>النسبة المئوية</td>
            {last && <td style={head}>تاريخ اخر دفعه</td>}
            {last && <td style={head}>مبلغ اخر دفعه</td>}
          </tr>
          {m.rows.map((r) => (
            <tr key={r.key}>
              <td style={{ ...base, fontFamily: TIMES, whiteSpace: "nowrap" }}>{r.name}</td>
              {old && <td style={base}><V c={r.old} /></td>}
              {r.m.map((c) => (
                <td key={c.id} style={base}><V c={c} /></td>
              ))}
              <td style={{ ...base, color: RED }}><V c={r.total} /></td>
              <td style={{ ...base, color: RED }}><V c={r.share} suffix="%" underline /></td>
              {last && <td style={{ ...base, fontFamily: CALIBRI, fontWeight: 400 }}>{"lastDate" in r ? <V c={r.lastDate} /> : null}</td>}
              {last && <td style={{ ...base, fontFamily: CALIBRI, fontWeight: 400 }}>{"lastAmount" in r && r.lastAmount ? <V c={r.lastAmount} /> : null}</td>}
            </tr>
          ))}
          <tr>
            <td style={{ ...tot, background: "#fff", color: RED, fontFamily: TIMES }}>الاجمالي</td>
            {old && <td style={tot}><V c={m.old} /></td>}
            {m.m.map((c) => (
              <td key={c.id} style={tot}><V c={c} /></td>
            ))}
            <td style={{ ...tot, color: RED }}><V c={m.total} /></td>
            <td style={{ ...tot, background: "#fff", color: RED, fontSize: 21, textDecoration: "underline" }}><Num>{m.total.v ? "100%" : "0%"}</Num></td>
            {last && <td style={{ ...tot, background: "#fff" }} />}
            {last && <td style={{ ...tot, background: "#fff" }} />}
          </tr>
        </tbody>
      </table>
      {!hidden.has(`${id}.chart`) && (
        <div style={{ width: reps ? W : 800, margin: reps ? 0 : "6px auto 0", border: reps ? "1.5px solid #1a1a1a" : undefined, borderTop: reps ? 0 : undefined, boxSizing: "border-box" }}>
          <Bars grid chart={`${id}-bars`} w={reps ? W - 3 : 800} h={reps ? 268 : 250} color="#4F81BD" title={reps ? "إجمالي مديونية كل مندوب" : "إجمالي مديونية كل موزع"} bars={m.rows.map((r) => ({ name: r.name, v: r.total.v }))} />
        </div>
      )}
    </Page>
  );
}

// ===== 📊 تقرير 5 =====
const PEACH = "#FABF8F";
const SPLIT: Record<string, { name: string; pie: string; color: string; dark: string; red: boolean }> = {
  cash: { name: "خزنة", pie: "خزنة", color: "#E46C0A", dark: "#974706", red: true },
  vodafone: { name: "تحويل فودافون كاش", pie: "فودافون", color: "#F79E5E", dark: "#B65708", red: false },
  debt: { name: "مديونية", pie: "مديونية", color: "#C55A11", dark: "#7F3A08", red: false },
  instapay: { name: "انستا باي", pie: "انستا", color: "#FBCBA8", dark: "#D08B5B", red: true },
  other: { name: "تسويات على الفواتير", pie: "تسويات", color: "#FFE0B2", dark: "#C9A26B", red: false },
};
function Details({ s, m, hidden, coal }: { s: ReadySnapshot; m: NonNullable<ReportModel["r5"]>; hidden: Set<string>; coal: ReportModel["coal"] }) {
  const W = 1063;
  const extra = !!coal?.month.count.v; // سطر الشكاير زيادة: المسافات بتضيق عشان الورقة تكفي - the extra sacks line: tighter spacing so the page still fits
  const day = weekDay(s.day);
  const line = "3px double #1a1a1a";
  const td: CSSProperties = { border: line, height: 27, padding: 0, verticalAlign: "middle", fontFamily: CAMBRIA, fontWeight: 700, fontSize: 18, lineHeight: 1.1, overflow: "hidden", whiteSpace: "nowrap" };
  const label: CSSProperties = { ...td, fontFamily: TIMES, fontSize: 16 };
  const head: CSSProperties = { ...td, fontFamily: TIMES, height: 22, fontSize: 16.5 };
  const title: CSSProperties = { ...td, background: "#D9D9D9", fontFamily: TIMES, fontSize: 21, height: 29 };
  const peach: CSSProperties = { ...td, background: PEACH };
  const many = m.dists.length > 5;
  const table: CSSProperties = { width: W, borderCollapse: "separate", borderSpacing: 0, tableLayout: "fixed" };
  const band: CSSProperties = { border: line, background: "#DDD9C4", fontWeight: 700, fontSize: 17.5, height: extra ? 23 : 25, boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, whiteSpace: "nowrap" };
  const t = m.rt;
  const pair = (a: Cell, b: Cell, key: string) => [<td key={`${key}a`} style={td}><V c={a} /></td>, <td key={`${key}b`} style={peach}><V c={b} /></td>];
  return (
    <Page id="r5" style={{ padding: `${extra ? 11 : 20}px 30px 0` }}>
      <div style={{ border: "1.5px solid #1a1a1a", width: W, boxSizing: "content-box", marginInline: -1.5 }}>
        {!hidden.has("r5.reps") && (
          <table style={table}>
            <colgroup>
              <col style={{ width: 138 }} />
              {m.reps.flatMap((r) => [<col key={`${r.key}a`} />, <col key={`${r.key}b`} />])}
              <col style={{ width: 118 }} />
              <col style={{ width: 92 }} />
            </colgroup>
            <tbody>
              <tr><td colSpan={3 + m.reps.length * 2} style={title}>تقرير المناديب حتى يوم {day} <Num>{dmyDash(s.day)}</Num></td></tr>
              <tr>
                <td rowSpan={2} style={head} />
                {m.reps.map((r) => <td key={r.key} colSpan={2} style={head}>{r.name}</td>)}
                <td rowSpan={2} colSpan={2} style={{ ...head, fontSize: 19 }}>الاجمالي</td>
              </tr>
              <tr>{m.reps.flatMap((r) => [<td key={`${r.key}a`} style={head}>اليومي</td>, <td key={`${r.key}b`} style={head}>التراكمي</td>])}</tr>
              <tr>
                <td style={label}>عدد الباكت</td>
                {m.reps.flatMap((r) => pair(r.dPackets, r.cPackets, r.key))}
                <td colSpan={2} style={{ ...td, background: "#C00000", color: "#fff", fontSize: 24 }}><V c={t.packets} /></td>
              </tr>
              <tr>
                <td style={label}>المبيعات الجملة</td>
                {m.reps.flatMap((r) => [<td key={`${r.key}a`} style={td}><V c={r.wholesale} /></td>, <td key={`${r.key}b`} style={td}><Num>{r.wholesalePct}%</Num></td>])}
                <td style={td}><V c={t.wholesale} /></td>
                <td style={td}><Num>{t.wholesalePct}%</Num></td>
              </tr>
              <tr>
                <td style={label}>المبيعات القطاعي</td>
                {m.reps.flatMap((r) => [<td key={`${r.key}a`} style={{ ...td, background: "#C5D9F1" }}><V c={r.retail} /></td>, <td key={`${r.key}b`} style={{ ...td, background: "#FFFF00" }}><Num>{r.retailPct}%</Num></td>])}
                <td style={{ ...td, background: "#DCE6F1" }}><V c={t.retail} /></td>
                <td style={{ ...td, background: "#FFFF00" }}><Num>{t.retailPct}%</Num></td>
              </tr>
              <tr>
                <td style={label}>عدد الزيارات</td>
                {m.reps.flatMap((r) => pair(r.dVisits, r.cVisits, r.key))}
                <td colSpan={2} style={{ ...peach, color: RED, fontSize: 23 }}><V c={t.visits} /></td>
              </tr>
              <tr>
                <td style={label}>عدد المضغوط</td>
                {m.reps.flatMap((r) => pair(r.dPressed, r.cPressed, r.key))}
                <td colSpan={2} style={{ ...peach, color: RED, fontSize: 21 }}><V c={t.pressed} /></td>
              </tr>
              <tr>
                <td style={label}>عدد الاكياس</td>
                {m.reps.map((r, i) => <td key={r.key} colSpan={2} style={i % 2 ? td : peach}><V c={r.sacks} /></td>)}
                <td colSpan={2} style={{ ...peach, color: RED }}><V c={t.sacks} /></td>
              </tr>
            </tbody>
          </table>
        )}
        {!hidden.has("r5.dists") && (
          <table style={table}>
            <colgroup>
              <col style={{ width: 138 }} />
              {m.dists.flatMap((r) => [<col key={`${r.key}a`} />, <col key={`${r.key}b`} />])}
              <col style={{ width: 96 }} />
            </colgroup>
            <tbody>
              <tr><td colSpan={2 + m.dists.length * 2} style={title}>تقرير الموزعين حتى يوم {day} <Num>{dmyDash(s.day)}</Num></td></tr>
              <tr>
                <td style={{ ...head, background: "#C5D9F1" }}>بيان</td>
                {m.dists.map((r) => <td key={r.key} colSpan={2} style={{ ...head, fontSize: many ? 15 : 17 }}>{r.name}</td>)}
                <td rowSpan={2} style={{ ...head, fontSize: 19 }}>الاجمالي</td>
              </tr>
              <tr>
                <td rowSpan={2} style={label}>عدد الزيارات</td>
                {m.dists.flatMap((r) => [<td key={`${r.key}a`} style={head}>اليومي</td>, <td key={`${r.key}b`} style={head}>التراكمي</td>])}
              </tr>
              <tr>
                {m.dists.flatMap((r) => pair(r.dVisits, r.cVisits, r.key))}
                <td style={{ ...td, color: RED }}><V c={m.dt.visits} /></td>
              </tr>
              <tr>
                <td style={label}>عدد الباكت</td>
                {m.dists.flatMap((r) => pair(r.dPackets, r.cPackets, r.key))}
                <td style={{ ...td, background: "#C00000", color: "#fff" }}><V c={m.dt.packets} /></td>
              </tr>
              <tr>
                <td style={label}>عدد المضغوط</td>
                {m.dists.flatMap((r) => pair(r.dPressed, r.cPressed, r.key))}
                <td style={{ ...td, color: RED }}><V c={m.dt.pressed} /></td>
              </tr>
              <tr>
                <td style={label}>عدد الاكياس</td>
                {m.dists.map((r, i) => <td key={r.key} colSpan={2} style={i % 2 ? td : peach}><V c={r.sacks} /></td>)}
                <td style={{ ...td, color: RED }}><V c={m.dt.sacks} /></td>
              </tr>
            </tbody>
          </table>
        )}
        {!hidden.has("r5.bands") && (
          <>
            <div style={band}>اجمالي كمية مبيعات الباكتات للمناديب والموزعين <V c={m.packets} /> باكت</div>
            <div style={band}>متوسط عدد الباكتات المباعة خلال <V c={m.days} /> {m.days.v >= 3 && m.days.v <= 10 ? "ايام" : "يوم"} = <V c={m.perDay} /></div>
            <div style={band}>متوسط سعر البيع = <V c={m.avg} /> جنيه</div>
            <div style={band}>اجمالي مبيعات الاكياس للمناديب والموزعين والهدايا <span style={{ color: RED }}><V c={m.sacks} /></span> كيس بمتوسط سعر بيع <span style={{ color: RED }}><V c={m.sackAvg} /></span> جنيه</div>
            <div style={band}>اجمالي قيمة المبيعات للمناديب والموزعين = <V c={m.value} /> جنيها</div>
            <div style={band}>اجمالي قيمة المبيعات للمناديب = <V c={m.valueReps} /> جنيها</div>
            <div style={band}>اجمالي قيمة المبيعات للموزعين = <V c={m.valueDists} /> جنيها</div>
            {coal && extra && <div data-coal style={band}>شكاير الفحم من المصنع: <span style={{ color: RED }}><V c={coal.month.count} /></span> شيكارة بقيمة <V c={coal.month.value} /> جنيه (غير الإجمالي)</div>}
          </>
        )}
        {!hidden.has("r5.split") && (
          <div style={{ display: "flex" }}>
            <table style={{ width: 575, borderCollapse: "separate", borderSpacing: 0, tableLayout: "fixed" }}>
              <tbody>
                {m.split.map(({ key, cell, share }) => {
                  const d = SPLIT[key];
                  const h = Math.floor(136 / m.split.length);
                  return (
                    <tr key={key}>
                      <td style={{ ...label, height: h, width: "54%", fontSize: 17.5, fontFamily: CALIBRI }}>{d.name} <span style={{ color: d.red ? RED : undefined }}><V c={cell} /></span></td>
                      <td style={{ ...label, height: h, fontSize: 15.5, fontFamily: CALIBRI }}>تمثل <span style={{ color: RED, textDecoration: "underline" }}><Num>{share} %</Num></span> من اجمالي قيمة المبيعات</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <Pie3D w={W - 575} h={136} list={m.split.map(({ key, cell }) => ({ name: SPLIT[key].pie, v: cell.v, color: SPLIT[key].color, dark: SPLIT[key].dark }))} />
          </div>
        )}
      </div>
    </Page>
  );
}

export function ReportPaper({ id, s, m, logo, hidden }: { id: ReportId; s: ReadySnapshot; m: ReportModel; logo: string; hidden: Set<string> }) {
  if (id === "r1" && m.r1) return <Daily id="r1" s={s} m={m.r1} logo={logo} hidden={hidden} />;
  if (id === "r2" && m.r2) return <Daily id="r2" s={s} m={m.r2} logo={logo} hidden={hidden} coal={m.coal} />;
  if (id === "r3" && m.r3) return <Debt id="r3" s={s} m={m.r3} hidden={hidden} />;
  if (id === "r4" && m.r4) return <Debt id="r4" s={s} m={m.r4} hidden={hidden} />;
  if (id === "r5" && m.r5) return <Details s={s} m={m.r5} hidden={hidden} coal={m.coal} />;
  return null;
}
