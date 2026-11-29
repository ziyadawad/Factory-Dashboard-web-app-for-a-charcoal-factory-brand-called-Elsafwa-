"use client";

// أدوات جداول المراجعة: فلاتر (آخر شراء، المنطقة، النوع، المديونية، باكت 3 شهور، بحث)، تحديد بالماوس (ضغطة، Shift
// لمدى، سحب على خانات التحديد، Ctrl+A)، وشريط الإجراءات الجماعية
// Review table tools: filters (last purchase, area, type, debt, 3-month packets, search), mouse selection (click, Shift
// for a range, dragging over the checkboxes, Ctrl+A) and the bulk action bar

import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { normalizeArabic } from "@/lib/arabic";
import { formatNumber } from "@/lib/format";
import type { CustomerRow, DraftFields } from "@/lib/customer-types";

// ===== الفلاتر - the filters =====
export type LastKey = "" | "lt30" | "30-60" | "60-90" | "gt90" | "gt180" | "never" | "custom";
export type Filters = {
  last: LastKey;
  from: string; // "من … يوم" (custom) - from … days
  to: string; // "لـ … يوم" (custom) - to … days
  area: string; // areaKey ("-" = من غير منطقة) - areaKey ("-" = no area)
  seg: "" | "جملة" | "قطاعي";
  debt: "" | "yes" | "no";
  packets: "" | "zero" | "some";
  q: string;
};
export const NO_FILTERS: Filters = { last: "", from: "", to: "", area: "", seg: "", debt: "", packets: "", q: "" };
const LAST_CHIPS: { key: Exclude<LastKey, "" | "custom">; label: string }[] = [
  { key: "lt30", label: "أقل من 30 يوم" },
  { key: "30-60", label: "30–60 يوم" },
  { key: "60-90", label: "60–90 يوم" },
  { key: "gt90", label: "أكتر من 90 يوم" },
  { key: "gt180", label: "أكتر من 180 يوم" },
  { key: "never", label: "مشتراش خالص" },
];
export const filtersOn = (f: Filters) => !!((f.last && (f.last !== "custom" || f.from || f.to)) || f.area || f.seg || f.debt || f.packets || f.q.trim());

const digits = (v: string) => v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "");
function lastOk(r: CustomerRow, f: Filters): boolean {
  const d = r.daysSince;
  switch (f.last) {
    case "":
      return true;
    case "never":
      return d === null;
    case "lt30":
      return d !== null && d < 30;
    case "30-60":
      return d !== null && d >= 30 && d < 60;
    case "60-90":
      return d !== null && d >= 60 && d < 90;
    case "gt90":
      return d !== null && d > 90;
    case "gt180":
      return d !== null && d > 180;
    case "custom": {
      const from = f.from ? Number(digits(f.from)) : null;
      const to = f.to ? Number(digits(f.to)) : null;
      if (from === null && to === null) return true;
      if (d === null) return false;
      return (from === null || d >= from) && (to === null || d <= to);
    }
  }
}
// الفلاتر كلها مع بعض - every filter combined
export function filterRows(rows: CustomerRow[], f: Filters): CustomerRow[] {
  if (!filtersOn(f)) return rows;
  const q = normalizeArabic(f.q);
  const qDigits = digits(f.q);
  return rows.filter((r) => {
    if (!lastOk(r, f)) return false;
    if (f.area && (f.area === "-" ? r.areaKey !== "" : r.areaKey !== f.area)) return false;
    if (f.seg && r.segment !== f.seg) return false;
    if (f.debt === "yes" && !(r.debt > 0.5)) return false;
    if (f.debt === "no" && r.debt > 0.5) return false;
    if (f.packets === "zero" && r.three.packets > 0) return false;
    if (f.packets === "some" && !(r.three.packets > 0)) return false;
    if (f.q.trim()) {
      const byName = q && normalizeArabic(r.name).includes(q);
      const byMobile = qDigits.length >= 3 && digits(r.mobile ?? "").includes(qDigits);
      if (!byName && !byMobile) return false;
    }
    return true;
  });
}

export function FilterBar({ rows, value, onChange, shown }: { rows: CustomerRow[]; value: Filters; onChange: (f: Filters) => void; shown: number }) {
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => onChange({ ...value, [k]: v });
  // المناطق اللي في الجدول ده بس (الأكتر الأول) - only this table's areas (most first)
  const areas = useMemo(() => {
    const m = new Map<string, { label: string; n: number }>();
    for (const r of rows) {
      const k = r.areaKey || "-";
      const a = m.get(k) ?? { label: r.area ?? "من غير منطقة", n: 0 };
      a.n += 1;
      m.set(k, a);
    }
    return Array.from(m.entries()).sort((a, b) => b[1].n - a[1].n);
  }, [rows]);
  const chip = (on: boolean) =>
    `shrink-0 rounded-full border px-2 py-0.5 text-[12px] font-bold leading-[1.6] ${on ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder text-gray-300 hover:bg-white/5"}`;
  const sel = "shrink-0 rounded-lg border border-cardBorder bg-background px-1.5 py-0.5 text-[12px] font-bold text-gray-200 outline-none focus:border-brandOrange";
  const on = filtersOn(value);
  return (
    <div className="shrink-0 flex flex-wrap items-center gap-1.5 rounded-xl border border-cardBorder bg-background/40 px-2 py-1.5">
      <span className="text-[12px] font-bold text-gray-400">آخر شراء:</span>
      {LAST_CHIPS.map((c) => (
        <button key={c.key} type="button" onClick={() => set("last", value.last === c.key ? "" : c.key)} className={chip(value.last === c.key)} aria-pressed={value.last === c.key}>
          {c.label}
        </button>
      ))}
      <span className={`flex items-center gap-1 ${chip(value.last === "custom")}`}>
        من
        <input
          inputMode="numeric"
          value={value.from}
          onChange={(e) => onChange({ ...value, last: "custom", from: digits(e.target.value).slice(0, 4) })}
          className="w-10 bg-transparent text-center font-numbers outline-none border-b border-gray-500"
          aria-label="من كام يوم"
        />
        لـ
        <input
          inputMode="numeric"
          value={value.to}
          onChange={(e) => onChange({ ...value, last: "custom", to: digits(e.target.value).slice(0, 4) })}
          className="w-10 bg-transparent text-center font-numbers outline-none border-b border-gray-500"
          aria-label="لكام يوم"
        />
        يوم
      </span>
      <span className="mx-1 h-4 w-px bg-cardBorder" />
      <select value={value.area} onChange={(e) => set("area", e.target.value)} className={sel} aria-label="المنطقة">
        <option value="">📍 كل المناطق</option>
        {areas.map(([k, a]) => (
          <option key={k} value={k}>
            {a.label} ({a.n})
          </option>
        ))}
      </select>
      <select value={value.seg} onChange={(e) => set("seg", e.target.value as Filters["seg"])} className={sel} aria-label="النوع">
        <option value="">النوع: الكل</option>
        <option value="جملة">🏪 جملة</option>
        <option value="قطاعي">🛒 قطاعي</option>
      </select>
      <select value={value.debt} onChange={(e) => set("debt", e.target.value as Filters["debt"])} className={sel} aria-label="المديونية">
        <option value="">💰 المديونية: الكل</option>
        <option value="yes">فيه مديونية</option>
        <option value="no">من غير مديونية</option>
      </select>
      <select value={value.packets} onChange={(e) => set("packets", e.target.value as Filters["packets"])} className={sel} aria-label="باكت 3 شهور">
        <option value="">📦 باكت 3 شهور: الكل</option>
        <option value="zero">0</option>
        <option value="some">أكتر من 0</option>
      </select>
      <input
        value={value.q}
        onChange={(e) => set("q", e.target.value)}
        placeholder="🔎 اسم أو موبايل"
        className="min-w-[130px] flex-1 max-w-[220px] rounded-lg border border-cardBorder bg-background px-2 py-0.5 text-[13px] text-white outline-none focus:border-brandOrange"
      />
      <span className="ms-auto text-[12px] text-gray-400 whitespace-nowrap">
        ظاهر <span className="font-numbers font-bold text-white">{formatNumber(shown)}</span> من <span className="font-numbers">{formatNumber(rows.length)}</span>
      </span>
      {on && (
        <button type="button" onClick={() => onChange(NO_FILTERS)} className="shrink-0 rounded-lg border border-cardBorder px-2 py-0.5 text-[12px] font-bold text-gray-300 hover:bg-white/5">
          ✕ مسح الفلاتر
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
