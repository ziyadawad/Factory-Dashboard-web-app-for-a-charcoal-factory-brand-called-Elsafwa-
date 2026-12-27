"use client";

// 💳 شاشة "المدينون المتنوعون" (من كارتها في صفحة البداية، مش في التقليب): الإجمالي فوق، ودايرة لكل حساب / طرف (الاسم
// والرصيد جوه الدايرة، نفس ستايل دواير ملخص الشهر). عدد الدواير متغير: الأعمدة بتتحسب من المساحة عشان الدواير تبقى
// أكبر حاجة ممكنة، متوسطة ومن غير سكرول. البيانات من /api/debtors (نفس مفتاح رقم الكارت) كل دقيقة
// 💳 The "المدينون المتنوعون" view (from its launcher tile, not in the rotation): the total on top and one circle per
// account / party (name and balance inside, the month summary circle style). The circle count varies: columns are
// computed from the space so circles are as big as possible, centered, no scroll. Data from /api/debtors (the tile's
// own key) every minute
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import useSWR from "swr";
import { formatTime12 } from "@/lib/format";
import type { DebtorsData } from "@/lib/debtors";
import { useShareScope } from "@/lib/share-context";
import DebtorSheet from "./DebtorSheet";

export const DEBTORS_KEY = "/api/debtors";
const REFRESH_MS = 60_000;
const COLORS = ["#EAB308", "#38BDF8", "#22C55E", "#A78BFA", "#F97316", "#14B8A6", "#EC4899", "#3B82F6", "#84CC16", "#F43F5E"];
const fmt = (v: number) => Math.round(v).toLocaleString("en-US");

export const debtorsFetcher = async (url: string): Promise<DebtorsData> => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

// أنسب عدد أعمدة: أكبر قطر للدايرة في المساحة دي - the best column count: the biggest circle diameter in this space
function bestLayout(n: number, w: number, h: number, gap: number): { cols: number; size: number } {
  let best = { cols: 1, size: 0 };
  for (let cols = 1; cols <= Math.max(1, n); cols++) {
    const rows = Math.ceil(n / cols);
    const size = Math.floor(Math.min((w - (cols - 1) * gap) / cols, (h - (rows - 1) * gap) / rows));
    if (size > best.size) best = { cols, size };
  }
  return best;
}

function Ring({ frac, color }: { frac: number; color: string }) {
  const [k, setK] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setK(1));
    return () => cancelAnimationFrame(id);
  }, []);
  const width = 11;
  const r = 100 - width / 2 - 3;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 200 200" className="mc-ring-svg" aria-hidden>
      <circle cx="100" cy="100" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={width} />
      <circle
        cx="100"
        cy="100"
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - k * Math.max(0, Math.min(1, frac)))}
        className="mc-ring-arc"
        transform="rotate(-90 100 100)"
      />
    </svg>
  );
}

export default function DebtorsView() {
  const { data, error } = useSWR<DebtorsData>(DEBTORS_KEY, debtorsFetcher, {
    refreshInterval: REFRESH_MS,
    keepPreviousData: true,
    revalidateOnFocus: false,
    revalidateOnMount: true,
    errorRetryInterval: 30_000,
  });
  const items = data?.items ?? [];
  // الضغط على دايرة = تفاصيلها (مش على لينك المشاركة) - a tap on a circle opens its details (not on a share link)
  const [open, setOpen] = useState<string | null>(null);
  const clickable = !useShareScope() && data?.mode === "parties";
  const max = Math.max(1, ...items.map((i) => Math.abs(i.balance)));

  // الأعمدة والمقاس من مساحة الشبكة - columns and size from the grid's space
  const gridRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0, mobile: false });
  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight, mobile: !!el.closest(".m-view") });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // 📱 الموبايل: الصفحة بتنزل بالسكرول ومفيش ارتفاع ثابت، فالأعمدة من العرض بس - mobile: the page scrolls and has no fixed height, so columns come from the width alone
  const gap = box.mobile ? 10 : Math.max(10, Math.round(box.h * 0.02));
  const phoneCols = box.w < 560 ? 2 : box.w < 900 ? 3 : 4;
  const { cols, size } = box.mobile ? { cols: phoneCols, size: Math.floor((box.w - (phoneCols - 1) * gap) / phoneCols) } : bestLayout(items.length, box.w, box.h, gap);

  return (
    <div className="ms-root">
      <div className="dv-bar">
        <span className="ms-bar-title">💳 المدينون المتنوعون</span>
        <span className="dv-total">
          <span className="dv-total-label">الإجمالي</span>
          <b dir="ltr" className={`font-numbers${data && data.total < 0 ? " is-neg" : ""}`}>{data ? fmt(data.total) : error ? "—" : "…"}</b>
          <span className="dv-total-unit">ج.م</span>
        </span>
        {data && <span className="ms-bar-updated">لحد النهارده · آخر تحديث {formatTime12(data.updatedAt)}</span>}
      </div>
      <div ref={gridRef} className="dv-grid" style={{ flex: box.mobile ? "none" : undefined, "--gap": `${gap}px`, "--cols": cols, "--size": `${size}px` } as CSSProperties}>
        {!data && !error && <span className="lt-skel" aria-busy="true" />}
        {data && items.length === 0 && <span className="dv-empty">مفيش أرصدة</span>}
        <div className="dv-wrap">
        {size > 0 &&
          items.map((item, i) => {
            const color = COLORS[i % COLORS.length];
            const value = fmt(item.balance);
            return (
              <div key={item.name} className="dv-cell" style={{ "--accent": color, "--i": i, cursor: clickable ? "pointer" : undefined } as CSSProperties} {...(clickable && { role: "button", tabIndex: 0, "aria-label": `تفاصيل ${item.name}`, onClick: () => setOpen(item.name), onKeyDown: (e: KeyboardEvent) => e.key === "Enter" && setOpen(item.name) })}>
                <div className="mc-ring">
                  <span aria-hidden className="mc-ring-glow" />
                  <Ring frac={Math.abs(item.balance) / max} color={color} />
                  <div className="dv-center">
                    <span className={`dv-name${item.name.length > 14 ? " is-long" : ""}`}>{item.name}</span>
                    <b dir="ltr" className={`dv-value font-numbers${item.balance < 0 ? " is-neg" : ""}`} style={{ "--len": Math.max(value.length, 5) } as CSSProperties}>
                      {value}
                    </b>
                    <span className="mc-unit">ج.م</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {open && <DebtorSheet party={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
