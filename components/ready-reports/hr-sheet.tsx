"use client";

// 🎨 شكل ورقة الـ HR الواحد: إطار مزدوج برتقالي/دهبي، هيدر، كارت العنوان، ملخص، علامة مائية، توقيعات وترقيم. كل تقارير الـ HR بتتحط جواه.
// ستايل inline كله عشان التصدير، ومقاس A4 ثابت. الألوان متختارة تتقري في الطباعة الأبيض وأسود
// The one look of every HR paper: a double orange/gold frame, header, title badge, summary, watermark, signatures and page number. All
// inline styles for the export, on a fixed A4. The colours stay readable when printed in black and white
import type { CSSProperties, ReactNode } from "react";
import { formatTime12 } from "@/lib/format";

export const TALL = { w: 794, h: 1123 };
export const WIDE = { w: 1123, h: 794 };
export const FONT = "'Cairo Variable', 'Cairo Numbers', Arial, sans-serif";
export const INK = { navy: "#1B2747", orange: "#DD6512", gold: "#D99A1E", tint: "#FCE6CF", zebra: "#F8F4EE", line: "#B4AA9B", soft: "#5A6275" };
// حاضر / غايب / إجازة / نص يوم / راحة. الغياب غامق وخطه أبيض عشان يبان في الأبيض وأسود كمان - absence is dark with white text so it
// stands out in black and white too
export const TONE = {
  present: { background: "#DDF3E3", color: "#0B5E2B" },
  absent: { background: "#BF2222", color: "#FFFFFF" },
  leave: { background: "#D6E4FB", color: "#173F8A" },
  half: { background: "#FFE2A6", color: "#7A3F00" },
  quarter: { background: "#E4D7FB", color: "#4A1D96" },
  off: { background: "#ECEDF0", color: "#4B5365" },
  over: { background: "#FDEBD8", color: "#9A3F00" },
  plain: { background: "#FFFFFF", color: INK.navy },
} as const;
export type ToneId = keyof typeof TONE;
export interface Stat { label: string; value: string | number; tone: ToneId; note?: string }

export const Ltr = ({ children }: { children: ReactNode }) => <span dir="ltr" style={{ unicodeBidi: "isolate", whiteSpace: "nowrap" }}>{children}</span>;
export const slashDate = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

// المساحة الفاضية للجدول جوه كل مقاس - the room left for the content in each size
const PAD = 28;
export const BODY = { tall: { w: TALL.w - PAD * 2, h: 846 }, wide: { w: WIDE.w - PAD * 2, h: 566 } };
const HEAD = 86;
const FOOT = 74;
const SIGNS = ["الموارد البشرية", "مدير المصنع", "المدير العام"];

// ===== الجدول - the table =====
export const cell = (height: number, extra: CSSProperties = {}): CSSProperties => ({ border: `1px solid ${INK.line}`, height, padding: "0 4px", lineHeight: 1.05, overflow: "hidden", whiteSpace: "nowrap", ...extra });
export const headCell = (height: number, extra: CSSProperties = {}): CSSProperties => cell(height, { background: INK.navy, color: "#fff", fontWeight: 800, border: "1px solid #46527A", ...extra });
export const barCell = (height: number, extra: CSSProperties = {}): CSSProperties => cell(height, { background: INK.tint, color: INK.navy, fontWeight: 800, boxShadow: `inset 6px 0 0 ${INK.orange}, inset -6px 0 0 ${INK.orange}`, ...extra });
export const totalCell = (height: number, extra: CSSProperties = {}): CSSProperties => cell(height, { background: "#F6D3AC", color: INK.navy, fontWeight: 800, borderTop: `2px solid ${INK.orange}`, ...extra });
export const zebra = (i: number): CSSProperties => ({ background: i % 2 ? INK.zebra : "#fff" });
export const tableStyle: CSSProperties = { width: "calc(100% - 4px)", margin: "0 2px", borderCollapse: "collapse", tableLayout: "fixed", border: `2px solid ${INK.navy}` };

function Stats({ list, wide }: { list: Stat[]; wide: boolean }) {
  return (
    <div data-paper-stats style={{ display: "flex", gap: wide ? 6 : 8, ...(wide ? { flex: 1, minWidth: 0, justifyContent: "center" } : { height: 42, marginTop: 7 }) }}>
      {list.map((s) => (
        <div key={s.label} data-stat={s.label} style={{ ...TONE[s.tone], flex: wide ? "0 1 auto" : 1, minWidth: wide ? 64 : 0, border: `1.5px solid ${s.tone === "absent" ? "#8E1414" : TONE[s.tone].color}`, borderRadius: 9, display: "flex", flexDirection: wide ? "column" : "row", alignItems: "center", justifyContent: "center", gap: wide ? 0 : 7, padding: wide ? "3px 9px" : "0 6px", whiteSpace: "nowrap" }}>
          <b style={{ fontSize: wide ? (String(s.value).length > 7 ? 15.5 : 18) : 20, fontWeight: 900, lineHeight: 1.35 }}><Ltr>{s.value}</Ltr></b>
          <span style={{ fontSize: wide ? 11.5 : 13, fontWeight: 700, lineHeight: 1.35 }}>{s.label}{s.note && <span style={{ fontWeight: 600 }}> {s.note}</span>}</span>
        </div>
      ))}
    </div>
  );
}

export interface SheetProps {
  size: typeof TALL;
  logo: string;
  title: string;
  sub?: string; // تحت العنوان: المصنع أو الشهر - under the title: the factory or the month
  date: ReactNode;
  stats: Stat[];
  page?: number;
  pages?: number;
  signs?: string[]; // التوقيعات (الـ 3 لو مش مكتوبة) - the signatures (all three by default)
  children: ReactNode;
}
export function HrSheet({ size, logo, title, sub, date, stats, page = 1, pages = 1, signs = SIGNS, children }: SheetProps) {
  const wide = size.w > size.h;
  const now = new Date();
  const today = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", day: "2-digit", month: "2-digit", year: "numeric" }).format(now);
  const mark = wide ? 430 : 560;
  return (
    <div data-hr-sheet dir="rtl" lang="ar" style={{ position: "relative", width: size.w, height: size.h, overflow: "hidden", boxSizing: "border-box", background: "#fff", color: "#111827", fontFamily: FONT, fontSize: 14, fontWeight: 600, lineHeight: 1.2, letterSpacing: 0, textAlign: "center", padding: `${PAD - 2}px ${PAD}px 0` }}>
      {/* الإطار: برتقالي تقيل برّه ودهبي رفيع جوه - the frame: a heavier orange line outside, a thin gold one inside */}
      <div style={{ position: "absolute", inset: 14, border: `2.5px solid ${INK.orange}`, borderRadius: 6 }} />
      <div style={{ position: "absolute", inset: 19.5, border: `1px solid ${INK.gold}`, borderRadius: 3 }} />
      <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 14, height: HEAD, borderBottom: `3px solid ${INK.orange}`, boxSizing: "border-box", paddingBottom: 5 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo} alt="" width={48} height={78} style={{ width: 48, height: 78, objectFit: "contain", flexShrink: 0 }} />
        <div style={{ textAlign: "right", whiteSpace: "nowrap", flexShrink: 0 }}>
          <div style={{ fontWeight: 900, fontSize: 16.5, lineHeight: 1.5, color: INK.navy }}>مصنع الصفوة لإنتاج الفحم النباتي</div>
          <div dir="ltr" style={{ fontWeight: 700, fontSize: 11.5, lineHeight: 1.45, color: INK.soft, textAlign: "right" }}>Alsafwa for producing charcoal</div>
          <div style={{ fontWeight: 800, fontSize: 13, lineHeight: 1.5, color: "#A84604" }}>إدارة الموارد البشرية</div>
        </div>
        {wide ? <Stats list={stats} wide /> : <span style={{ flex: 1 }} />}
        <div data-paper-badge style={{ flexShrink: 0, minWidth: 196, maxWidth: wide ? 300 : 330, background: INK.navy, color: "#fff", borderRadius: 12, border: `2px solid ${INK.gold}`, padding: "5px 14px" }}>
          <div style={{ fontWeight: 900, fontSize: title.length > 26 ? 15 : 17, lineHeight: 1.45, whiteSpace: "nowrap" }}>{title}</div>
          {sub && <div style={{ fontWeight: 700, fontSize: 11.5, lineHeight: 1.4 }}>{sub}</div>}
          <div style={{ fontWeight: 800, fontSize: 13.5, lineHeight: 1.45, color: "#FFD58A", whiteSpace: "nowrap" }}>{date}</div>
        </div>
      </div>
      {!wide && <Stats list={stats} wide={false} />}
      <div data-paper-body style={{ position: "relative", marginTop: 8, height: wide ? BODY.wide.h : BODY.tall.h, overflow: "hidden" }}>{children}</div>
      {/* فوق الجدول وخفيفة جدا عشان الصفوف الملونة متخبيهاش - above the table and very light, so the coloured rows don't hide it */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logo} alt="" data-watermark style={{ position: "absolute", width: mark * 0.62, height: mark, objectFit: "contain", top: (size.h - mark) / 2 + 20, left: (size.w - mark * 0.62) / 2, opacity: 0.055, pointerEvents: "none" }} />
      <div data-signs style={{ position: "absolute", bottom: PAD - 4, left: PAD, right: PAD, height: FOOT }}>
        <div style={{ display: "flex", justifyContent: "space-around" }}>
          {signs.map((s) => (
            <div key={s} style={{ width: 190 }}>
              <div style={{ fontWeight: 800, fontSize: 13, lineHeight: 1.4, color: INK.navy }}>{s}</div>
              <div style={{ height: 27, borderBottom: "1.5px dotted #333" }} />
            </div>
          ))}
        </div>
        <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, display: "flex", justifyContent: "space-between", borderTop: `1px solid ${INK.gold}`, paddingTop: 2, fontSize: 10.5, fontWeight: 700, lineHeight: 1.5, color: INK.soft }}>
          <span data-page-no>صفحة {page} من {pages}</span>
          <span>القليوبية - مركز الخانكة - منطقة الصفا الصناعية</span>
          <span suppressHydrationWarning>وقت الطباعة: <Ltr>{today}</Ltr> — {formatTime12(now)}</span>
        </div>
      </div>
    </div>
  );
}
