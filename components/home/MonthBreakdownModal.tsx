"use client";

// بوب أب تفاصيل دايرة من ملخص الشهر: بيفتح تحت الهيدر (🏠 باين)، العنوان = اسم الدايرة + إجماليها، وتحته الأجزاء من
// الكبير للصغير (الاسم، المبلغ، النسبة، شريط رفيع بلون الدايرة). دوسة على جزء = آخر 50 حركة وراه (التاريخ، رقم المستند،
// الوصف، المبلغ). "غير مصنف" = الفرق، آخر صف ودايما باين. قراية بس. بيتقفل بـ ✕ أو دوسة برا أو Esc
// The month summary circle popup: opens below the header (🏠 visible); title = the circle name + its total, then the
// parts big → small (name, amount, share, a thin bar in the circle color). Tapping a part = the latest 50 entries
// behind it (date, document no., description, amount). "غير مصنف" = the difference, last row, always shown.
// Read-only. Closes with ✕, a tap outside or Esc
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import useSWR from "swr";
import { X } from "lucide-react";
import { breakdownKey, fetchBreakdown } from "@/lib/month-breakdown-client";
import type { BreakdownId, BreakdownPart, MonthBreakdown } from "@/lib/month-breakdown-types";

const fmt = (v: number, decimals = 0) => v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
const shortDate = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;

export interface BreakdownTarget {
  id: BreakdownId;
  title: string;
  color: string;
  art: ReactNode;
  circleValue: number | null; // رقم الدايرة في الصفحة - the circle's number on the page
  decimals: number;
}

function PartRow({ part, total, max, decimals, unit, open, onToggle }: { part: BreakdownPart; total: number; max: number; decimals: number; unit: string; open: boolean; onToggle: () => void }) {
  const share = total !== 0 ? (part.value / total) * 100 : null;
  const width = max > 0 ? Math.max(1.5, (Math.abs(part.value) / max) * 100) : 0;
  return (
    <li className={`mb-part${part.unclassified ? " is-loose" : ""}${part.value < 0 ? " is-neg" : ""}${open ? " is-open" : ""}`}>
      <button type="button" className="mb-row" onClick={onToggle} aria-expanded={open}>
        <span className="mb-name">
          <span className="mb-caret" aria-hidden>
            {open ? "▾" : "◂"}
          </span>
          {part.unclassified ? "⚠️ " : ""}
          {part.name}
        </span>
        <span className="mb-amount font-numbers" dir="ltr">
          {fmt(part.value, decimals)}
          <small> {unit}</small>
        </span>
        <span className="mb-share font-numbers" dir="ltr">
          {share === null ? "—" : `${fmt(share, Math.abs(share) < 10 ? 1 : 0)}%`}
        </span>
        <span className="mb-bar" aria-hidden>
          <span style={{ width: `${width}%` }} />
        </span>
      </button>
      {open && (
        <div className="mb-entries">
          {part.entries.length === 0 ? (
            <p className="mb-empty">{part.unclassified ? "الفرق ده مش راجع لحركة معينة (فرق بين المصادر)" : "مفيش حركات"}</p>
          ) : (
            <>
              <table>
                <thead>
                  <tr>
                    <th>التاريخ</th>
                    <th>رقم المستند</th>
                    <th>الوصف</th>
                    <th>{unit}</th>
                  </tr>
                </thead>
                <tbody>
                  {part.entries.map((e) => (
                    <tr key={e.doc}>
                      <td className="font-numbers">{shortDate(e.date)}</td>
                      <td className="font-numbers mb-doc" dir="ltr">
                        {e.doc}
                      </td>
                      <td className="mb-desc">{e.desc || "—"}</td>
                      <td className={`font-numbers mb-val${e.value < 0 ? " is-neg" : ""}`} dir="ltr">
                        {fmt(e.value, decimals)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {part.count > part.entries.length && (
                <p className="mb-more">
                  آخر <b className="font-numbers">{part.entries.length}</b> من <b className="font-numbers">{fmt(part.count)}</b> حركة
                </p>
              )}
            </>
          )}
        </div>
      )}
    </li>
  );
}

export default function MonthBreakdownModal({
  month,
  target,
  summaryUpdatedAt,
  onSummaryStale,
  onClose,
}: {
  month: string;
  target: BreakdownTarget;
  summaryUpdatedAt: string | null;
  onSummaryStale: () => void; // التفاصيل أحدث من رقم الدايرة: هات الملخص من جديد - the breakdown is newer than the circle: reload the summary
  onClose: () => void;
}) {
  const key = breakdownKey(month, target.id);
  const { data, error, isLoading, mutate } = useSWR<MonthBreakdown>(key, fetchBreakdown, { revalidateOnFocus: false, keepPreviousData: false, errorRetryCount: 1 });
  const [tab, setTab] = useState(0);
  const [openPart, setOpenPart] = useState<string | null>(null);
  const b = data && data.month === month && data.id === target.id ? data : undefined;

  // Esc = قفل - Esc closes
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // الإجمالي لازم يساوي رقم الدايرة: لو مختلفين، الأقدم فيهم بيتجاب من جديد (مرة واحدة)
  // The total must equal the circle: when they differ the older one is reloaded (once)
  const synced = useRef(false);
  useEffect(() => {
    if (!b || synced.current || target.circleValue === null || b.total === target.circleValue) return;
    synced.current = true;
    if (summaryUpdatedAt && b.updatedAt < summaryUpdatedAt) mutate(fetchBreakdown(`${key}&fresh=1`), { revalidate: false });
    else onSummaryStale();
  }, [b, target.circleValue, summaryUpdatedAt, key, mutate, onSummaryStale]);

  const tabs = b?.tabs ?? [];
  const current = tabs[Math.min(tab, Math.max(0, tabs.length - 1))];
  const parts = current?.parts ?? [];
  const max = Math.max(0, ...parts.map((p) => Math.abs(p.value)));
  const total = b?.total ?? target.circleValue;
  const decimals = b?.decimals ?? target.decimals;

  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/75 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label={target.title}>
      <div className="mb-card" style={{ "--accent": target.color } as CSSProperties} onClick={(e) => e.stopPropagation()}>
        <div className="mb-head">
          <span className="mb-art">{target.art}</span>
          <div className="mb-titles">
            <h2 className="mb-title">{target.title}</h2>
            <span className="mb-sub">
              {b ? (
                <>
                  <span className="font-numbers" dir="ltr">
                    {shortDate(b.from)} → {shortDate(b.to)}
                  </span>
                  {b.note ? ` · ${b.note}` : ""}
                </>
              ) : (
                " "
              )}
            </span>
          </div>
          <div className="mb-total">
            <b className="font-numbers" dir="ltr">
              {total === null || total === undefined ? "—" : fmt(total, decimals)}
            </b>
            <span>{b?.unit ?? ""}</span>
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="mb-close">
            <X size={30} />
          </button>
        </div>

        {tabs.length > 1 && (
          <div className="mb-tabs" role="tablist">
            {tabs.map((t, i) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={t === current}
                className={`mb-tab${t === current ? " is-on" : ""}`}
                onClick={() => {
                  setTab(i);
                  setOpenPart(null);
                }}
              >
                {t.title}
              </button>
            ))}
          </div>
        )}

        <div className="mb-body">
          {!b && (isLoading || !error) ? (
            <ul className="mb-list" aria-busy="true">
              {Array.from({ length: 6 }, (_, i) => (
                <li key={i} className="mb-part">
                  <span className="lt-skel mb-skel" />
                </li>
              ))}
            </ul>
          ) : !b ? (
            <div className="mb-error">
              <p>مقدرناش نجيب التفاصيل من ERPNext دلوقتي</p>
              <button type="button" className="mb-tab is-on" onClick={() => mutate()}>
                حاول تاني
              </button>
            </div>
          ) : parts.length === 0 ? (
            <p className="mb-empty">مفيش حركات في الفترة دي</p>
          ) : (
            <ul className="mb-list">
              {parts.map((p) => (
                <PartRow
                  key={p.name}
                  part={p}
                  total={b.total}
                  max={max}
                  decimals={b.decimals}
                  unit={b.unit}
                  open={openPart === p.name}
                  onToggle={() => setOpenPart((o) => (o === p.name ? null : p.name))}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
