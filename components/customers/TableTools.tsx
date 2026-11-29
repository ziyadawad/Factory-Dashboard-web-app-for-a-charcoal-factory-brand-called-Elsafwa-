"use client";

// أدوات جداول المراجعة: فلاتر (بحث + آخر شراء من أكتر من كام يوم)، تحديد بالماوس (ضغطة، Shift
// لمدى، سحب على خانات التحديد، Ctrl+A)، وشريط الإجراءات الجماعية
// Review table tools: filters (search + last purchase more than N days ago), mouse selection (click, Shift
// for a range, dragging over the checkboxes, Ctrl+A) and the bulk action bar

import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { normalizeArabic } from "@/lib/arabic";
import { formatNumber } from "@/lib/format";
import type { CustomerRow, DraftFields } from "@/lib/customer-types";

// ===== الفلاتر: بحث + "آخر شراء من أكتر من [ ] يوم" بس - the filters: search + "last purchase more than [ ] days ago" only =====
export type Filters = { q: string; over: string };
export const NO_FILTERS: Filters = { q: "", over: "" };
const OVER_CHIPS = [30, 60, 90, 180];
export const filtersOn = (f: Filters) => !!(f.q.trim() || f.over);

const digits = (v: string) => v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "");
// الاتنين مع بعض. "من أكتر من N يوم" بيشمل اللي مشتروش خالص - both combined; "more than N days" includes never bought
export function filterRows(rows: CustomerRow[], f: Filters): CustomerRow[] {
  if (!filtersOn(f)) return rows;
  const q = normalizeArabic(f.q);
  const qDigits = digits(f.q);
  const over = f.over ? Number(f.over) : null;
  return rows.filter((r) => {
    if (over !== null && r.daysSince !== null && r.daysSince <= over) return false;
    if (f.q.trim()) {
      const byName = q && normalizeArabic(r.name).includes(q);
      const byMobile = qDigits.length >= 3 && digits(r.mobile ?? "").includes(qDigits);
      if (!byName && !byMobile) return false;
    }
    return true;
  });
}

export function FilterBar({ rows, value, onChange, shown }: { rows: CustomerRow[]; value: Filters; onChange: (f: Filters) => void; shown: number }) {
  const chip = (on: boolean) =>
    `shrink-0 rounded-full border px-2 py-0.5 text-[12px] font-bold leading-[1.6] font-numbers ${on ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder text-gray-300 hover:bg-white/5"}`;
  return (
    <div className="shrink-0 flex flex-wrap items-center gap-1.5 rounded-xl border border-cardBorder bg-background/40 px-2 py-1.5">
      <input
        value={value.q}
        onChange={(e) => onChange({ ...value, q: e.target.value })}
        placeholder="🔎 اسم أو موبايل"
        className="min-w-[160px] w-[220px] rounded-lg border border-cardBorder bg-background px-2 py-0.5 text-[13px] text-white outline-none focus:border-brandOrange"
      />
      <span className="mx-1 h-4 w-px bg-cardBorder" />
      <span className="text-[12px] font-bold text-gray-400">آخر شراء من أكتر من</span>
      <input
        inputMode="numeric"
        value={value.over}
        onChange={(e) => onChange({ ...value, over: digits(e.target.value).slice(0, 4) })}
        className="w-14 rounded-lg border border-cardBorder bg-background px-1.5 py-0.5 text-center text-[13px] font-numbers text-white outline-none focus:border-brandOrange"
        aria-label="آخر شراء من أكتر من كام يوم"
      />
      <span className="text-[12px] font-bold text-gray-400">يوم</span>
      {OVER_CHIPS.map((n) => (
        <button key={n} type="button" onClick={() => onChange({ ...value, over: value.over === String(n) ? "" : String(n) })} className={chip(value.over === String(n))} aria-pressed={value.over === String(n)}>
          {n}
        </button>
      ))}
      <span className="ms-auto text-[12px] text-gray-400 whitespace-nowrap">
        ظاهر <span className="font-numbers font-bold text-white">{formatNumber(shown)}</span> من <span className="font-numbers">{formatNumber(rows.length)}</span>
      </span>
      {filtersOn(value) && (
        <button type="button" onClick={() => onChange(NO_FILTERS)} className="shrink-0 rounded-lg border border-cardBorder px-2 py-0.5 text-[12px] font-bold text-gray-300 hover:bg-white/5">
          ✕ مسح
        </button>
      )}
    </div>
  );
}

// ===== التحديد بالماوس - mouse selection =====
// ضغطة = تحديد / شيل، Shift+ضغطة = مدى من آخر ضغطة، سحب على خانات التحديد = كل اللي عدّى عليهم، Ctrl+A = كل الظاهرين
// Click = toggle, Shift+click = a range from the last click, dragging over the checkboxes = every row passed, Ctrl+A = all visible
export function useRowSelection(visibleIds: string[]) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef<number | null>(null);
  const drag = useRef<{ from: number; on: boolean; base: Set<string> } | null>(null);
  useEffect(() => {
    const up = () => (drag.current = null);
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  }, []);
  const range = (a: number, b: number) => visibleIds.slice(Math.min(a, b), Math.max(a, b) + 1);
  const onCellDown = (index: number, e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault(); // من غير تحديد نص - no text selection
    const id = visibleIds[index];
    if (!id) return;
    if (e.shiftKey && anchor.current !== null) {
      const ids = range(anchor.current, index);
      setSelected((s) => new Set([...Array.from(s), ...ids]));
      return;
    }
    const on = !selected.has(id);
    drag.current = { from: index, on, base: new Set(selected) };
    anchor.current = index;
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  };
  const onCellEnter = (index: number) => {
    const d = drag.current;
    if (!d) return;
    const n = new Set(d.base);
    for (const id of range(d.from, index)) {
      if (d.on) n.add(id);
      else n.delete(id);
    }
    setSelected(n);
  };
  const toggleKey = (index: number, e: React.KeyboardEvent) => {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    const id = visibleIds[index];
    anchor.current = index;
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };
  const visible = new Set(visibleIds);
  // المحددين والظاهرين بس (الفلتر بيشيل الباقي من الإجراءات) - selected AND visible only (filters exclude the rest)
  const ids = Array.from(selected).filter((id) => visible.has(id));
  const allOn = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const toggleAll = () => setSelected(allOn ? new Set() : new Set(visibleIds));
  const clear = useCallback(() => setSelected(new Set()), []);
  // Ctrl+A جوه الجدول - Ctrl+A inside the table
  const onTableKey = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.tagName === "INPUT" && (t as HTMLInputElement).type !== "checkbox") return;
    if (t.tagName === "TEXTAREA" || t.tagName === "SELECT") return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setSelected(new Set(visibleIds));
    } else if (e.key === "Escape") clear();
  };
  return { selected, ids, allOn, toggleAll, clear, onCellDown, onCellEnter, toggleKey, onTableKey };
}
export type RowSelection = ReturnType<typeof useRowSelection>;

// خانة التحديد في الصف (الضغط / السحب على الخانة كلها) - the row's selection cell (click / drag over the whole cell)
export function SelectCell({ sel, index, id, label, className = "" }: { sel: RowSelection; index: number; id: string; label: string; className?: string }) {
  return (
    <td
      className={`px-1.5 py-1 border-b border-cardBorder/60 text-center cursor-pointer select-none ${className}`}
      onMouseDown={(e) => sel.onCellDown(index, e)}
      onMouseEnter={() => sel.onCellEnter(index)}
    >
      <input type="checkbox" aria-label={`تحديد ${label}`} checked={sel.selected.has(id)} onChange={() => {}} onKeyDown={(e) => sel.toggleKey(index, e)} className="pointer-events-none" />
    </td>
  );
}
export function SelectAllHead({ sel, className = "" }: { sel: RowSelection; className?: string }) {
  return (
    <th className={className} style={{ width: 30 }}>
      <input type="checkbox" aria-label="تحديد كل الظاهرين" title="تحديد كل الظاهرين (Ctrl+A)" checked={sel.allOn} onChange={sel.toggleAll} />
    </th>
  );
}

// ===== شريط الإجراءات الجماعية - the bulk action bar =====
export function BulkBar({ count, children, onClear }: { count: number; children: ReactNode; onClear: () => void }) {
  if (count === 0) return null;
  return (
    <div className="shrink-0 sticky bottom-0 z-[5] flex flex-wrap items-center gap-2 rounded-2xl border border-brandOrange/50 bg-card px-3 py-2 shadow-2xl">
      <span className="font-extrabold text-white">
        <span className="font-numbers">{formatNumber(count)}</span> محددين
      </span>
      {children}
      <button type="button" onClick={onClear} className="ms-auto px-3 py-1 rounded-xl border border-cardBorder text-gray-300 hover:bg-white/5">
        إلغاء التحديد
      </button>
    </div>
  );
}
export const bulkBtn = "px-3 py-1 rounded-xl border font-bold disabled:opacity-40";
// تأكيد بالعدد قبل أي إجراء جماعي - a confirm with the count before any bulk action
export const confirmBulk = (what: string, n: number) => n > 0 && window.confirm(`${what} لـ ${formatNumber(n)} عميل (المحددين والظاهرين بالفلتر بس)؟`);

// "✏️ تعديل المنطقة / النوع للكل" - set the area / type for every selected customer
export function BulkEdit({ ids, areas, disabled, onApply }: { ids: string[]; areas: string[]; disabled?: boolean; onApply: (fields: DraftFields) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [area, setArea] = useState("");
  const [newArea, setNewArea] = useState("");
  const [seg, setSeg] = useState<"" | "جملة" | "قطاعي">("");
  const [busy, setBusy] = useState(false);
  const finalArea = area === "__new__" ? newArea.trim() : area;
  const apply = async () => {
    const fields: DraftFields = {};
    if (finalArea) fields.area = finalArea;
    if (seg) fields.segment = seg;
    if (!Object.keys(fields).length) return;
    const what = [fields.area ? `المنطقة = ${fields.area}` : "", fields.segment ? `النوع = ${fields.segment}` : ""].filter(Boolean).join(" و");
    if (!confirmBulk(`هتحط ${what}`, ids.length)) return;
    setBusy(true);
    const ok = await onApply(fields);
    setBusy(false);
    if (ok) {
      setOpen(false);
      setArea("");
      setNewArea("");
      setSeg("");
    }
  };
  const sel = "rounded-lg border border-cardBorder bg-background px-1.5 py-0.5 text-[13px] text-white outline-none focus:border-brandOrange";
  if (!open) {
    return (
      <button type="button" disabled={disabled || ids.length === 0} onClick={() => setOpen(true)} className={`${bulkBtn} border-sky-400/50 text-sky-200 hover:bg-sky-400/10`}>
        ✏️ تعديل المنطقة/النوع للكل
      </button>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-1.5 rounded-xl border border-sky-400/50 bg-sky-400/5 px-2 py-1">
      <select value={area} onChange={(e) => setArea(e.target.value)} className={sel} aria-label="المنطقة">
        <option value="">📍 المنطقة: زي ما هي</option>
        {areas.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
        <option value="__new__">➕ منطقة جديدة</option>
      </select>
      {area === "__new__" && <input autoFocus value={newArea} onChange={(e) => setNewArea(e.target.value)} placeholder="اسم المنطقة" className={`${sel} w-[130px]`} />}
      <select value={seg} onChange={(e) => setSeg(e.target.value as typeof seg)} className={sel} aria-label="النوع">
        <option value="">النوع: زي ما هو</option>
        <option value="جملة">🏪 جملة</option>
        <option value="قطاعي">🛒 قطاعي</option>
      </select>
      <button type="button" disabled={busy || (!finalArea && !seg)} onClick={apply} className={`${bulkBtn} border-sky-400 bg-sky-400/20 text-white`}>
        {busy ? "جاري الحفظ..." : `طبّق على ${formatNumber(ids.length)}`}
      </button>
      <button type="button" onClick={() => setOpen(false)} className="px-2 text-gray-400 hover:text-white" aria-label="إلغاء">
        ✕
      </button>
    </span>
  );
}
