"use client";

// أدوات كل خط: "🛠️ المراجعة" (بتتحسب من الداتا، 5 تابات)، قرارات الشيت / أكتر من مندوب، و"🖨️ تقرير الخط"
// Per-route tools: the review (sheet / several reps), the basket (computed from the data, 5 tabs), and the printable report

import { Fragment, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Printer, Search, Check, X } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import { formatNumber, formatTime12 } from "@/lib/format";
import { isMisfit } from "@/lib/customer-insights";
import type { CustomerRow, CustomersRep, DraftEntry, DraftFields, ReviewEntry, SheetConflict, SheetMissing } from "@/lib/customer-types";
import { BASKET_TABS, type BasketTab } from "@/lib/customer-basket";
import { storedErrorAr } from "@/lib/erp-errors";
import { fmtDate, N, RepChip } from "./common";
import RepAvatar from "../RepAvatar";
import { BulkBar, bulkBtn, BulkEdit, confirmBulk, FilterBar, filterRows, NO_FILTERS, SelectAllHead, SelectCell, useRowSelection, type Filters } from "./TableTools";
import AreaCombobox from "./AreaCombobox";
import GovernorateSelect from "./GovernorateSelect";

const cfg = dashboardConfig.customers;
const REVIEWER_KEY = "elsafwa:reviewer";
export const reviewerName = () => {
  try {
    return window.localStorage.getItem(REVIEWER_KEY) ?? "";
  } catch {
    return "";
  }
};

// ===== المشاكل - the problems =====
export type IssueKey = "address" | "mobile" | "area" | "inactive" | "conflict";
export const ISSUES: { key: IssueKey; icon: string; label: string }[] = [
  { key: "address", icon: "❌", label: "من غير عنوان / مكان" },
  { key: "mobile", icon: "☎️", label: "من غير رقم موبايل" },
  { key: "area", icon: "📍", label: "من غير منطقة" },
  { key: "inactive", icon: "⏸", label: `مش نشط / متوقف (مشتراش آخر ${cfg.status.activeDays} يوم)` },
  { key: "conflict", icon: "🔀", label: "اشترى من أكتر من مندوب" },
];

// routeRows = عملاء الخط، all = كل العملاء (المتعارضين اللي بيلمسوا الخط ده) - the route's customers; all = for conflicts
export function routeIssues(routeRows: CustomerRow[], all: CustomerRow[], repId: string): Record<IssueKey, CustomerRow[]> {
  return {
    address: routeRows.filter((r) => !r.address && !r.gps),
    mobile: routeRows.filter((r) => !r.mobile),
    area: routeRows.filter((r) => !r.areaKey),
    inactive: routeRows.filter((r) => r.activity !== "active"),
    // + المتثبت على الخط ده ومندوب تاني عمل له فاتورة *بعد* التثبيت (الفواتير القديمة مش بتعمل مشكلة) - + pinned here with a new invoice from another rep after the pin
    conflict: all.filter((r) => (isMisfit(r) && r.reps.length > 1 && r.reps.includes(repId)) || (!!r.newRepAfterPin && r.repId === repId)),
  };
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const statusText = (r: CustomerRow, _inactiveDays: number) =>
  r.isNew ? "جديد" : r.activity === "active" ? "نشط" : r.activity === "notActive" ? "مش نشط" : r.daysSince === null ? "متوقف (مشتراش)" : "متوقف";
const lastText = (r: CustomerRow) => (r.lastDate ? `${fmtDate(r.lastDate)} (${r.daysSince} يوم)` : "—");

// ===== التعديل جوه الجدول: بيتكتب في ERPNext على طول (اللي فشل بيفضل مستني بـ ⚠) - inline editing: written to ERPNext at once (a failure stays pending with ⚠) =====
export type DraftApi = {
  map: Map<string, DraftEntry>;
  areas: string[]; // المناطق الموجودة (Territory + اللي في الداتا) - existing areas
  enabled: boolean;
  // ✏️ التعديل مش بيتحفظ لوحده: بيتحط هنا (أصفر) لحد «💾 حفظ» - an edit is not saved by itself: staged here (amber) until «💾 حفظ»
  staged: Map<string, DraftFields>;
  stage: (id: string, fields: DraftFields) => void;
  commit: (id: string) => Promise<boolean>; // 💾 حفظ تعديلات العميل ده في ERPNext - save this customer's staged edits
  discard: (id: string, key?: FieldKey) => void; // إلغاء - discard
  save: (id: string, fields: DraftFields) => Promise<boolean>;
  saveMany: (ids: string[], fields: DraftFields) => Promise<boolean>; // نفس التعديل لكذا عميل - the same edit for many
  undo: (id: string) => void;
};
type FieldKey = keyof DraftFields;
export const mobileOk = (v: string) => v === "" || /^01\d{9}$/.test(v);
const digitsOnly = (v: string) => v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "");
const currentOf = (r: CustomerRow, k: FieldKey): string =>
  k === "mobile"
    ? r.mobile ?? ""
    : k === "area"
      ? r.area ?? ""
      : k === "address"
        ? r.addr?.line1 || r.address || ""
        : k === "governorate"
          ? r.addr?.state ?? ""
          : k === "rep"
            ? r.repId ?? ""
            : r.segment;

// مدخل حقل واحد: موبايل / منطقة (combobox + create-new) / عنوان / محافظة (dropdown) / جملة-قطاعي - one field input
// onCommit = حفظ تلقائي: المدخل لما يسيبه أو Enter، والقايمة أول ما تتغير - auto-save: inputs on blur / Enter, selects on change
function FieldInput({ k, value, areas, onChange, onEnter, onCommit, autoFocus = false }: {
  k: FieldKey; value: string; areas: string[]; onChange: (v: string) => void; onEnter?: () => void; onCommit?: (v: string) => void; autoFocus?: boolean;
}) {
  const base = "w-full min-w-[120px] px-2 py-0.5 rounded-lg border bg-background text-white text-[13px] outline-none focus:border-brandOrange";
  const key = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    onEnter?.();
    onCommit?.((e.target as HTMLInputElement).value);
  };
  if (k === "segment") {
    return (
      <select autoFocus={autoFocus} value={value} onChange={(e) => (onChange(e.target.value), onCommit?.(e.target.value))} className={`${base} border-cardBorder`}>
        <option value="جملة">🏪 جملة</option>
        <option value="قطاعي">🛒 قطاعي</option>
      </select>
    );
  }
  if (k === "area") {
    return (
      <AreaCombobox
        value={value}
        areas={areas}
        onChange={(v) => {
          onChange(v);
          onCommit?.(v);
        }}
        onCreate={(newArea) => {
          // New area will be saved as draft and synced to ERPNext Territory
          onChange(newArea);
          onCommit?.(newArea);
        }}
        placeholder="— اختار المنطقة —"
        autoFocus={autoFocus}
        className={base}
      />
    );
  }
  if (k === "governorate") {
    return (
      <GovernorateSelect
        value={value}
        onChange={(v) => {
          onChange(v);
          onCommit?.(v);
        }}
        placeholder="اختر المحافظة"
        autoFocus={autoFocus}
        className={base}
      />
    );
  }
  const bad = k === "mobile" && !mobileOk(value);
  return (
    <input
      autoFocus={autoFocus}
      dir={k === "mobile" ? "ltr" : undefined}
      inputMode={k === "mobile" ? "numeric" : undefined}
      value={value}
      placeholder={k === "mobile" ? "01xxxxxxxxx" : "العنوان بالتفصيل"}
      onChange={(e) => onChange(k === "mobile" ? digitsOnly(e.target.value).slice(0, 11) : e.target.value)}
      onKeyDown={key}
      onBlur={(e) => onCommit?.(e.target.value)}
      className={`${base} ${bad ? "border-statusRed" : "border-cardBorder"} ${k === "mobile" ? "font-numbers" : ""}`}
    />
  );
}

// خانة قابلة للتعديل: الضغط بيفتح المدخل، وبيتحفظ لوحده (بره / Enter / اختيار من القايمة)، Esc = إلغاء
// المتعدل: نص كهرماني + ↶ صغيرة جوه الخانة. من الشيت: نص أزرق فاتح + 📄 (من غير إطار)
// An editable value: a click opens the input; it saves by itself (blur / Enter / picking), Esc cancels.
// Edited = amber text + a small ↶ inside the cell. From the sheet = light-blue text + 📄 (no box)
function EditValue({ r, k, api, clamp = false }: { r: CustomerRow; k: FieldKey; api: DraftApi; clamp?: boolean }) {
  const draft = api.map.get(r.id);
  const drafted = draft?.fields[k];
  // ✏️ تعديل لسه متحفظش (أصفر + 💾 / ✕) - an edit not saved yet (amber + 💾 / ✕)
  const staged = api.staged.get(r.id)?.[k];
  const saved = drafted ?? currentOf(r, k);
  const shown = staged ?? saved;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(shown);
  const [err, setErr] = useState("");
  const done = useRef(false); // اتحفظ أو اتلغى (عشان الـ blur ميحفظش تاني) - saved or cancelled (so blur doesn't save again)
  const commit = async (v: string) => {
    if (done.current) return;
    if (k === "mobile" && !mobileOk(v)) {
      setErr("لازم 11 رقم ويبدأ بـ 01");
      return;
    }
    done.current = true;
    // مش بيتكتب في ERPNext هنا: بيتحط مستني «💾 حفظ» (ولو رجع زي ما كان = التعديل بيتشال)
    // Not written to ERPNext here: staged until «💾 حفظ» (back to what it was = the edit is dropped)
    if (v.trim() === saved.trim()) api.discard(r.id, k);
    else api.stage(r.id, { [k]: v.trim() } as DraftFields);
    setEditing(false);
  };
  if (editing) {
    return (
      <div
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            done.current = true;
            setEditing(false);
          }
        }}
      >
        <FieldInput k={k} value={value} areas={api.areas} onChange={(v) => (setValue(v), setErr(""))} onCommit={commit} autoFocus />
        {err && <p className="text-[11px] text-statusRed">{err}</p>}
      </div>
    );
  }
  const mismatch = draft?.mismatch?.[k];
  const fromSheet = drafted !== undefined && !!draft?.sheet?.includes(k);
  const edited = drafted !== undefined && !fromSheet;
  return (
    <div className={`min-w-0 ${staged !== undefined ? "rounded-lg bg-statusAmber/15 ring-1 ring-statusAmber/60 px-1" : ""}`}>
    <div className="flex items-center justify-center gap-1 min-w-0">
      <button
        type="button"
        disabled={!api.enabled}
        onClick={() => {
          done.current = false;
          setValue(shown);
          setErr("");
          setEditing(true);
        }}
        title={
          fromSheet
            ? `من الشيت (مستني تأكيدك) — في ERPNext: ${currentOf(r, k) || "فاضي"}`
            : edited
              ? `متعدل ولسه متسجلش في ERPNext${draft?.error ? ` (${draft.error})` : ""} — في ERPNext: ${currentOf(r, k) || "—"}`
              : shown
                ? `${shown} — اضغط عشان تعدّل`
                : "اضغط عشان تعدّل"
        }
        className={`min-w-0 max-w-full text-start leading-snug hover:underline decoration-dotted underline-offset-4 ${clamp ? "line-clamp-2 break-words" : "truncate"} ${
          staged !== undefined ? "text-statusAmber font-extrabold" : fromSheet ? "text-sky-300" : edited ? "text-statusAmber font-bold" : shown ? "text-gray-300" : "text-statusRed"
        } ${k === "mobile" ? "font-numbers" : ""}`}
        dir={k === "mobile" && shown ? "ltr" : undefined}
      >
        {fromSheet && <span className="me-1 text-[11px] opacity-80">📄</span>}
        {shown || "—"}
      </button>
      {staged !== undefined && (
        <>
          <button type="button" onClick={() => void api.commit(r.id)} className="shrink-0 text-[13px] leading-none" title="💾 حفظ في ERPNext" aria-label="حفظ">
            💾
          </button>
          <button type="button" onClick={() => api.discard(r.id, k)} className="shrink-0 text-[12px] text-gray-400 hover:text-white leading-none" title={`إلغاء (يرجع ${saved || "فاضي"})`} aria-label="إلغاء">
            ✕
          </button>
        </>
      )}
      {staged === undefined && edited && (
        <button
          type="button"
          onClick={() => void api.save(r.id, { [k]: "" } as DraftFields)}
          className="shrink-0 text-[12px] text-statusAmber/80 hover:text-statusAmber leading-none"
          title={`شيل التعديل ده (يرجع زي ERPNext: ${currentOf(r, k) || "فاضي"})`}
          aria-label="شيل التعديل"
        >
          ↶
        </button>
      )}
    </div>
      {edited && draft?.error && (
        <p className="text-[11px] text-statusRed leading-tight truncate" title={draft.error}>
          ⚠ متسجلش في ERPNext
        </p>
      )}
      {mismatch !== undefined && <p className="text-[11px] text-statusRed leading-tight truncate" title={`ERPNext: ${mismatch}`}>ERPNext: {mismatch}</p>}
    </div>
  );
}
function EditCell({ r, k, api, clamp, className = "" }: { r: CustomerRow; k: FieldKey; api: DraftApi; clamp?: boolean; className?: string }) {
  return (
    <td className={`px-1.5 py-1 border-b border-cardBorder/60 text-center ${className}`}>
      <EditValue r={r} k={k} api={api} clamp={clamp} />
    </td>
  );
}

// "✏️ تعديل": فورم صغير بكل الحقول تحت الصف، وكل حقل بيتحفظ لوحده - every field under the row, each saving by itself
function EditRow({ r, api, cols, rows, onClose, onNext }: { r: CustomerRow; api: DraftApi; cols: number; rows: CustomerRow[]; onClose: () => void; onNext?: () => void }) {
  const d = api.map.get(r.id)?.fields ?? {};
  const init = (k: FieldKey) => d[k] ?? currentOf(r, k);
  const [vals, setVals] = useState<Partial<Record<FieldKey, string>>>({
    mobile: init("mobile"), area: init("area"), address: init("address"), governorate: init("governorate"), segment: init("segment"),
  });
  const [err, setErr] = useState("");
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const commit = async (k: FieldKey, v: string) => {
    if (k === "mobile" && !mobileOk(v)) return setErr("الموبايل لازم 11 رقم ويبدأ بـ 01");
    const now = (api.map.get(r.id)?.fields[k] ?? currentOf(r, k)).trim();
    if (v.trim() === now) return;
    await api.save(r.id, { [k]: v.trim() === currentOf(r, k).trim() ? "" : v.trim() } as DraftFields);
  };
  const saveAll = async () => {
    setErr("");
    setDuplicateWarning(null);
    if (vals.mobile && !mobileOk(vals.mobile)) {
      setErr("الموبايل لازم 11 رقم ويبدأ بـ 01");
      return false;
    }
    // Check for duplicate mobile (against current rows)
    if (vals.mobile && vals.mobile !== r.mobile) {
      const normalizedInput = vals.mobile.replace(/\D/g, "");
      const duplicate = rows.find((other) => other.id !== r.id && other.mobile && other.mobile.replace(/\D/g, "") === normalizedInput);
      if (duplicate) {
        setDuplicateWarning(`هذا الرقم موجود عند "${duplicate.name}" — ممكن يكون نفس العميل`);
      }
    }
    const fields: DraftFields = {};
    if (vals.mobile !== currentOf(r, "mobile")) fields.mobile = vals.mobile;
    if (vals.area !== currentOf(r, "area")) fields.area = vals.area;
    if (vals.address !== currentOf(r, "address")) fields.address = vals.address;
    if (vals.governorate !== currentOf(r, "governorate")) fields.governorate = vals.governorate;
    if (vals.segment !== currentOf(r, "segment")) fields.segment = vals.segment as "جملة" | "قطاعي";
    if (Object.keys(fields).length === 0) {
      onClose();
      return true;
    }
    const ok = await api.save(r.id, fields);
    if (ok) {
      if (onNext) onNext();
      else onClose();
    }
    return ok;
  };
  const label = (t: string, k: FieldKey) => (
    <label className="flex flex-col gap-0.5 min-w-[150px] flex-1">
      <span className="text-[12px] text-gray-400 font-bold">{t}</span>
      <FieldInput k={k} value={vals[k] ?? ""} areas={api.areas} onChange={(v) => (setVals((s) => ({ ...s, [k]: v })), setErr(""), setDuplicateWarning(null))} onCommit={(v) => commit(k, v)} />
    </label>
  );
  return (
    <tr>
      <td colSpan={cols} className="px-3 py-2 border-b border-cardBorder bg-statusAmber/5">
        <div className="flex flex-wrap items-end gap-3" onKeyDown={(e) => e.key === "Escape" && onClose()}>
          <span className="text-[14px] font-extrabold text-white self-center">✏️ {r.name}</span>
          {label("☎️ الموبايل", "mobile")}
          {label("📍 المنطقة", "area")}
          {label("🏠 العنوان", "address")}
          {label("🗺️ المحافظة", "governorate")}
          {label("النوع", "segment")}
          <button type="button" onClick={() => saveAll()} className="px-3 py-1 rounded-xl border border-statusGreen/60 bg-statusGreen/15 text-statusGreen font-bold hover:bg-statusGreen/25">
            💾 حفظ
          </button>
          {onNext && (
            <button type="button" onClick={() => saveAll()} className="px-3 py-1 rounded-xl border border-brandOrange/60 bg-brandOrange/15 text-brandOrange font-bold hover:bg-brandOrange/25">
              💾 حفظ والتالي
            </button>
          )}
          <button type="button" onClick={onClose} className="px-3 py-1 rounded-xl border border-cardBorder text-gray-300">
            إلغاء
          </button>
          {err && <span className="text-[12px] text-statusRed font-bold">{err}</span>}
          {duplicateWarning && <span className="text-[12px] text-statusAmber font-bold">{duplicateWarning}</span>}
        </div>
      </td>
    </tr>
  );
}

// ===== 🔀 نقل عميل لخط تاني - moving a customer to another route =====
// النقل نهائي (Sales Team في ERPNext + التثبيت عندنا): العميل بيختفي من خطه ويظهر في الخط الجديد على طول
// A shared rep draft until the upload: the customer leaves his route and shows in the new one at once; ↶ undoes it
export type MoveOption = { key: string; label: string; color: string; rep?: CustomersRep };
export type MoveApi = {
  enabled: boolean;
  options: MoveOption[]; // الخطوط الأربعة + 🏭 عملاء المصنع + 🚛 موزع - the 4 routes + factory + distributor
  label: (key: string) => string; // "خط 3" / "🏭 عملاء المصنع" / "🚛 موزع" / "🔀 أكتر من مندوب"
  keyOf: (r: CustomerRow) => string; // العميل فين دلوقتي - where the customer is now
  move: (ids: string[], to: string) => Promise<boolean>; // to "" = رجّعه - undo
};

// القايمة نفسها (فوق كل حاجة، جنب الزرار) - the menu itself (above everything, next to its button)
export function MoveMenu({ anchor, api, current, title, onPick, onClose }: {
  anchor: DOMRect; api: MoveApi; current?: string; title?: string; onPick: (key: string) => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);
  const width = 250;
  const height = 40 + api.options.length * 40;
  const left = Math.min(Math.max(8, anchor.left + anchor.width / 2 - width / 2), window.innerWidth - width - 8);
  const below = anchor.bottom + 4 + height < window.innerHeight;
  const top = below ? anchor.bottom + 4 : Math.max(8, anchor.top - 4 - height);
  return createPortal(
    <div ref={ref} dir="rtl" role="menu" className="fixed z-[80] rounded-2xl border border-cardBorder bg-card shadow-2xl p-1.5 flex flex-col gap-0.5" style={{ left, top, width }}>
      <p className="px-2 pt-0.5 pb-1 text-[12px] font-bold text-gray-400">{title ?? "🔀 انقله لـ"}</p>
      {api.options.map((o) => {
        const here = o.key === current;
        const n = /\d+/.exec(o.label)?.[0];
        return (
          <button
            key={o.key}
            type="button"
            role="menuitem"
            disabled={here}
            onClick={() => onPick(o.key)}
            className="flex items-center gap-2 rounded-xl px-2 py-1 text-start hover:bg-white/5 disabled:opacity-50 disabled:cursor-default"
          >
            {o.rep ? (
              <>
                <span
                  className="shrink-0 w-7 h-7 rounded-lg border-2 flex items-center justify-center text-[14px] font-black text-white font-numbers"
                  style={{ borderColor: o.color, background: `${o.color}40`, boxShadow: `0 0 8px ${o.color}66` }}
                >
                  {n ?? "•"}
                </span>
                <RepAvatar id={o.rep.id} name={o.rep.name} color={o.color} size={26} />
                <span className="min-w-0 flex-1 truncate text-[14px] font-bold text-white">{o.rep.name}</span>
                <span className="shrink-0 text-[12px] text-gray-400">{o.label}</span>
              </>
            ) : (
              <span className="flex-1 text-[14px] font-bold text-gray-200 leading-[1.9]">{o.label}</span>
            )}
            {here && <span className="shrink-0 text-[11px] text-gray-400">هنا</span>}
          </button>
        );
      })}
    </div>,
    document.body
  );
}

// زرار بيفتح القايمة (الشريحة نفسها، أو "🔀 نقل") - a button that opens the menu (the chip itself, or "🔀 نقل")
export function MoveButton({ ids, api, current, className = "", title, onDone, children }: {
  ids: string[]; api: MoveApi; current?: string; className?: string; title?: string; onDone?: () => void; children: ReactNode;
}) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={!api.enabled || ids.length === 0}
        onClick={(e) => {
          e.stopPropagation();
          setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect());
        }}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        title={title ?? "انقله لخط تاني"}
        className={className}
      >
        {children}
      </button>
      {anchor && (
        <MoveMenu
          anchor={anchor}
          api={api}
          current={current}
          title={ids.length > 1 ? `🔀 نقل ${formatNumber(ids.length)} عميل لـ` : undefined}
          onClose={() => setAnchor(null)}
          onPick={(key) => {
            setAnchor(null);
            void api.move(ids, key).then((ok) => ok && onDone?.());
          }}
        />
      )}
    </>
  );
}

// شريحة المكان الحالي (خط بلونه / عملاء المصنع / موزع) - the current place chip
export function PlaceChip({ r, api, reps }: { r: CustomerRow; api: MoveApi; reps: Map<string, CustomersRep> }) {
  const key = api.keyOf(r);
  const rep = reps.get(key);
  if (rep) return <RepChip rep={rep} small />;
  return <span className="text-[12px] text-gray-400 font-bold whitespace-nowrap">{api.label(key)}</span>;
}

// خانة "المندوب": الضغط بيفتح القايمة، و↶ لو اتنقل - the rep cell: a click opens the menu; ↶ when moved
export function MoveCell({ r, api, reps, sheetRep }: { r: CustomerRow; api: MoveApi; reps: Map<string, CustomersRep>; sheetRep?: string }) {
  const key = api.keyOf(r);
  return (
    <span className="inline-flex items-center justify-center gap-1 max-w-full min-w-0" onClick={(e) => e.stopPropagation()}>
      <MoveButton ids={[r.id]} api={api} current={key} className="min-w-0 max-w-full truncate hover:opacity-80" title="اضغط عشان تنقله لخط تاني">
        {sheetRep && r.movedFrom === undefined ? (
          <span className="inline-flex items-center gap-1 text-sky-300" title="من الشيت: العميل ملوش مندوب في ERPNext — اختار خط عشان تأكده">
            <span className="text-[11px] opacity-80">📄</span>
            <RepChip rep={reps.get(sheetRep)} small />
          </span>
        ) : (
          <PlaceChip r={r} api={api} reps={reps} />
        )}
      </MoveButton>
      {r.movedFrom !== undefined && (
        <button
          type="button"
          onClick={() => void api.move([r.id], "")}
          className="shrink-0 text-[12px] text-statusAmber/80 hover:text-statusAmber leading-none"
          title={`رجّعه لـ ${api.label(r.movedFrom)}`}
          aria-label="رجّعه لخطه"
        >
          ↶
        </button>
      )}
    </span>
  );
}

// "🔀 منقول من خط 3" جنب الاسم (لحد ما يتسجل في ERPNext) - next to the name (until it is written)
export function MovedBadge({ r, api }: { r: CustomerRow; api?: MoveApi }) {
  if (r.movedFrom === undefined || !api) return null;
  return (
    <span className="ms-1.5 inline-block text-[11px] font-bold text-statusAmber whitespace-nowrap align-middle" title="اتنقل (لسه بيتسجل في ERPNext)">
      🔀 منقول من {api.label(r.movedFrom)}
    </span>
  );
}

// ===== المشاكل المفتوحة لكل عميل - every customer's open problems =====
// المشكلة بتتقفل بس لما تتحل هي نفسها: الموبايل / المنطقة / العنوان بتعديل (أو قيمة من الشيت)، و"أكتر من مندوب" بالنقل
// (بيطلع من القايمة أصلًا). "مش نشط" و"اتملا من الشيت" مفيش غير ✓ تمام (أو تعديل حقول الشيت). ✓ تمام بيقفل كله
// A problem closes only when that problem is solved: mobile / area / address by an edit (or a sheet value), "several
// reps" by a move (he leaves that list by itself). "not active" and "filled from the sheet" only by ✓ تمام (or editing
// the sheet fields). ✓ تمام closes everything
export type ProblemKey = IssueKey | "sheet";
export const PROBLEM_CHIP: Record<ProblemKey, string> = {
  sheet: "📄 مستني تأكيد الشيت",
  address: "❌ ناقص عنوان",
  mobile: "☎️ ناقص موبايل",
  area: "📍 ناقص منطقة",
  inactive: "⏸ مش نشط",
  conflict: "🔀 أكتر من مندوب",
};
// ✓ تمام جوه كل مجموعة معناه إيه - what ✓ تمام means in each group
const OK_TITLE: Record<ProblemKey, string> = {
  sheet: "أكّد بيانات الشيت",
  address: "مفيش عنوان — سيبه (بيحل العنوان بس)",
  mobile: "مفيش موبايل — سيبه (بيحل الموبايل بس)",
  area: "مفيش منطقة — سيبه (بيحل المنطقة بس)",
  inactive: "اتأكدت إنه لسه عميل (بيحل «مش نشط» بس)",
  conflict: "سيبه على أكتر من مندوب (بيحل دي بس)",
};
const SOLVED_BY: Partial<Record<IssueKey, FieldKey>> = { address: "address", mobile: "mobile", area: "area" };
// ✓ تمام لكل مشكلة: id ← (المشكلة ← مين / إمتى) - ✓ تمام per problem: id → (problem → who / when)
export type Acks = Map<string, Map<string, ReviewEntry>>;
// id ← المشاكل اللي لسه مفتوحة (فاضية = اتحلت كلها) لكل عميل في أي مجموعة. acks = ✓ تمام جوه المجموعة دي بس
// id → still-open problems (empty = all solved). acks = ✓ تمام inside that very group only
export function openProblems(issues: Record<IssueKey, CustomerRow[]>, sheetFilled: CustomerRow[], drafts: Map<string, DraftEntry>, acks?: Acks): Map<string, ProblemKey[]> {
  const out = new Map<string, ProblemKey[]>();
  const list = (id: string) => {
    let l = out.get(id);
    if (!l) out.set(id, (l = []));
    return l;
  };
  const ok = (id: string, k: ProblemKey) => !!acks?.get(id)?.has(k);
  for (const r of sheetFilled) {
    const l = list(r.id);
    if (!ok(r.id, "sheet")) l.push("sheet");
  }
  for (const i of ISSUES) {
    const field = SOLVED_BY[i.key];
    for (const r of issues[i.key]) {
      const l = list(r.id);
      if (ok(r.id, i.key)) continue;
      if (field && drafts.get(r.id)?.fields[field]?.trim()) continue;
      if (!l.includes(i.key)) l.push(i.key);
    }
  }
  return out;
}

// ===== حالة المراجعة (صفحة المراجعة والتقدم بنفس الحسبة) - the review state (the page and the progress, one rule) =====
// العملاء: اللي في أي مجموعة + اللي ليهم "مختلف عن الشيت" + اللي اتنقلوا للخط. خلص = مفيش ولا مشكلة مفتوحة (ولا
// "مختلف عن الشيت" مستني). العميل مرة واحدة
// Customers: those in any group + those with sheet conflicts + those moved into the route. Done = no open problem (and no
// pending sheet conflict). Each customer once
export function reviewState(opts: {
  issues: Record<IssueKey, CustomerRow[]>;
  sheetFilled: CustomerRow[];
  conflicts: SheetConflict[];
  byId: Map<string, CustomerRow>; // العملاء الظاهرين (من غير السلة) - visible customers (no basket)
  moved: CustomerRow[]; // اللي اتنقلوا للخط ده - moved into this route
  drafts: Map<string, DraftEntry>;
  acks: Acks;
}) {
  const problems = openProblems(opts.issues, opts.sheetFilled, opts.drafts, opts.acks);
  const all = openProblems(opts.issues, opts.sheetFilled, new Map());
  const rows = new Map<string, CustomerRow>();
  for (const list of [...Object.values(opts.issues), opts.sheetFilled, opts.moved]) for (const r of list) rows.set(r.id, r);
  for (const c of opts.conflicts) {
    const r = opts.byId.get(c.customerId);
    if (r) rows.set(r.id, r);
  }
  const pendingConflict = new Set(opts.conflicts.filter((c) => c.status === "").map((c) => c.customerId));
  const isOpen = (id: string) => (problems.get(id)?.length ?? 0) > 0 || pendingConflict.has(id);
  const done: CustomerRow[] = [];
  const open: CustomerRow[] = [];
  for (const r of Array.from(rows.values())) (isOpen(r.id) ? open : done).push(r);
  return { problems, all, rows, done, open };
}

// ===== 🖨️ طباعة مجموعة (A4 بالطول، أبيض) - printing one group (A4 portrait, white) =====
// زي تقرير الخط: معاينة فوق الصفحة، و"طباعة / حفظ PDF" (Cairo من الصفحة بيتحط جوه الـ PDF). اسم الملف = عنوان الصفحة
// Like the route report: a preview over the page and "print / save PDF" (the page's Cairo is embedded). File name = page title
export type PrintHead = { routeName: string; repName?: string; badge?: ReactNode; today: string };
export type PrintJob = { title: string; file: string; columns: { label: string; width?: number }[]; rows: string[][] };
export function GroupPrint({ head, job, onClose }: { head: PrintHead; job: PrintJob; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const fileName = `${head.routeName.trim().replace(/\s+/g, "-")}-${job.file}-${head.today}`;
  const print = () => {
    const was = document.title;
    document.title = fileName;
    const restore = () => {
      document.title = was;
      window.removeEventListener("afterprint", restore);
    };
    window.addEventListener("afterprint", restore);
    window.print();
  };
  const cell = "border border-gray-300 px-1.5 py-1 align-top";
  const headCell = "border border-gray-400 bg-gray-100 px-1.5 py-1 font-bold text-[10px]";
  const dateText = `${fmtDate(head.today)} — ${formatTime12(new Date(), true)}`;
  return createPortal(
    <div className="print-root fixed inset-0 z-[95] overflow-auto bg-black/80" dir="rtl">
      <div className="print-toolbar sticky top-0 z-[1] flex items-center gap-2 bg-card border-b border-cardBorder px-4 py-2">
        <button type="button" onClick={onClose} className="flex items-center gap-1 px-2.5 py-1 rounded-xl border border-cardBorder bg-background text-gray-200 font-bold text-[14px]">
          <ArrowRight size={16} /> رجوع للمراجعة
        </button>
        <span className="text-gray-400 text-[13px]">معاينة الطباعة — A4 بالطول · الملف: {fileName}.pdf</span>
        <button type="button" onClick={print} className="ms-auto flex items-center gap-2 px-4 py-1.5 rounded-xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white font-extrabold">
          <Printer size={18} /> طباعة / حفظ PDF
        </button>
      </div>
      <div className="print-sheet mx-auto my-6 w-[210mm] bg-white text-black shadow-2xl p-[10mm] text-[11px] leading-[1.55]" style={{ fontFamily: "var(--font-cairo), Cairo, Arial, sans-serif" }}>
        <div className="flex items-center gap-3 border-b-2 border-gray-800 pb-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" className="w-14 h-14 object-contain" />
          <div className="flex-1">
            <p className="text-[11px] text-gray-600">{dashboardConfig.sales.repApp.companyName}</p>
            <h1 className="text-[19px] font-extrabold leading-tight">
              {head.routeName} — {job.title}
            </h1>
            <p className="text-[11px] text-gray-700">
              {head.repName && (
                <>
                  المندوب: <b>{head.repName}</b> ·{" "}
                </>
              )}
              العدد: <b className="font-numbers">{formatNumber(job.rows.length)}</b> · التاريخ: <b>{dateText}</b>
            </p>
          </div>
          {head.badge && <div className="flex items-center gap-2">{head.badge}</div>}
        </div>
        <table className="w-full border-collapse text-[10px] mt-3">
          <thead>
            <tr>
              <th className={`${headCell} w-[22px]`}>م</th>
              {job.columns.map((c) => (
                <th key={c.label} className={headCell} style={c.width ? { width: c.width } : undefined}>
                  {c.label}
                </th>
              ))}
              <th className={`${headCell} w-[140px]`}>ملاحظات</th>
              <th className={`${headCell} w-[26px]`}>✓</th>
            </tr>
          </thead>
          <tbody>
            {job.rows.map((row, n) => (
              <tr key={n} className="print-avoid">
                <td className={`${cell} text-center font-numbers`}>{n + 1}</td>
                {row.map((v, k) => (
                  <td key={k} className={`${cell} ${k === 0 ? "font-bold" : ""}`} dir={/^[\d\s/+-]+$/.test(v) ? "ltr" : undefined}>
                    {v}
                  </td>
                ))}
                <td className={cell}></td>
                <td className={cell}></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="print-avoid grid grid-cols-3 gap-6 mt-8 text-[12px]">
          {["توقيع المندوب", "توقيع المسؤول", "التاريخ"].map((label) => (
            <div key={label} className="text-center">
              <div className="h-10 border-b border-gray-500" />
              <p className="mt-1 font-bold">{label}</p>
              {label === "توقيع المندوب" && head.repName && <p className="text-gray-600">{head.repName}</p>}
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
}

// ===== 🛠️ مراجعة وتصحيح - the review list =====
// شيتات المناديب جوه المراجعة: اللي اتملا (مستني تأكيد)، المختلف، واللي مش لاقيينه - the reps' sheets inside the review
export type SheetApi = {
  filled: CustomerRow[]; // عملاء فيهم حقول "من الشيت" - customers with "from the sheet" fields
  conflicts: SheetConflict[];
  missing: SheetMissing[];
  byId: Map<string, CustomerRow>;
  onConflict: (keys: string[], choice: "sheet" | "erp" | "") => void;
  onMissing: (key: string, status: SheetMissing["status"]) => void; // "" رجّعه، new = عميل جديد، dismissed = سيبه - back / new / skip
  onLink?: (sheetKey: string, customerId: string, sheetData: SheetMissing, linkOthers?: boolean) => Promise<void>; // ربط عميل الشيت بعميل موجود - link sheet customer to existing customer
  onUnlink?: (sheetKey: string) => Promise<void>; // إلغاء الرابط - unlink
};
const SHEET_FIELD: Record<SheetConflict["field"], string> = { mobile: "☎️ الموبايل", area: "📍 المنطقة", address: "🏠 العنوان", governorate: "🗺️ المحافظة" };
const hintOf = (c: SheetConflict) => c.hint;

// ===== مقارنة عميل الشيت بعميل ERPNext - comparing sheet customer to ERPNext customer =====
function ComparePopup({ sheetData, customer, onClose, onConfirm, onUndo }: {
  sheetData: { name: string; mobiles: string[]; area: string; address: string; governorate: string; rep: string };
  customer: { id: string; name: string; mobile: string | null; area: string | null; address: string | null; addr: { state: string | null } | null; repId: string | null };
  onClose: () => void;
  onConfirm: (linkOthers: boolean) => void;
  onUndo?: () => void;
}) {
  const diff = (sheet: string, erp: string | null | undefined) => {
    if (!erp) return { type: "added" as const, value: sheet };
    if (sheet === erp) return { type: "same" as const, value: sheet };
    return { type: "diff" as const, sheet, erp };
  };

  const mobileDiff = diff(sheetData.mobiles[0] || "", customer.mobile);
  const areaDiff = diff(sheetData.area, customer.area);
  const addressDiff = diff(sheetData.address, customer.address);
  const governorateDiff = diff(sheetData.governorate, customer.addr?.state);

  const hasAdditions = [mobileDiff, areaDiff, addressDiff, governorateDiff].some((d) => d.type === "added");
  const hasDifferences = [mobileDiff, areaDiff, addressDiff, governorateDiff].some((d) => d.type === "diff");

  const diffRow = (label: string, d: ReturnType<typeof diff>) => (
    <div className="flex items-center gap-2 py-1">
      <span className="text-gray-400 font-bold shrink-0 w-24">{label}:</span>
      <span className={d.type === "added" ? "text-sky-300" : d.type === "diff" ? "text-statusAmber" : "text-gray-200"}>
        {d.type === "added" ? `+ ${d.value}` : d.type === "diff" ? `📄 ${d.sheet} vs 🖥️ ${d.erp}` : d.value}
      </span>
    </div>
  );

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="bg-card rounded-2xl border border-cardBorder shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-card/95 backdrop-blur px-4 py-3 border-b border-cardBorder flex items-center justify-between">
          <h3 className="text-[18px] font-extrabold text-white">🔗 مقارنة العميلين</h3>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-white">
            <X size={20} />
          </button>
        </div>
        <div className="p-4 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-white/[0.03] rounded-xl p-3 border border-cardBorder">
              <p className="text-[12px] text-gray-400 font-bold mb-2">📄 في الشيت</p>
              <p className="text-white font-semibold">{sheetData.name}</p>
              <p className="text-gray-300 text-[13px] mt-1">{sheetData.mobiles.join(" / ") || "—"}</p>
              <p className="text-gray-300 text-[13px]">{sheetData.area || "—"}</p>
              <p className="text-gray-300 text-[13px]">{sheetData.address || "—"}</p>
              <p className="text-gray-300 text-[13px]">{sheetData.governorate || "—"}</p>
              <p className="text-gray-300 text-[13px]">المندوب: {sheetData.rep || "—"}</p>
            </div>
            <div className="bg-white/[0.03] rounded-xl p-3 border border-cardBorder">
              <p className="text-[12px] text-gray-400 font-bold mb-2">🖥️ في السيستم</p>
              <p className="text-white font-semibold">{customer.name}</p>
              <p className="text-gray-300 text-[13px] mt-1">{customer.mobile || "—"}</p>
              <p className="text-gray-300 text-[13px]">{customer.area || "—"}</p>
              <p className="text-gray-300 text-[13px]">{customer.address || "—"}</p>
              <p className="text-gray-300 text-[13px]">{customer.addr?.state || "—"}</p>
              <p className="text-gray-300 text-[13px]">المندوب: {customer.repId || "—"}</p>
            </div>
          </div>
          <div className="bg-white/[0.03] rounded-xl p-3 border border-cardBorder">
            <p className="text-[12px] text-gray-400 font-bold mb-2">الفرق</p>
            {diffRow("الموبايل", mobileDiff)}
            {diffRow("المنطقة", areaDiff)}
            {diffRow("العنوان", addressDiff)}
            {diffRow("المحافظة", governorateDiff)}
          </div>
          <div className="flex items-center gap-2 text-[13px]">
            {hasAdditions && <span className="text-sky-300">✓ الحقول المضافة هيتحط كمسودات &quot;من الشيت&quot;</span>}
            {hasDifferences && <span className="text-statusAmber">⚠ الفروق هيتسجلوا كـ &quot;مختلف عن الشيت&quot;</span>}
          </div>
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => onConfirm(false)}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white font-bold"
            >
              <Check size={18} /> ✓ هو ده
            </button>
            {onUndo && (
              <button
                type="button"
                onClick={onUndo}
                className="px-4 py-2 rounded-xl border border-statusAmber/50 text-statusAmber font-bold hover:bg-statusAmber/10"
              >
                ↶
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-cardBorder text-gray-300 font-bold hover:bg-white/5"
            >
              إلغاء
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ===== اختيار عميل للربط - customer picker for linking =====
function CustomerPicker({ routeId, onSelect, onClose }: {
  routeId: string;
  onSelect: (customer: { id: string; name: string; mobile: string | null; area: string | null }) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ id: string; name: string; mobile: string | null; area: string | null }[]>([]);
  const [loading, setLoading] = useState(false);

  const search = async (q: string) => {
    if (!q.trim()) {
      setResults([]);
      return;
    }
    setLoading(true);
    try {
      const url = new URL("/api/customers/search", window.location.origin);
      url.searchParams.set("q", q);
      if (routeId) url.searchParams.set("route", routeId);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setResults(data.customers || []);
    } catch (error) {
      console.error("Search failed:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const debounce = setTimeout(() => search(query), 300);
    return () => clearTimeout(debounce);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, routeId]);

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="bg-card rounded-2xl border border-cardBorder shadow-2xl max-w-md w-full max-h-[80vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="shrink-0 px-4 py-3 border-b border-cardBorder flex items-center gap-2">
          <Search size={18} className="text-gray-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث بالاسم أو الموبايل أو المنطقة..."
            className="flex-1 bg-transparent text-white placeholder-gray-500 outline-none"
            autoFocus
          />
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-white">
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-auto p-2">
          {loading ? (
            <p className="text-center text-gray-400 py-4">جاري البحث...</p>
          ) : results.length === 0 ? (
            <p className="text-center text-gray-500 py-4">{query.trim() ? "مفيش نتائج" : "اكتب عشان تبدأ البحث"}</p>
          ) : (
            <div className="space-y-1">
              {results.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelect(c)}
                  className="w-full text-start px-3 py-2 rounded-lg hover:bg-white/5 transition-colors"
                >
                  <p className="text-white font-semibold">{c.name}</p>
                  <p className="text-gray-400 text-[13px]">{c.mobile || "—"} · {c.area || "—"}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

export function ReviewView({ issues, reviewed, reps, repId, erpBase, enabled, onOpen, onBasket, onReview, routeOf, drafts, header, sheet, moves, printHead, moved = [] }: {
  issues: Record<IssueKey, CustomerRow[]>;
  reviewed: Acks; // ✓ تمام لكل مشكلة - ✓ تمام per problem
  reps: Map<string, CustomersRep>;
  repId: string;
  erpBase: string;
  enabled: boolean; // قاعدة البيانات متظبطة - the database is configured
  onOpen: (id: string) => void;
  onBasket: (ids: string[]) => void; // ❌ للحذف (تاب "هيتحذفوا" في السلة) - to the "to delete" basket tab
  onReview: (ids: string[], problem: ProblemKey) => void; // ✓ تمام للمشكلة دي بس - ✓ تمام for this problem only
  routeOf?: (r: CustomerRow) => string; // عمود "الخط" (صفحة كل الخطوط) - a "route" column (the all-routes page)
  drafts: DraftApi; // التعديل جوه الجدول - inline editing
  header?: ReactNode; // تقدم المراجعة واللي لسه متسجلش في ERPNext (🔁 جرّب تاني) - review progress and what is not written yet (retry)
  sheet?: SheetApi; // من شيتات المناديب - from the reps' sheets
  moves?: MoveApi; // 🔀 نقل لخط تاني - moving to another route
  printHead?: PrintHead; // 🖨️ طباعة كل مجموعة - printing each group
  moved?: CustomerRow[]; // اللي اتنقلوا للخط ده - moved into this route
}) {
  const [formFor, setFormFor] = useState<string | null>(null); // "✏️ تعديل" مفتوح لعميل - the edit form open for a customer
  const [expanded, setExpanded] = useState<Set<string>>(new Set()); // الأعمدة المستخبية في الشاشات الصغيرة - hidden columns on small widths
  const [filters, setFilters] = useState<Filters>(NO_FILTERS); // فلاتر الجدول الظاهر - the shown table's filters
  // 🔗 ربط عميل الشيت - linking sheet customer
  const [compareFor, setCompareFor] = useState<{ sheet: SheetMissing; customer: CustomerRow } | null>(null);
  const [pickerFor, setPickerFor] = useState<SheetMissing | null>(null);
  const [linking, setLinking] = useState(false);
  // الأقسام: المشاكل + "📄 اتملا من الشيت" - the sections: the problems + "filled from the sheet"
  type Section = { key: IssueKey | "sheet"; icon: string; label: string; rows: CustomerRow[] };
  const sections: Section[] = [
    ...(sheet && sheet.filled.length ? [{ key: "sheet" as const, icon: "📄", label: "اتملا من الشيت (أكّد بـ ✓ تمام أو عدّل)", rows: sheet.filled }] : []),
    // الناقصين / مشتروش بقوا في 🗑️ السلة؛ هنا "أكتر من مندوب" بس - missing data / inactive are in the basket; here only "several reps"
    ...ISSUES.filter((i) => i.key === "conflict").map((i) => ({ ...i, rows: issues[i.key] })),
  ];
  // المشاكل اللي لسه مفتوحة لكل عميل - every customer's still-open problems
  const state = reviewState({ issues, sheetFilled: sheet?.filled ?? [], conflicts: sheet?.conflicts ?? [], byId: sheet?.byId ?? new Map(), moved, drafts: drafts.map, acks: reviewed });
  const problems = state.problems;
  // في المجموعة لحد ما مشكلتها هي تتحل أو ✓ تمام (السلة والنقل بيطلّعوه من الخط أصلًا). اللي فورم التعديل بتاعه مفتوح بيفضل لحد ما تقفله
  // In a group until that very problem is solved or ✓ تمام (basket / move take him out of the route). The edit-form row stays until closed
  const openRows = (s: Section) => s.rows.filter((r) => r.id === formFor || !!problems.get(r.id)?.includes(s.key));
  // مندوب من الشيت (لعميل ملوش مندوب) - a sheet rep (for a customer with no rep)
  const sheetRepOf = (r: CustomerRow) => {
    const d = drafts.map.get(r.id);
    return d?.sheet?.includes("rep") ? d.fields.rep : undefined;
  };

  // ===== 🖨️ الطباعة - printing =====
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);
  const val = (r: CustomerRow, k: FieldKey) => drafts.map.get(r.id)?.fields[k] || currentOf(r, k);
  const debtText = (r: CustomerRow) => (r.debt > 0.5 ? formatNumber(Math.round(r.debt)) : "—");
  const custCols = [
    { label: "الاسم", width: 130 },
    ...(routeOf ? [{ label: "الخط", width: 50 }] : []),
    { label: "الموبايل", width: 78 },
    { label: "المنطقة", width: 70 },
    { label: "العنوان" },
    { label: "آخر شراء", width: 56 },
    { label: "المديونية", width: 50 },
  ];
  const custRow = (r: CustomerRow) => [
    r.name,
    ...(routeOf ? [routeOf(r)] : []),
    val(r, "mobile") || "—",
    val(r, "area") || "—",
    val(r, "address") || "—",
    r.lastDate ? fmtDate(r.lastDate) : "—",
    debtText(r),
  ];
  const FILE_OF: Record<string, string> = {
    sheet: "اتملا-من-الشيت", address: "من-غير-عنوان", mobile: "من-غير-موبايل", area: "من-غير-منطقة", inactive: "مش-نشط",
    conflict: "أكتر-من-مندوب", conflicts: "مختلف-عن-الشيت", missing: "مش-لاقيهم-في-السيستم",
  };
  const printBtn = (make: () => PrintJob) =>
    printHead ? (
      <button
        type="button"
        onClick={() => setPrintJob(make())}
        className="ms-auto shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl border border-cardBorder bg-background text-[13px] font-bold text-gray-200 hover:bg-white/5"
        title="اطبعها أو احفظها PDF عشان تراجعها مع المندوب على الورق"
      >
        🖨️ طباعة
      </button>
    ) : null;
  const openConflicts = (sheet?.conflicts ?? []).filter((c) => c.status === "");
  const missing = (sheet?.missing ?? []).filter((m) => m.status === "");
  const hinted = openConflicts.filter((c) => hintOf(c));

  // ===== التابات: تاب لكل مجموعة لسه فيها حاجة - the tabs: one per group that still has items =====
  type GroupKey = Section["key"] | "conflicts" | "missing";
  const groups: { key: GroupKey; icon: string; label: string; count: number; tone?: string }[] = [
    ...sections.map((i) => ({ key: i.key, icon: i.icon, label: i.key === "sheet" ? "اتملا من الشيت" : i.label, count: openRows(i).length })),
    ...(sheet ? [{ key: "conflicts" as const, icon: "⚠", label: "مختلف عن الشيت", count: openConflicts.length, tone: "border-statusAmber/50" }] : []),
    ...(sheet ? [{ key: "missing" as const, icon: "🔎", label: "مش لاقيهم في السيستم", count: missing.length, tone: "border-sky-400/50" }] : []),
  ];
  const live = groups.filter((g) => g.count > 0);
  const isProblem = (k: GroupKey | null): k is ProblemKey => !!k && k !== "conflicts" && k !== "missing";
  const [active, setActive] = useState<GroupKey | null>(null);
  const current = live.find((g) => g.key === active)?.key ?? live[0]?.key ?? null;
  // الجدول الظاهر (قبل وبعد الفلتر) والتحديد عليه - the shown table (before / after the filters) and its selection
  const currentSection = sections.find((s) => s.key === current);
  const tableAll = currentSection ? openRows(currentSection) : [];
  const tableRows = filterRows(tableAll, filters);
  const sel = useRowSelection(tableRows.map((r) => r.id));
  const ids = sel.ids;
  const pick = (k: GroupKey) => {
    setActive(k);
    sel.clear();
    setFormFor(null);
  };
  // "✓ خلصت: …" لما مجموعة توصل لصفر بعد حاجة عملتها، والتاب بينط للي بعدها
  // "✓ خلصت: …" when a group reaches zero after an action of yours; the tab jumps to the next one
  const [toast, setToast] = useState<string | null>(null);
  const lastAct = useRef(0);
  const prevCounts = useRef<Map<GroupKey, number> | null>(null);
  const countsKey = groups.map((g) => `${g.key}:${g.count}`).join("|");
  useEffect(() => {
    const prev = prevCounts.current;
    prevCounts.current = new Map(groups.map((g) => [g.key, g.count]));
    if (!prev) return;
    const finished = groups.filter((g) => g.count === 0 && (prev.get(g.key) ?? 0) > 0);
    if (finished.length === 0) return;
    // من حاجة انت عملتها (مش أول تحميل للداتا) - from your own action (not the first data load)
    if (Date.now() - lastAct.current < 20_000) setToast(`✓ خلصت: ${finished.map((g) => g.label).join("، ")}`);
    const was = active ?? groups.find((g) => (prev.get(g.key) ?? 0) > 0)?.key;
    if (was && finished.some((g) => g.key === was)) {
      const at = groups.findIndex((g) => g.key === was);
      const next = [...groups.slice(at + 1), ...groups.slice(0, at)].find((g) => g.count > 0);
      setActive(next?.key ?? null);
      sel.clear();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countsKey]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);
  const toggleIn = (set: (f: (s: Set<string>) => Set<string>) => void, id: string) =>
    set((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  // نقل جماعي بتأكيد العدد - a bulk move with a count confirm
  const bulkMoves: MoveApi | undefined = moves && {
    ...moves,
    move: (list, to) => (confirmBulk(`هتنقل لـ ${moves.label(to)}`, list.length) ? moves.move(list, to) : Promise.resolve(false)),
  };
  const th = "px-1.5 py-1.5 text-center font-semibold text-gray-400 border-b border-cardBorder truncate";
  const td = "px-1.5 py-1 border-b border-cardBorder/60 text-center";
  const act = "px-1.5 py-0.5 rounded-lg border text-[13px] font-bold whitespace-nowrap disabled:opacity-40";
  // الاسم: سطرين بالكتير و"…" - the name: two lines at most, then an ellipsis
  const nameCell = (r: CustomerRow, extra?: ReactNode) => (
    <td className="px-1.5 py-1 border-b border-cardBorder/60">
      <div className="flex items-start gap-1 min-w-0">
        {extra}
        <div className="min-w-0">
          <button type="button" onClick={() => onOpen(r.id)} title={r.name} className="text-white font-semibold hover:underline text-start leading-snug line-clamp-2 break-words">
            {r.name}
          </button>
          <MovedBadge r={r} api={moves} />
        </div>
      </div>
    </td>
  );

  // جدول "مختلف عن الشيت" - the sheet-conflicts table
  const conflictTable = (list: SheetConflict[]) => (
    <table className="rv-table border-separate border-spacing-0 leading-[1.9]">
      <thead>
        <tr>
          <th className={`${th} text-start`}>الاسم</th>
          {routeOf && <th className={th} style={{ width: 100 }}>الخط</th>}
          <th className={th} style={{ width: 110 }}>الخانة</th>
          <th className={th} style={{ width: "20%" }}>📄 في الشيت</th>
          <th className={th} style={{ width: "20%" }}>🖥️ في السيستم</th>
          <th className={th} style={{ width: 150 }}>ملحوظة</th>
          <th className={th} style={{ width: 210 }}></th>
        </tr>
      </thead>
      <tbody>
        {list.map((c) => {
          const r = sheet?.byId.get(c.customerId);
          const mono = c.field === "mobile" ? "font-numbers" : "";
          return (
            <tr key={c.key} className="hover:bg-white/5">
              {r ? nameCell(r) : <td className="px-1.5 border-b border-cardBorder/60 text-gray-400 truncate">{c.customerId}</td>}
              {routeOf && <td className={`${td} text-gray-200 font-bold truncate`}>{r ? routeOf(r) || "—" : "—"}</td>}
              <td className={`${td} text-gray-300 truncate`}>{SHEET_FIELD[c.field]}</td>
              <td className={`${td} text-sky-300 ${mono}`} dir={c.field === "mobile" ? "ltr" : undefined}>
                <span className="line-clamp-2 break-words leading-snug" title={c.sheetValue}>{c.sheetValue}</span>
              </td>
              <td className={`${td} text-gray-300 ${mono}`} dir={c.field === "mobile" ? "ltr" : undefined}>
                <span className="line-clamp-2 break-words leading-snug" title={c.erpValue}>{c.erpValue || "—"}</span>
              </td>
              <td className={`${td} text-[12px] text-statusAmber`}>
                <span className="line-clamp-2 leading-snug">{hintOf(c) || ""}</span>
              </td>
              <td className={td}>
                <div className="flex items-center gap-1 justify-end">
                  {c.status === "" ? (
                    <>
                      <button type="button" disabled={!enabled} onClick={() => sheet?.onConflict([c.key], "sheet")} className={`${act} border-sky-400/60 text-sky-200 hover:bg-sky-400/10`}>
                        📄 خد الشيت
                      </button>
                      <button type="button" disabled={!enabled} onClick={() => sheet?.onConflict([c.key], "erp")} className={`${act} border-cardBorder text-gray-200 hover:bg-white/5`}>
                        ✓ تمام (سيب السيستم)
                      </button>
                    </>
                  ) : (
                    <>
                      <span className={`text-[12px] font-bold truncate ${c.status === "taken" ? "text-sky-300" : "text-gray-400"}`}>
                        {c.status === "taken" ? "✓ اتاخد من الشيت" : "✓ فضل زي السيستم"}
                      </span>
                      <button type="button" disabled={!enabled} onClick={() => sheet?.onConflict([c.key], "")} className={`${act} border-statusAmber/50 text-statusAmber hover:bg-statusAmber/10`} title="رجّعه للمراجعة">
                        ↩ رجّعه
                      </button>
                    </>
                  )}
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return (
    <div
      className="h-full min-h-0 flex flex-col gap-2"
      onPointerDownCapture={() => (lastAct.current = Date.now())}
      onKeyDownCapture={() => (lastAct.current = Date.now())}
    >
      {printJob && printHead && <GroupPrint head={printHead} job={printJob} onClose={() => setPrintJob(null)} />}
      {toast && (
        <div role="status" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[90] rounded-2xl border border-statusGreen/60 bg-card px-5 py-2.5 text-[16px] font-extrabold text-statusGreen shadow-2xl">
          {toast}
        </div>
      )}
      {/* تاب لكل مجموعة لسه فيها حاجة (اللي خلصت بتختفي) - a tab per non-empty group */}
      <div className="shrink-0 flex flex-wrap items-center gap-2" role="tablist">
        {live.map((g) => {
          const on = g.key === current;
          return (
            <button
              key={g.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => pick(g.key)}
              className={`rounded-full border px-3 py-1 text-[14px] font-bold transition-colors ${
                on ? "border-brandOrange bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white" : `${g.tone ?? "border-cardBorder"} bg-card text-gray-200 hover:bg-white/5`
              }`}
            >
              {g.icon} {g.label} <span className={`font-numbers ${on ? "text-white" : "text-brandOrange"}`}>{formatNumber(g.count)}</span>
            </button>
          );
        })}
        {!enabled && <span className="text-[13px] text-statusRed font-bold">⚠ DATABASE_URL مش متظبط — المراجعة و«تمام» والتعديلات مش هيتحفظوا</span>}
      </div>
      {header}
      {currentSection && tableAll.length > 0 && <FilterBar rows={tableAll} value={filters} onChange={setFilters} shown={tableRows.length} />}
      <div
        className="rv-wrap flex-1 min-h-0 overflow-y-auto overflow-x-hidden rounded-2xl border border-cardBorder bg-card/90 p-3 flex flex-col gap-4 outline-none focus-visible:border-brandOrange/60"
        tabIndex={0}
        onKeyDown={sel.onTableKey}
      >
        {current === null ? (
          // مفيش حاجة محتاجة قرار - nothing needs a decision
          <div className="flex-1 flex flex-col items-center justify-center gap-2 py-16 text-center">
            <p className="text-[40px] leading-none">🎉</p>
            <p className="text-[24px] font-extrabold text-white">مفيش حاجة محتاجة قرار</p>
            <p className="text-[14px] text-gray-400">الناقصين في «🛠️ المراجعة»</p>
          </div>
        ) : (
          <>
            {sections.filter((i) => i.key === current).map((i) => {
              const rows = tableRows;
              const isSheet = i.key === "sheet";
              const isConflict = i.key === "conflict";
              // الأعمدة اللي ظاهرة دايمًا (للـ colSpan) - always-visible columns (for the colSpan)
              const cols = 9 + (routeOf ? 1 : 0) + (isConflict ? 1 : 0) + (isSheet ? 1 : 0);
              const allCols = cols + (isSheet ? 2 : 1);
              return (
                <section key={i.key} id={`issue-${i.key}`} className="scroll-mt-2">
                  <h3 className="sticky top-0 z-[1] bg-card/95 backdrop-blur text-[17px] font-extrabold text-white py-1 flex flex-wrap items-center gap-2">
                    {i.icon} {i.label} <span className="text-gray-400 font-numbers">({formatNumber(rows.length)})</span>
                    {rows.length > 0 &&
                      printBtn(() => ({
                        title: `${i.icon} ${i.label}`,
                        file: FILE_OF[i.key],
                        columns: i.key === "conflict" ? [...custCols, { label: "اشترى من", width: 90 }] : custCols,
                        rows: rows.map((r) => [
                          ...custRow(r),
                          ...(i.key === "conflict" ? [r.repHistory.map((h) => reps.get(h.id)?.name ?? h.id).join("، ")] : []),
                        ]),
                      }))}
                  </h3>
                  {rows.length === 0 ? (
                    <p className="text-gray-400 text-[14px] px-2 py-6 text-center">مفيش حد بالفلاتر دي</p>
                  ) : (
                    <table className="rv-table border-separate border-spacing-0 leading-[1.9]">
                      <thead>
                        <tr>
                          <SelectAllHead sel={sel} className={th} />
                          <th className={`${th} text-start`}>الاسم</th>
                          {routeOf && <th className={th} style={{ width: 100 }}>الخط</th>}
                          <th className={th} style={{ width: 125 }}>المنطقة ✎</th>
                          <th className={th} style={{ width: 118 }}>الموبايل ✎</th>
                          <th className={th} style={{ width: isConflict ? "12%" : "17%" }}>العنوان ✎</th>
                          <th className={th} style={{ width: 78 }}>النوع ✎</th>
                          {isSheet && <th className={`${th} rv-opt`} style={{ width: 110 }}>المحافظة ✎</th>}
                          {isSheet && <th className={th} style={{ width: 120 }}>المندوب</th>}
                          <th className={th} style={{ width: 112 }}>آخر شراء</th>
                          <th className={`${th} rv-opt`} style={{ width: 78 }}>باكت 3 شهور</th>
                          <th className={th} style={{ width: 82 }}>المديونية</th>
                          {isConflict && <th className={th} style={{ width: "19%" }}>{moves ? "خليه عند" : "المناديب التانيين"}</th>}
                          <th className={`${th} rv-act`}>
                            <span className="sr-only">إجراءات</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r, index) => {
                          const drafted = drafts.map.has(r.id);
                          const sheetRep = isSheet ? drafts.map.get(r.id)?.fields.rep : undefined;
                          const open = expanded.has(r.id);
                          return (
                            <Fragment key={r.id}>
                              <tr className={`hover:bg-white/5 ${drafted ? "bg-statusAmber/[0.06]" : ""}`}>
                                <SelectCell sel={sel} index={index} id={r.id} label={r.name} />
                                {nameCell(
                                  r,
                                  <button
                                    type="button"
                                    onClick={() => toggleIn(setExpanded, r.id)}
                                    aria-expanded={open}
                                    aria-label="باقي البيانات"
                                    title={isSheet ? "المحافظة وباكت 3 شهور" : "باكت 3 شهور"}
                                    className="rv-small shrink-0 text-[12px] text-gray-400 hover:text-white leading-snug"
                                  >
                                    {open ? "▾" : "◂"}
                                  </button>,
                                )}
                                {routeOf && (
                                  <td className={`${td} text-gray-200 font-bold truncate`}>
                                    {moves ? <MoveCell r={r} api={moves} reps={reps} sheetRep={sheetRepOf(r)} /> : routeOf(r) || "—"}
                                  </td>
                                )}
                                <EditCell r={r} k="area" api={drafts} />
                                <EditCell r={r} k="mobile" api={drafts} />
                                <EditCell r={r} k="address" api={drafts} clamp />
                                <EditCell r={r} k="segment" api={drafts} />
                                {isSheet && <EditCell r={r} k="governorate" api={drafts} className="rv-opt" />}
                                {isSheet && (
                                  <td className={`${td} truncate`}>
                                    {moves ? (
                                      <MoveCell r={r} api={moves} reps={reps} sheetRep={sheetRep} />
                                    ) : sheetRep ? (
                                      <span className="inline-flex items-center gap-1 text-sky-300" title="من الشيت: العميل ملوش مندوب في ERPNext — «✓ تمام» بيثبته ويكتبه في ERPNext">
                                        <span className="text-[11px] opacity-80">📄</span>
                                        <RepChip rep={reps.get(sheetRep)} small />
                                      </span>
                                    ) : (
                                      <RepChip rep={r.repId ? reps.get(r.repId) : undefined} small />
                                    )}
                                  </td>
                                )}
                                <td className={`${td} text-gray-300 leading-tight`}>
                                  {r.lastDate ? (
                                    <>
                                      <span className="block truncate">{fmtDate(r.lastDate)}</span>
                                      <span className="block text-[11px] text-gray-500">({r.daysSince} يوم)</span>
                                    </>
                                  ) : (
                                    "—"
                                  )}
                                </td>
                                <td className={`${td} rv-opt`}>
                                  <N value={r.three.packets} className={r.three.packets ? "text-brandYellow font-bold" : "text-gray-600"} />
                                </td>
                                <td className={`${td} truncate`}>
                                  <N value={r.debt} className={r.debt > 0.5 ? "text-brandOrange font-bold" : "text-gray-600"} />
                                </td>
                                {isConflict && (
                                  <td className="px-1.5 py-1 border-b border-cardBorder/60">
                                    <div className="flex flex-wrap gap-1">
                                      {/* "خليه عند خط X" بضغطة لكل خط اشترى منه (الأكتر فواتير الأول) - one click per route he bought from */}
                                      {moves
                                        ? r.repHistory.filter((h) => reps.has(h.id)).map((h) => (
                                            <button
                                              key={h.id}
                                              type="button"
                                              disabled={!moves.enabled}
                                              onClick={() => void moves.move([r.id], h.id)}
                                              title={`${reps.get(h.id)?.name ?? h.id}: ${h.invoices90} فاتورة آخر 90 يوم · آخر شرا ${fmtDate(h.last)}`}
                                              className="inline-flex items-center gap-1 rounded-lg border px-1.5 text-[12px] font-bold text-gray-100 whitespace-nowrap hover:bg-white/5 disabled:opacity-40 leading-[1.7]"
                                              style={{ borderColor: `${reps.get(h.id)?.color ?? "#9CA3AF"}99` }}
                                            >
                                              <span className="inline-block w-2 h-2 rounded-full" style={{ background: reps.get(h.id)?.color }} />
                                              خليه عند {moves.label(h.id)}
                                            </button>
                                          ))
                                        : r.repHistory.filter((h) => h.id !== repId).map((h) => (
                                        <span key={h.id} className="inline-flex items-center whitespace-nowrap" title={`آخر شراء: ${fmtDate(h.last)}`}>
                                          <RepChip rep={reps.get(h.id)} small />
                                        </span>
                                          ))}
                                    </div>
                                  </td>
                                )}
                                <td className={td}>
                                  <div className="flex items-center gap-1 justify-end">
                                    <button type="button" disabled={!enabled} onClick={() => onBasket([r.id])} className={`${act} border-cardBorder text-gray-200 hover:bg-white/5`} title="لتاب «هيتحذفوا» في المراجعة">
                                      ❌<span className="rv-label"> للحذف</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={!drafts.enabled}
                                      onClick={() => setFormFor(formFor === r.id ? null : r.id)}
                                      className={`${act} border-sky-400/50 text-sky-200 hover:bg-sky-400/10`}
                                      title="عدّل الموبايل / المنطقة / العنوان / النوع هنا (بيتكتب في ERPNext على طول)"
                                    >
                                      ✏️<span className="rv-label"> تعديل</span>
                                    </button>
                                    {moves && (
                                      <MoveButton ids={[r.id]} api={moves} current={moves.keyOf(r)} className={`${act} border-statusAmber/50 text-statusAmber hover:bg-statusAmber/10`}>
                                        🔀<span className="rv-label"> نقل</span>
                                      </MoveButton>
                                    )}
                                    <a href={`${erpBase}${encodeURIComponent(r.id)}`} target="_blank" rel="noreferrer" className={`${act} border-cardBorder text-gray-400 hover:bg-white/5`} title="افتح في ERPNext">
                                      ↗
                                    </a>
                                    <button type="button" disabled={!enabled} onClick={() => onReview([r.id], i.key)} title={OK_TITLE[i.key]} className={`${act} border-statusGreen/50 text-statusGreen hover:bg-statusGreen/10`}>
                                      ✓ تمام
                                    </button>
                                  </div>
                                </td>
                              </tr>
                              {/* الأعمدة المستخبية في الشاشات الصغيرة - the columns hidden on small widths */}
                              {open && (
                                <tr className="rv-small-row">
                                  <td colSpan={allCols} className="px-3 py-1.5 border-b border-cardBorder/60 bg-white/[0.03]">
                                    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-[13px]">
                                      {isSheet && (
                                        <span className="flex items-center gap-2 min-w-[220px]">
                                          <span className="text-gray-400 font-bold shrink-0">🗺️ المحافظة:</span>
                                          <EditValue r={r} k="governorate" api={drafts} />
                                        </span>
                                      )}
                                      <span className="flex items-center gap-2">
                                        <span className="text-gray-400 font-bold">📦 باكت 3 شهور:</span>
                                        <N value={r.three.packets} className={r.three.packets ? "text-brandYellow font-bold" : "text-gray-600"} />
                                      </span>
                                    </div>
                                  </td>
                                </tr>
                              )}
                              {formFor === r.id && <EditRow r={r} api={drafts} cols={allCols} rows={rows} onClose={() => setFormFor(null)} onNext={() => {
                                const idx = rows.findIndex((row) => row.id === r.id);
                                const next = rows[idx + 1];
                                if (next) {
                                  setFormFor(next.id);
                                } else {
                                  setFormFor(null);
                                }
                              }} />}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </section>
              );
            })}
            {sheet && current === "conflicts" && (
              <section>
                <h3 className="sticky top-0 z-[1] bg-card/95 backdrop-blur text-[17px] font-extrabold text-white py-1 flex flex-wrap items-center gap-2">
                  ⚠ مختلف عن الشيت <span className="text-gray-400 font-numbers">({formatNumber(openConflicts.length)})</span>
                  <span className="text-[12px] text-gray-400 font-bold">«خد الشيت» بيتكتب في ERPNext على طول · «سيب السيستم» بيسيب ERPNext زي ما هو</span>
                  {hinted.length > 0 && (
                    <button
                      type="button"
                      disabled={!enabled}
                      onClick={() => window.confirm(`خد الشيت لـ ${hinted.length} خانة عليها تلميح (ERPNext فيه المحافظة بس / اسم مكان بس / رقم غلط)؟`) && sheet.onConflict(hinted.map((c) => c.key), "sheet")}
                      className={`${act} ms-auto border-sky-400/60 text-sky-200 hover:bg-sky-400/10`}
                    >
                      📄 خد الشيت لكل اللي عليهم تلميح ({formatNumber(hinted.length)})
                    </button>
                  )}
                  {printBtn(() => ({
                    title: "⚠ مختلف عن الشيت",
                    file: FILE_OF.conflicts,
                    columns: [
                      { label: "الاسم" },
                      ...(routeOf ? [{ label: "الخط", width: 50 }] : []),
                      { label: "الخانة", width: 60 },
                      { label: "📄 في الشيت" },
                      { label: "🖥️ في السيستم" },
                      { label: "الموبايل", width: 78 },
                    ],
                    rows: openConflicts.map((c) => {
                      const r = sheet.byId.get(c.customerId);
                      return [
                        r?.name ?? c.customerId,
                        ...(routeOf ? [r ? routeOf(r) : ""] : []),
                        SHEET_FIELD[c.field].replace(/^\S+\s/, ""),
                        c.sheetValue,
                        c.erpValue || "—",
                        (r && val(r, "mobile")) || "—",
                      ];
                    }),
                  }))}
                </h3>
                {conflictTable(openConflicts)}
              </section>
            )}
            {sheet && current === "missing" && (
              <section>
                <h3 className="sticky top-0 z-[1] bg-card/95 backdrop-blur text-[17px] font-extrabold text-white py-1 flex flex-wrap items-center gap-2">
                  🔎 مش لاقيهم في السيستم <span className="text-gray-400 font-numbers">({formatNumber(missing.length)})</span>
                  <span className="text-[12px] text-gray-400 font-bold">دوّر عليهم في ERPNext — «🔗 هو ده» لو موجود، «➕ عميل جديد» بيتعمل في ERPNext على طول، أو «✓ سيبه» لو مش محتاجه</span>
                  {printBtn(() => ({
                    title: "🔎 مش لاقيهم في السيستم",
                    file: FILE_OF.missing,
                    columns: [
                      { label: "الاسم (في الشيت)" },
                      { label: "الموبايل", width: 78 },
                      { label: "المنطقة", width: 90 },
                      { label: "العنوان" },
                      { label: "المندوب", width: 60 },
                      { label: "آخر بيع", width: 56 },
                    ],
                    rows: missing.map((m) => [
                      m.name,
                      m.mobiles.slice(0, 2).join(" / ") || "—",
                      [m.area, m.governorate].filter(Boolean).join(" — ") || "—",
                      m.address || "—",
                      m.rep || "—",
                      m.last ? fmtDate(m.last) : "—",
                    ]),
                  }))}
                </h3>
                <table className="rv-table border-separate border-spacing-0 leading-[1.9]">
                  <thead>
                    <tr>
                      <th className={`${th} text-start`}>الاسم (في الشيت)</th>
                      <th className={th} style={{ width: 130 }}>الموبايل</th>
                      <th className={th} style={{ width: "17%" }}>المنطقة</th>
                      <th className={th} style={{ width: 110 }}>المندوب</th>
                      <th className={th} style={{ width: 100 }}>آخر بيع</th>
                      <th className={th} style={{ width: "22%" }}>في السيستم</th>
                      <th className={th} style={{ width: 170 }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {missing.map((m) => (
                      <tr key={m.key} className="hover:bg-white/5">
                        <td className="px-1.5 py-1 border-b border-cardBorder/60 text-white font-semibold">
                          <span className="line-clamp-2 break-words leading-snug" title={m.name}>{m.name}</span>
                        </td>
                        <td className={`${td} font-numbers text-gray-200 leading-tight`} dir="ltr">
                          {m.mobiles.length ? m.mobiles.slice(0, 2).map((x) => <span key={x} className="block truncate">{x}</span>) : "—"}
                        </td>
                        <td className={`${td} text-gray-300`}>
                          <span className="line-clamp-2 break-words leading-snug">{[m.area, m.governorate].filter(Boolean).join(" — ") || "—"}</span>
                        </td>
                        <td className={`${td} text-gray-300 truncate`}>{m.rep || "—"}</td>
                        <td className={`${td} text-gray-300 truncate`}>{m.last ? fmtDate(m.last) : "—"}</td>
                        <td className="px-1.5 py-1 border-b border-cardBorder/60 text-[13px]">
                          {m.reason === "ambiguous" && m.candidates.length > 0 ? (
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 leading-snug">
                              <span className="text-statusAmber font-bold">أكتر من احتمال:</span>
                              {m.candidates.map((c) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => {
                                    const customer = sheet.byId.get(c.id);
                                    if (customer) setCompareFor({ sheet: m, customer });
                                  }}
                                  className="text-gray-200 underline decoration-dotted underline-offset-4 hover:text-white"
                                >
                                  {c.name}
                                </button>
                              ))}
                            </span>
                          ) : (
                            <span className="text-gray-500">مش موجود</span>
                          )}
                        </td>
                        <td className={td}>
                          <div className="flex items-center gap-1 justify-end">
                            <button
                              type="button"
                              disabled={!enabled || linking}
                              onClick={() => setPickerFor(m)}
                              className={`${act} border-sky-400/50 text-sky-200 hover:bg-sky-400/10`}
                              title="ربط بعميل موجود في السيستم"
                            >
                              🔗 ربط
                            </button>
                            <button type="button" disabled={!enabled} onClick={() => sheet.onMissing(m.key, "new")} className={`${act} border-statusGreen/50 text-statusGreen hover:bg-statusGreen/10`}>
                              ➕ عميل جديد
                            </button>
                            <button type="button" disabled={!enabled} onClick={() => sheet.onMissing(m.key, "dismissed")} className={`${act} border-cardBorder text-gray-300 hover:bg-white/5`} title="اتلاقى في السيستم / مش محتاجه — مش هيتضاف">
                              ✓ سيبه
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
          </>
        )}
      </div>
      {/* 🔗 Popup للمقارنة - compare popup */}
      {compareFor && (
        <ComparePopup
          sheetData={{
            name: compareFor.sheet.name,
            mobiles: compareFor.sheet.mobiles,
            area: compareFor.sheet.area,
            address: compareFor.sheet.address,
            governorate: compareFor.sheet.governorate,
            rep: compareFor.sheet.rep,
          }}
          customer={{
            id: compareFor.customer.id,
            name: compareFor.customer.name,
            mobile: compareFor.customer.mobile,
            area: compareFor.customer.area,
            address: compareFor.customer.address,
            addr: compareFor.customer.addr,
            repId: compareFor.customer.repId,
          }}
          onClose={() => setCompareFor(null)}
          onConfirm={async (linkOthers) => {
            if (!sheet?.onLink) return;
            setLinking(true);
            try {
              await sheet.onLink(compareFor.sheet.key, compareFor.customer.id, compareFor.sheet, linkOthers);
              setCompareFor(null);
            } finally {
              setLinking(false);
            }
          }}
        />
      )}
      {/* 🔗 Popup لاختيار عميل - customer picker popup */}
      {pickerFor && (
        <CustomerPicker
          routeId={repId}
          onSelect={async (c) => {
            if (!sheet?.onLink) return;
            setLinking(true);
            try {
              await sheet.onLink(pickerFor.key, c.id, pickerFor);
              setPickerFor(null);
            } finally {
              setLinking(false);
            }
          }}
          onClose={() => setPickerFor(null)}
        />
      )}
      {/* شريط التحديد الجماعي - the bulk selection bar */}
      {(
        <BulkBar count={ids.length} onClear={sel.clear}>
          {isProblem(current) && (
            <button
              type="button"
              disabled={!enabled}
              onClick={() => {
                if (!confirmBulk(`✓ تمام (${OK_TITLE[current]})`, ids.length)) return;
                onReview(ids, current);
                sel.clear();
              }}
              title={OK_TITLE[current]}
              className={`${bulkBtn} border-statusGreen/50 text-statusGreen hover:bg-statusGreen/10`}
            >
              ✓ تمام
            </button>
          )}
          <button
            type="button"
            disabled={!enabled}
            onClick={() => {
              if (!confirmBulk("❌ هتنقلهم لـ «هيتحذفوا» في المراجعة", ids.length)) return;
              onBasket(ids);
              sel.clear();
            }}
            className={`${bulkBtn} border-statusRed/50 text-statusRed hover:bg-statusRed/10`}
          >
            ❌ للحذف
          </button>
          {bulkMoves && (
            <MoveButton ids={ids} api={bulkMoves} onDone={sel.clear} className={`${bulkBtn} border-statusAmber/60 text-statusAmber hover:bg-statusAmber/10`} title="انقل المحددين لخط تاني">
              🔀 نقل لخط…
            </MoveButton>
          )}
          <BulkEdit
            ids={ids}
            areas={drafts.areas}
            disabled={!drafts.enabled}
            onApply={async (fields) => {
              const ok = await drafts.saveMany(ids, fields);
              if (ok) sel.clear();
              return ok;
            }}
          />
        </BulkBar>
      )}
    </div>
  );
}

// ===== 🛠️ المراجعة: 5 تابات بتتحسب من الداتا (lib/customer-basket.ts) - the basket: 5 tabs computed from the data =====
// التعديل جوه الجدول بيتكتب في ERPNext على طول؛ العميل اللي بقى كامل بيخرج لوحده ويرجع لمنطقته (حتى لو مشتراش = متوقف).
// «↩ استرجاع» = يرجع للخط غصب، «❌ للحذف» = تاب "هيتحذفوا"، و«🗑️ حذف» هناك = قفله في ERPNext بعد تأكيد (عمره ما بيحصل لوحده)
// Inline edits are written to ERPNext at once; a customer who becomes complete (and bought in 60 days) leaves by himself.
// «↩ استرجاع» = forced back to the route, «❌ للحذف» = the "to delete" tab, «🗑️ حذف» there = disable in ERPNext after a confirm
// تعديلات المسودة بالعربي (للتاب "⚠ متسجلش") - a draft's fields in Arabic (for the "not written" tab)
const DRAFT_AR: Record<string, string> = { name: "الاسم", mobile: "الموبايل", area: "المنطقة", address: "العنوان", governorate: "المحافظة", segment: "النوع", rep: "الخط" };
const draftFieldsText = (f: DraftFields) =>
  Object.entries(f)
    .filter(([, v]) => typeof v === "string")
    .map(([k, v]) => `${DRAFT_AR[k] ?? k}: ${k === "rep" ? (v ? cfg.routes.find((r) => r.repId === v)?.name ?? (v === "__dist__" ? "موزع" : v === "__factory__" ? "عملاء المصنع" : v) : "زي ما كان") : v || "اتشال"}`)
    .join(" · ") || "—";
const TAB_HINT: Record<BasketTab, string> = {
  incomplete: "ناقص موبايل أو منطقة أو عنوان — اضغط على العميل علشان تكمل البيانات",
  mobile: "اكتب الموبايل في الخانة و«💾 حفظ» — بيفضل هنا لحد ما تضغط «↩ استرجاع»",
  area: "اختار / اكتب المنطقة (مش المحافظة) و«💾 حفظ» — بيفضل هنا لحد «↩ استرجاع»",
  address: "اكتب العنوان و«💾 حفظ» — بيفضل هنا لحد «↩ استرجاع»",
  inactive: "بياناته كاملة بس مشتراش من أكتر من 60 يوم — أول ما يشتري بيرجع لوحده، أو «↩ استرجاع»",
  delete: "قايمة اللي هتحذفهم بنفسك من ERPNext (الداشبورد مش بيمسح). «↩ رجّعه» = يرجع زي ما الداتا بتقول",
};
export function RouteBasket({ rows, tabsOf, enabled, drafts, moves, onOpen, onKeep, onToDelete, onUnstate, onDisable, routeName, dups = [], onDupOk, onMerge, dupDecisions, onDupRow, reps, onDupDelete, onMergeMany, linkedOf, unsynced, onRetry, erpBase, repRemoved, onRepRestore, onRepDelete }: {
  rows: CustomerRow[]; // عملاء السلة (الخط ده أو كل الخطوط) - the basket customers (this route or all)
  tabsOf: Map<string, BasketTab[]>;
  enabled: boolean;
  drafts: DraftApi;
  moves?: MoveApi;
  onOpen: (id: string) => void;
  onKeep: (ids: string[]) => void; // ↩ استرجاع للخط - forced back to the route
  onToDelete: (ids: string[]) => void; // ❌ للحذف
  onUnstate: (ids: string[]) => void; // ↩ رجّعه من "هيتحذفوا" - back from "to delete"
  onDisable: (id: string, name: string) => void; // 🗑️ حذف = قفله في ERPNext (بعد تأكيد) - disable in ERPNext (after a confirm)
  routeName?: (r: CustomerRow) => string; // عمود "الخط" (كل الخطوط) - a "route" column (all routes)
  // 👥 أسماء متكررة: مجموعات نفس الاسم (مناطق مختلفة) - repeated names: groups of the same name (different areas)
  dups?: CustomerRow[][];
  onDupOk?: (groupKey: string) => void; // ✓ محلات مختلفة
  onMerge?: (keep: CustomerRow, drop: CustomerRow) => void; // 🔀 دمج (بعد تأكيد) - merge (after a confirm)
  dupDecisions?: Map<string, string>; // قرار كل صف: distinct / review / main - each row's decision
  onDupRow?: (ids: string[], decision: "distinct" | "review" | "main" | "", group: string[]) => void;
  reps?: Map<string, CustomersRep>; // المندوب على كل صف (صورة واسم) - the rep on every row (photo and name)
  onDupDelete?: (rows: CustomerRow[]) => void; // ❌ للحذف للمحددين (بيتأكد من الحركات الأول) - to delete (checks transactions first)
  onMergeMany?: (keep: CustomerRow, drops: CustomerRow[]) => Promise<void>; // 🔀 دمج المحددين في ⭐ - merge the selected into ⭐
  linkedOf?: (ids: string[]) => Promise<Record<string, Record<string, number>>>; // عدد المستندات المربوطة (قراية بس) - linked documents (read-only)
  // ⚠ متسجلش في السيستم: تعديلات فشلت تتكتب في ERPNext (بالغلط بالعربي) - edits that failed to reach ERPNext (with the Arabic error)
  unsynced?: { row: CustomerRow; entry: DraftEntry }[];
  onRetry?: (ids: string[]) => Promise<void>; // 🔁 إعادة التسجيل
  erpBase?: string; // رابط العميل في ERPNext من غير الكود - the ERPNext customer link without the ID
  // 🗑️ محذوف من المندوب: شاله من تطبيقه (لسه في ERPNext)، وانت تقرر - removed by the rep (still in ERPNext); you decide
  repRemoved?: { row: CustomerRow; entry: { rep: string; reason: string; by: string; at: string } }[];
  onRepRestore?: (ids: string[]) => void; // ↩ رجّعه للمندوب
  onRepDelete?: (ids: string[]) => void; // 🗑️ للحذف (تاب "هيتحذفوا")
}) {
  const failedList = unsynced ?? [];
  const removedList = repRemoved ?? [];
  const allCounts = BASKET_TABS.map((t) => {
    if (t.key === "incomplete") {
      // Count customers missing ANY of mobile/area/address (union, not sum)
      // Use tabsOf to determine incomplete status
      return { ...t, n: rows.filter((r) => {
        const tabs = tabsOf.get(r.id) ?? [];
        return tabs.some((k) => k === "mobile" || k === "area" || k === "address");
      }).length };
    }
    return { ...t, n: rows.filter((r) => tabsOf.get(r.id)?.includes(t.key)).length };
  });
  // التابات اللي فيها حد بس (والفاضي بيختفي، وبيرجع لوحده لما حد جديد يبقى عنده المشكلة دي) - only tabs with items
  const counts = allCounts.filter((c) => c.n > 0);
  const [picked, setPicked] = useState<BasketTab | "dups" | "unsynced" | "repRemoved" | null>(null);
  const nOf = (k: BasketTab | "dups" | "unsynced" | "repRemoved") =>
    k === "dups" ? dups.length : k === "unsynced" ? failedList.length : k === "repRemoved" ? removedList.length : counts.find((c) => c.key === k)?.n ?? 0;
  // التاب المختار لو لسه فيه حد، وإلا أول تاب فيه حد - the picked tab while it has items, else the first non-empty one
  const firstTab: BasketTab | "dups" | "unsynced" | "repRemoved" | null = failedList.length ? "unsynced" : removedList.length ? "repRemoved" : counts[0]?.key ?? (dups.length ? "dups" : null);
  const tab: BasketTab | "dups" | "unsynced" | "repRemoved" | null = picked && nOf(picked) > 0 ? picked : firstTab;
  const [retrying, setRetrying] = useState<string | null>(null);
  const retry = async (ids: string[], key: string) => {
    if (!onRetry) return;
    setRetrying(key);
    try {
      await onRetry(ids);
    } finally {
      setRetrying(null);
    }
  };
  // قايمة القرارات المفتوحة لصف - the open decisions menu of a row
  const [menuFor, setMenuFor] = useState<string | null>(null);
  // ☑️ تحديد صفوف الأسماء المتكررة (جوه وبين المجموعات، Shift = من لحد) - selecting repeated-name rows (within and across groups, Shift = a range)
  const [dupSel, setDupSel] = useState<Set<string>>(new Set());
  const lastPick = useRef<number | null>(null);
  const dupFlat = useMemo(() => dups.flat(), [dups]);
  useEffect(() => {
    // اللي اختفى من المجموعات بيطلع من التحديد - rows gone from the groups leave the selection
    const live = new Set(dupFlat.map((r) => r.id));
    setDupSel((was) => (Array.from(was).every((id) => live.has(id)) ? was : new Set(Array.from(was).filter((id) => live.has(id)))));
  }, [dupFlat]);
  const toggleDup = (id: string, shift: boolean) => {
    const idx = dupFlat.findIndex((r) => r.id === id);
    // بداية المدى لازم تتاخد قبل ما تتغير (الـ setter بيشتغل بعدين) - read the range start before it changes (the setter runs later)
    const from = lastPick.current;
    setDupSel((was) => {
      const next = new Set(was);
      const on = !was.has(id);
      if (shift && from !== null) {
        const [a, b] = [Math.min(from, idx), Math.max(from, idx)];
        for (let i = a; i <= b; i++) {
          if (on) next.add(dupFlat[i].id);
          else next.delete(dupFlat[i].id);
        }
      } else if (on) next.add(id);
      else next.delete(id);
      return next;
    });
    lastPick.current = idx;
  };
  const selRows = dupFlat.filter((r) => dupSel.has(r.id));
  const namesList = (list: CustomerRow[]) => list.map((r) => `• ${r.name} — ${r.area ?? "من غير منطقة"}${r.repId && reps?.get(r.repId) ? ` (${reps.get(r.repId)!.name})` : ""}`).join("\n");
  const [mergeOpen, setMergeOpen] = useState(false);
  // المندوب على الصف: لافتة الخط + الصورة + الاسم - the rep on a row: route sign + photo + name
  const repCell = (r: CustomerRow) => {
    const rep = r.repId ? reps?.get(r.repId) : undefined;
    return (
      <span className="inline-flex items-center gap-1.5 min-w-0">
        <span className="shrink-0 rounded-md px-1.5 text-[12px] font-extrabold text-white" style={{ background: rep?.color ?? "#4B5563" }}>
          {r.isDistributor ? "موزع" : (routeName?.(r) || "المصنع")}
        </span>
        {rep && <RepAvatar id={rep.id} name={rep.name} color={rep.color} size={24} />}
        <span className="truncate text-[13px] font-bold text-gray-200">{rep?.name ?? "من غير مندوب"}</span>
      </span>
    );
  };
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  // اللي اشتروا قريب الأول (الأهم يتظبطوا) - recent buyers first (the most worth fixing)
  const tabRows = rows
    .filter((r) => {
      if (tab === "dups" || tab === "unsynced" || tab === "repRemoved" || tab === null) return false;
      if (tab === "incomplete") {
        const tabs = tabsOf.get(r.id) ?? [];
        return tabs.some((k) => k === "mobile" || k === "area" || k === "address");
      }
      return tabsOf.get(r.id)?.includes(tab);
    })
    .sort((a, b) => (a.daysSince ?? 1e9) - (b.daysSince ?? 1e9) || a.name.localeCompare(b.name, "ar"));
  const list = filterRows(tabRows, filters);
  const sel = useRowSelection(list.map((r) => r.id));
  const ids = sel.ids;
  const del = tab === "delete";
  const th = "px-1.5 py-1.5 text-center font-semibold text-gray-400 border-b border-cardBorder truncate";
  const td = "px-1.5 py-1 border-b border-cardBorder/60 text-center truncate";
  const act = "px-2 py-0.5 rounded-lg border text-[13px] font-bold whitespace-nowrap disabled:opacity-40";
  const missingChips = (r: CustomerRow) => {
    const tabs = tabsOf.get(r.id) ?? [];
    return tabs.filter((k) => k !== tab && k !== "inactive" && k !== "delete" && k !== "incomplete").map((k) => BASKET_TABS.find((t) => t.key === k)!.icon).join(" ");
  };
  const missingBadges = (r: CustomerRow) => {
    const tabs = tabsOf.get(r.id) ?? [];
    return tabs.filter((k) => k !== "inactive" && k !== "delete" && k !== "incomplete").map((k) => {
      const t = BASKET_TABS.find((tab) => tab.key === k);
      return t ? { key: k, icon: t.icon, label: t.label } : null;
    }).filter(Boolean);
  };
  return (
    <div className="h-full min-h-0 flex flex-col gap-2">
      <div className="shrink-0 flex flex-wrap items-center gap-2" role="tablist">
        {/* ⚠ متسجلش في السيستم (بيظهر بس لو في حاجة فشلت) - shown only when something failed */}
        {failedList.length > 0 && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "unsynced"}
            onClick={() => {
              setPicked("unsynced");
              sel.clear();
            }}
            className={`rounded-full border px-3 py-1 text-[14px] font-bold transition-colors ${
              tab === "unsynced" ? "border-statusRed bg-statusRed/40 text-white" : "border-statusRed/60 bg-statusRed/10 text-statusRed hover:bg-statusRed/20"
            }`}
          >
            ⚠ متسجلش في السيستم <span className="font-numbers">{formatNumber(failedList.length)}</span>
          </button>
        )}
        {/* 🗑️ محذوف من المندوب (بيظهر بس لو فيه حد) - shown only when someone is there */}
        {removedList.length > 0 && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "repRemoved"}
            onClick={() => {
              setPicked("repRemoved");
              sel.clear();
            }}
            className={`rounded-full border px-3 py-1 text-[14px] font-bold transition-colors ${
              tab === "repRemoved" ? "border-pink-300 bg-pink-500/40 text-white" : "border-pink-400/50 bg-card text-pink-200 hover:bg-pink-400/10"
            }`}
          >
            🗑️ محذوف من المندوب <span className="font-numbers">{formatNumber(removedList.length)}</span>
          </button>
        )}
        {counts.map((c) => {
          const on = c.key === tab;
          return (
            <button
              key={c.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => {
                setPicked(c.key);
                sel.clear();
              }}
              className={`rounded-full border px-3 py-1 text-[14px] font-bold transition-colors ${
                on
                  ? c.key === "delete"
                    ? "border-statusRed bg-statusRed/30 text-white"
                    : c.key === "incomplete"
                      ? "border-purple-400 bg-purple-500/40 text-white"
                      : "border-brandOrange bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white"
                  : `${c.key === "delete" ? "border-statusRed/40" : c.key === "incomplete" ? "border-purple-400/40" : "border-cardBorder"} bg-card text-gray-200 hover:bg-white/5`
              }`}
            >
              {c.icon} {c.label} <span className={`font-numbers ${on ? "text-white" : c.key === "delete" ? "text-statusRed" : "text-brandOrange"}`}>{formatNumber(c.n)}</span>
            </button>
          );
        })}
        {dups.length > 0 && (
        <button
          type="button"
          role="tab"
          aria-selected={tab === "dups"}
          onClick={() => {
            setPicked("dups");
            sel.clear();
          }}
          className={`rounded-full border px-3 py-1 text-[14px] font-bold transition-colors ${
            tab === "dups" ? "border-sky-300 bg-sky-500/40 text-white" : "border-sky-400/40 bg-card text-gray-200 hover:bg-white/5"
          }`}
        >
          👥 أسماء متكررة <span className={`font-numbers ${tab === "dups" ? "text-white" : "text-sky-300"}`}>{formatNumber(dups.length)}</span>
        </button>
        )}
        <p className="ms-auto text-[13px] text-gray-400">
          {tab === "dups"
            ? "نفس الاسم ونفس المنطقة أو نفس الموبايل: قرار لكل صف من «⋯ قرار» (ادمجه في ⭐ / محل مختلف / للحذف / محتاج مراجعة)، والمجموعة بتختفي لما صفوفها تتحسم"
            : tab === "unsynced"
              ? "تعديلات اتحفظت عندنا بس ERPNext رفضها — الغلط مكتوب جنب كل عميل. صلّح السبب و«🔁 إعادة التسجيل»"
              : tab === "repRemoved"
                ? "المندوب شالهم من تطبيقه (لسه موجودين في ERPNext). «↩ رجّعه للمندوب» أو «🗑️ للحذف» (لتاب هيتحذفوا)"
              : tab
                ? TAB_HINT[tab]
                : ""}
          {!enabled && <span className="text-statusRed font-bold"> ⚠ DATABASE_URL مش متظبط</span>}
        </p>
      </div>
      {tabRows.length > 0 && <FilterBar rows={tabRows} value={filters} onChange={setFilters} shown={list.length} />}
      <div className="rv-wrap flex-1 min-h-0 overflow-y-auto overflow-x-hidden rounded-2xl border border-cardBorder bg-card/90 p-3 outline-none" tabIndex={0} onKeyDown={sel.onTableKey}>
        {tab === null ? (
          <p className="text-center text-statusGreen font-bold py-12">✓ مفيش حاجة محتاجة مراجعة هنا</p>
        ) : tab === "repRemoved" ? (
          // ===== 🗑️ محذوف من المندوب - removed by the rep =====
          <table className="w-full border-separate border-spacing-0 text-[14px] leading-[1.9]">
            <thead>
              <tr>
                <th className={`${th} text-start`}>العميل</th>
                <th className={th}>المنطقة</th>
                <th className={th}>الموبايل</th>
                <th className={th}>آخر شرا</th>
                <th className={th}>مين شاله</th>
                <th className={th}>إمتى</th>
                <th className={`${th} text-start`}>السبب</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {removedList.map(({ row, entry }) => (
                <tr key={row.id}>
                  <td className={`${td} text-start`}>
                    <button type="button" onClick={() => onOpen(row.id)} className="font-bold text-white hover:underline text-start">
                      {row.name}
                    </button>
                  </td>
                  <td className={td}>{row.area ?? "—"}</td>
                  <td className={`${td} font-numbers`} dir="ltr">
                    {row.mobile ?? "—"}
                  </td>
                  <td className={td}>{row.lastDate ? fmtDate(row.lastDate) : <span className="text-statusRed">مشتراش</span>}</td>
                  <td className={td}>{entry.by || "—"}</td>
                  <td className={`${td} text-gray-400 text-[12px]`}>{entry.at ? `${fmtDate(entry.at.slice(0, 10))} ${formatTime12(entry.at)}` : "—"}</td>
                  <td className={`${td} text-start whitespace-normal text-gray-300`}>{entry.reason || "—"}</td>
                  <td className={`${td} whitespace-nowrap`}>
                    <span className="inline-flex items-center gap-1.5">
                      <button type="button" disabled={!enabled} onClick={() => onRepRestore?.([row.id])} className={`${act} border-statusGreen/50 text-statusGreen hover:bg-statusGreen/10`}>
                        ↩ رجّعه للمندوب
                      </button>
                      <button type="button" disabled={!enabled} onClick={() => onRepDelete?.([row.id])} className={`${act} border-statusRed/50 text-statusRed hover:bg-statusRed/10`}>
                        🗑️ للحذف
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : tab === "unsynced" ? (
          // ===== ⚠ متسجلش في السيستم - not written to ERPNext =====
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[14px] text-gray-300">
                <N value={failedList.length} className="text-white font-bold" /> عميل تعديلاته متسجلتش في ERPNext
              </span>
              <button
                type="button"
                disabled={!!retrying || !onRetry}
                onClick={() => void retry(failedList.map((f) => f.row.id), "all")}
                className="ms-auto px-3 py-1 rounded-xl border border-statusAmber/60 text-statusAmber text-[14px] font-extrabold hover:bg-statusAmber/10 disabled:opacity-40"
              >
                {retrying === "all" ? "جاري التسجيل..." : "🔁 إعادة تسجيل الكل"}
              </button>
            </div>
            <table className="w-full border-separate border-spacing-0 text-[14px] leading-[1.9]">
              <thead>
                <tr>
                  <th className={`${th} text-start`}>العميل</th>
                  {routeName && <th className={th}>الخط</th>}
                  <th className={`${th} text-start`}>اللي متسجلش</th>
                  <th className={`${th} text-start`}>السبب</th>
                  <th className={th}>إمتى</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody>
                {failedList.map(({ row, entry }) => (
                  <tr key={row.id} className="align-top">
                    <td className={`${td} text-start`}>
                      <button type="button" onClick={() => onOpen(row.id)} className="font-bold text-white hover:underline text-start">
                        {row.name}
                      </button>
                    </td>
                    {routeName && <td className={td}>{routeName(row) || "—"}</td>}
                    <td className={`${td} text-start whitespace-normal text-gray-200`}>{draftFieldsText(entry.fields)}</td>
                    <td className={`${td} text-start whitespace-normal text-statusRed font-bold`}>⚠ {storedErrorAr(entry.error ?? "")}</td>
                    <td className={`${td} text-gray-400 text-[12px]`}>{entry.at ? `${fmtDate(entry.at.slice(0, 10))} ${formatTime12(entry.at)}` : "—"}</td>
                    <td className={`${td} whitespace-nowrap`}>
                      <span className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!!retrying || !onRetry}
                          onClick={() => void retry([row.id], row.id)}
                          className="px-2 py-0.5 rounded-lg border border-statusAmber/60 text-statusAmber text-[13px] font-bold hover:bg-statusAmber/10 disabled:opacity-40"
                        >
                          {retrying === row.id ? "..." : "🔁 إعادة التسجيل"}
                        </button>
                        {erpBase && (
                          <a href={`${erpBase}${encodeURIComponent(row.id)}`} target="_blank" rel="noreferrer" className="px-2 py-0.5 rounded-lg border border-cardBorder text-gray-300 text-[13px] font-bold hover:bg-white/5">
                            افتح في ERPNext ↗
                          </a>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : tab === "dups" ? (
          dups.length === 0 ? (
            <p className="text-center text-statusGreen font-bold py-12">✓ مفيش أسماء متكررة محتاجة قرار</p>
          ) : (
            <div className="flex flex-col gap-3">
              {dups.map((g) => {
                const gk = g.map((r) => r.id).sort().join("|");
                // ⭐ الأساسي: اللي اتختار (محفوظ)، وإلا اللي عليه فواتير أكتر - the chosen one (saved), else the one with most invoices
                const keepId = g.find((r) => dupDecisions?.get(r.id) === "main")?.id ?? g.slice().sort((a, b) => b.all.invoices - a.all.invoices)[0].id;
                const groupIds = g.map((r) => r.id);
                const keep = g.find((r) => r.id === keepId)!;
                return (
                  <section key={gk} className="rounded-xl border border-cardBorder bg-background/40 p-2">
                    <h4 className="flex flex-wrap items-center gap-2 text-[15px] font-extrabold text-white mb-1">
                      👥 {g[0].name.replace(/\s+-\s+\S.*$/, "")} <span className="text-gray-400 font-bold text-[13px]">({formatNumber(g.length)})</span>
                      <button
                        type="button"
                        disabled={!enabled}
                        onClick={() => onDupOk?.(gk)}
                        className={`ms-auto ${act} border-statusGreen/50 text-statusGreen hover:bg-statusGreen/10`}
                        title="كل واحد فيهم محل لوحده — المجموعة بتختفي (وبترجع لو انضم لها حد جديد)"
                      >
                        ✓ محلات مختلفة
                      </button>
                    </h4>
                    <table className="rv-table border-separate border-spacing-0 leading-[1.9]">
                      <thead>
                        <tr>
                          <th className={th} style={{ width: 34 }}>
                            <input
                              type="checkbox"
                              aria-label="حدد المجموعة"
                              checked={g.every((r) => dupSel.has(r.id))}
                              onChange={(e) => setDupSel((was) => {
                                const next = new Set(was);
                                for (const r of g) {
                                  if (e.target.checked) next.add(r.id);
                                  else next.delete(r.id);
                                }
                                return next;
                              })}
                              className="accent-brandOrange w-4 h-4"
                            />
                          </th>
                          <th className={th} style={{ width: 60 }}>الأساسي</th>
                          <th className={`${th} text-start`}>الاسم في ERPNext</th>
                          <th className={th} style={{ width: 210 }}>الخط والمندوب</th>
                          <th className={th} style={{ width: 130 }}>📍 المنطقة</th>
                          <th className={th} style={{ width: 120 }}>☎️ الموبايل</th>
                          <th className={th} style={{ width: "20%" }}>🏠 العنوان</th>
                          <th className={th} style={{ width: 104 }}>آخر شراء</th>
                          <th className={th} style={{ width: 70 }}>فواتير</th>
                          <th className={th} style={{ width: 150 }}></th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.map((r) => {
                          const isKeep = r.id === keepId;
                          return (
                            <tr key={r.id} className={dupSel.has(r.id) ? "bg-brandOrange/15" : isKeep ? "bg-statusGreen/10" : "hover:bg-white/5"}>
                              <td className={td}>
                                <input
                                  type="checkbox"
                                  aria-label={`حدد ${r.name}`}
                                  checked={dupSel.has(r.id)}
                                  onChange={() => undefined}
                                  onClick={(e) => toggleDup(r.id, e.shiftKey)}
                                  className="accent-brandOrange w-4 h-4"
                                />
                              </td>
                              <td className={td}>
                                <button
                                  type="button"
                                  disabled={!enabled || isKeep}
                                  onClick={() => onDupRow?.([r.id], "main", groupIds)}
                                  className={`text-[18px] leading-none ${isKeep ? "text-brandYellow" : "text-gray-600 hover:text-gray-300"}`}
                                  title="⭐ خليه الأساسي"
                                >
                                  ★
                                </button>
                              </td>
                              <td className="px-1.5 py-1 border-b border-cardBorder/60">
                                <button type="button" onClick={() => onOpen(r.id)} className="text-white font-semibold hover:underline text-start leading-snug line-clamp-2 break-words">
                                  {r.name}
                                </button>
                                {dupDecisions?.get(r.id) === "review" && (
                                  <span className="ms-1 inline-block rounded-full border border-statusAmber/60 bg-statusAmber/15 px-2 text-[11px] font-extrabold text-statusAmber align-middle">محتاج مراجعة</span>
                                )}
                              </td>
                              <td className={`${td} text-start`}>{repCell(r)}</td>
                              <td className={`${td} text-gray-300`}>{r.area ?? "—"}</td>
                              <td className={`${td} text-gray-300 font-numbers`} dir="ltr">{r.mobile ?? "—"}</td>
                              <td className={`${td} text-gray-300`} title={r.address ?? ""}>{r.addr?.line1 || r.address || "—"}</td>
                              <td className={`${td} text-gray-300`}>{r.lastDate ? fmtDate(r.lastDate) : <span className="text-statusRed">مشتراش</span>}</td>
                              <td className={`${td} text-gray-300 font-numbers`}>{formatNumber(r.all.invoices)}</td>
                              <td className={`${td} overflow-visible`}>
                                {isKeep ? (
                                  <span className="text-[12px] font-bold text-brandYellow">⭐ الأساسي</span>
                                ) : (
                                  // قايمة قرارات الصف - the row's decisions menu
                                  <div className="relative inline-block" onMouseLeave={() => setMenuFor((m) => (m === r.id ? null : m))}>
                                    <button
                                      type="button"
                                      disabled={!enabled}
                                      onClick={() => setMenuFor((m) => (m === r.id ? null : r.id))}
                                      aria-expanded={menuFor === r.id}
                                      className={`${act} border-cardBorder text-gray-100 hover:bg-white/5`}
                                    >
                                      ⋯ قرار
                                    </button>
                                    {menuFor === r.id && (
                                      <div role="menu" className="absolute end-0 top-full z-20 mt-1 min-w-[190px] rounded-xl border border-cardBorder bg-card p-1 shadow-2xl flex flex-col text-start">
                                        {[
                                          // 🔒 الدمج مقفول (customers.allowDestructive) - merging is locked
                                          ...(cfg.allowDestructive ? [{ label: "🔀 ادمجه في ⭐", hint: `نفس الشخص: بياناته الناقصة وفواتيره بتروح لـ «${keep.name}» وهو بيتشال`, run: () => onMerge?.(keep, r) }] : []),
                                          { label: "✓ محل مختلف", hint: "محل تاني — بيطلع من المجموعة", run: () => onDupRow?.([r.id], "distinct", groupIds) },
                                          { label: "❌ للحذف", hint: "لتاب «هيتحذفوا» (بتحذفه انت بعدين)", run: () => onToDelete([r.id]) },
                                          dupDecisions?.get(r.id) === "review"
                                            ? { label: "↩ شيل «محتاج مراجعة»", hint: "", run: () => onDupRow?.([r.id], "", groupIds) }
                                            : { label: "🛠️ للمراجعة", hint: "مش متأكد — بيفضل في المجموعة بعلامة", run: () => onDupRow?.([r.id], "review", groupIds) },
                                          { label: "⭐ خليه الأساسي", hint: "", run: () => onDupRow?.([r.id], "main", groupIds) },
                                        ].map((m) => (
                                          <button
                                            key={m.label}
                                            type="button"
                                            role="menuitem"
                                            title={m.hint}
                                            onClick={() => {
                                              setMenuFor(null);
                                              m.run();
                                            }}
                                            className="rounded-lg px-2 py-1 text-start text-[13px] font-bold text-gray-100 hover:bg-white/10 whitespace-nowrap"
                                          >
                                            {m.label}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </section>
                );
              })}
            </div>
          )
        ) : list.length === 0 ? (
          <p className="text-center text-gray-500 py-12">{tabRows.length ? "مفيش حد بالفلاتر دي" : del ? "مفيش حد هنا — «❌ للحذف» من أي تاب بينقله هنا" : "مفيش حد هنا ✓"}</p>
        ) : (
          <table className="rv-table border-separate border-spacing-0 leading-[1.9]">
            <thead>
              <tr>
                <SelectAllHead sel={sel} className={th} />
                <th className={`${th} text-start`}>الاسم</th>
                {routeName && <th className={th} style={{ width: 70 }}>الخط</th>}
                <th className={th} style={{ width: 130 }}>📍 المنطقة</th>
                <th className={th} style={{ width: 120 }}>☎️ الموبايل</th>
                <th className={th} style={{ width: "22%" }}>🏠 العنوان</th>
                <th className={th} style={{ width: 100 }}>المحافظة</th>
                <th className={th} style={{ width: 104 }}>آخر شراء</th>
                <th className={th} style={{ width: 76 }}>المديونية</th>
                <th className={th} style={{ width: 196 }}></th>
              </tr>
            </thead>
            <tbody>
              {list.map((r, index) => (
                <tr key={r.id} className="hover:bg-white/5">
                  <SelectCell sel={sel} index={index} id={r.id} label={r.name} />
                  <td className="px-1.5 py-1 border-b border-cardBorder/60">
                    <button type="button" onClick={() => onOpen(r.id)} title={r.name} className="text-white font-semibold hover:underline text-start leading-snug line-clamp-2 break-words">
                      {r.name}
                    </button>
                    <div className="flex flex-wrap gap-1 mt-0.5">
                      {missingBadges(r).map((b) => (
                        <span key={b!.key} className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full border border-statusAmber/60 bg-statusAmber/15 text-[11px] font-bold text-statusAmber" title={b!.label}>
                          {b!.icon}
                        </span>
                      ))}
                    </div>
                    {missingChips(r) && <span className="block text-[11px] text-gray-500" title="ناقصه كمان">ناقص كمان: {missingChips(r)}</span>}
                    {((tab === "mobile" && r.mobile) || (tab === "area" && r.areaKey) || (tab === "address" && (r.address || r.gps))) && (
                      <span className="mt-0.5 inline-block rounded-full border border-statusGreen/60 bg-statusGreen/15 px-2 text-[11px] font-extrabold text-statusGreen" title="البيانات اتملت — اضغط «↩ استرجاع» عشان يرجع لمنطقته">
                        ✓ اتملا — ↩ استرجاع
                      </span>
                    )}
                    <MovedBadge r={r} api={moves} />
                  </td>
                  {routeName && <td className={`${td} text-gray-200 font-bold`}>{routeName(r) || "—"}</td>}
                  <EditCell r={r} k="area" api={drafts} />
                  <EditCell r={r} k="mobile" api={drafts} />
                  <EditCell r={r} k="address" api={drafts} clamp />
                  <EditCell r={r} k="governorate" api={drafts} />
                  <td className={`${td} text-gray-300 leading-tight`}>
                    {r.lastDate ? (
                      <>
                        <span className="block truncate">{fmtDate(r.lastDate)}</span>
                        <span className={`block text-[11px] ${(r.daysSince ?? 0) > cfg.status.stoppedDays ? "text-statusRed" : "text-gray-500"}`}>({r.daysSince} يوم)</span>
                      </>
                    ) : (
                      <span className="text-statusRed">مشتراش</span>
                    )}
                  </td>
                  <td className={td}>
                    <N value={r.debt} className={r.debt > 0.5 ? "text-brandOrange font-bold" : "text-gray-600"} />
                  </td>
                  <td className={td}>
                    <div className="flex items-center gap-1 justify-end">
                      {/* ✏️ تعديلات الصف ده لسه متحفظتش - this row's edits are not saved yet */}
                      {drafts.staged.has(r.id) && (
                        <>
                          <button type="button" onClick={() => void drafts.commit(r.id)} className={`${act} border-statusAmber/70 bg-statusAmber/15 text-statusAmber hover:bg-statusAmber/25`}>
                            💾 حفظ
                          </button>
                          <button type="button" onClick={() => drafts.discard(r.id)} className={`${act} border-cardBorder text-gray-300 hover:bg-white/5`}>
                            إلغاء
                          </button>
                        </>
                      )}
                      {del ? (
                        <>
                          <button type="button" disabled={!enabled} onClick={() => onUnstate([r.id])} className={`${act} border-statusGreen/50 text-statusGreen hover:bg-statusGreen/10`} title="يرجع زي ما الداتا بتقول">
                            ↩ رجّعه
                          </button>
                          {cfg.allowDestructive && (
                            <button type="button" disabled={!enabled} onClick={() => onDisable(r.id, r.name)} className={`${act} border-statusRed/60 text-statusRed hover:bg-statusRed/10`} title="بيتمسح من ERPNext بعد تأكيد">
                              🗑️ حذف
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button type="button" disabled={!enabled} onClick={() => onKeep([r.id])} className={`${act} border-statusGreen/50 text-statusGreen hover:bg-statusGreen/10`} title="يرجع للخط ومنطقته حتى لو ناقصه حاجة">
                            ↩ استرجاع
                          </button>
                          <button type="button" disabled={!enabled} onClick={() => onToDelete([r.id])} className={`${act} border-statusRed/50 text-statusRed hover:bg-statusRed/10`} title="لتاب «هيتحذفوا»">
                            ❌ للحذف
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {/* ☑️ شريط المحددين في الأسماء المتكررة - the selected repeated-name rows bar */}
      {tab === "dups" && selRows.length > 0 && (
        <div className="shrink-0 sticky bottom-0 z-[3] flex flex-wrap items-center gap-2 rounded-2xl border border-brandOrange/60 bg-card px-3 py-2 shadow-2xl">
          <span className="text-[14px] font-extrabold text-white">☑️ {formatNumber(selRows.length)} محددين</span>
          {cfg.allowDestructive && (
            <button type="button" disabled={!enabled || selRows.length < 2} onClick={() => setMergeOpen(true)} className={`${bulkBtn} border-statusAmber/60 text-statusAmber hover:bg-statusAmber/10`}>
              🔀 دول نفس العميل — ادمجهم
            </button>
          )}
          <button
            type="button"
            disabled={!enabled}
            onClick={() => {
              if (!window.confirm(`✓ محلات مختلفة (بيطلعوا من المجموعات):\n${namesList(selRows)}`)) return;
              onDupRow?.(selRows.map((r) => r.id), "distinct", dupFlat.map((r) => r.id));
              setDupSel(new Set());
            }}
            className={`${bulkBtn} border-statusGreen/50 text-statusGreen hover:bg-statusGreen/10`}
          >
            ✓ محلات مختلفة
          </button>
          <button
            type="button"
            disabled={!enabled}
            onClick={() => {
              onDupDelete?.(selRows);
              setDupSel(new Set());
            }}
            className={`${bulkBtn} border-statusRed/50 text-statusRed hover:bg-statusRed/10`}
          >
            ❌ للحذف
          </button>
          <button
            type="button"
            disabled={!enabled}
            onClick={() => {
              if (!window.confirm(`🛠️ محتاج مراجعة:\n${namesList(selRows)}`)) return;
              onDupRow?.(selRows.map((r) => r.id), "review", dupFlat.map((r) => r.id));
              setDupSel(new Set());
            }}
            className={`${bulkBtn} border-statusAmber/50 text-statusAmber hover:bg-statusAmber/10`}
          >
            🛠️ محتاج مراجعة
          </button>
          <button type="button" onClick={() => setDupSel(new Set())} className="ms-auto text-[13px] text-gray-400 hover:text-white">
            ✕ شيل التحديد
          </button>
        </div>
      )}
      {mergeOpen && onMergeMany && (
        <MergeDialog
          rows={selRows}
          reps={reps}
          routeName={routeName}
          linkedOf={linkedOf}
          defaultKeep={selRows.find((r) => dupDecisions?.get(r.id) === "main")?.id ?? selRows.slice().sort((a, b) => b.all.invoices - a.all.invoices)[0]?.id}
          onClose={() => setMergeOpen(false)}
          onConfirm={async (keep, drops) => {
            await onMergeMany(keep, drops);
            setMergeOpen(false);
            setDupSel(new Set());
          }}
        />
      )}
      <BulkBar count={tab === "dups" ? 0 : ids.length} onClear={sel.clear}>
        {del ? (
          <button
            type="button"
            disabled={!enabled}
            onClick={() => {
              if (!confirmBulk("↩ هترجّعهم من «هيتحذفوا»", ids.length)) return;
              onUnstate(ids);
              sel.clear();
            }}
            className={`${bulkBtn} border-statusGreen/50 text-statusGreen hover:bg-statusGreen/10`}
          >
            ↩ رجّعهم
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={!enabled}
              onClick={() => {
                if (!confirmBulk("↩ هترجّعهم للخط", ids.length)) return;
                onKeep(ids);
                sel.clear();
              }}
              className={`${bulkBtn} border-statusGreen/50 text-statusGreen hover:bg-statusGreen/10`}
            >
              ↩ استرجاع
            </button>
            <button
              type="button"
              disabled={!enabled}
              onClick={() => {
                if (!confirmBulk("❌ هتنقلهم لـ «هيتحذفوا»", ids.length)) return;
                onToDelete(ids);
                sel.clear();
              }}
              className={`${bulkBtn} border-statusRed/50 text-statusRed hover:bg-statusRed/10`}
            >
              ❌ للحذف
            </button>
          </>
        )}
        {/* ✏️ حفظ الكل للتعديلات المتحفظتش - save all staged edits */}
        {Array.from(drafts.staged.keys()).length > 0 && (
          <button
            type="button"
            disabled={!drafts.enabled}
            onClick={async () => {
              const stagedIds = Array.from(drafts.staged.keys());
              let ok = 0;
              for (const id of stagedIds) if (await drafts.commit(id)) ok += 1;
              if (ok === stagedIds.length) sel.clear();
            }}
            className={`${bulkBtn} border-statusAmber/70 bg-statusAmber/15 text-statusAmber hover:bg-statusAmber/25`}
          >
            💾 حفظ الكل ({formatNumber(Array.from(drafts.staged.keys()).length)})
          </button>
        )}
        {moves && (
          <MoveButton
            ids={ids}
            api={{ ...moves, move: (l, to) => (confirmBulk(`هتنقل لـ ${moves.label(to)}`, l.length) ? moves.move(l, to) : Promise.resolve(false)) }}
            onDone={sel.clear}
            className={`${bulkBtn} border-statusAmber/60 text-statusAmber hover:bg-statusAmber/10`}
            title="انقل المحددين لخط تاني"
          >
            🔀 نقل لخط…
          </MoveButton>
        )}
        <BulkEdit
          ids={ids}
          areas={drafts.areas}
          disabled={!drafts.enabled}
          onApply={async (fields) => {
            const ok = await drafts.saveMany(ids, fields);
            if (ok) sel.clear();
            return ok;
          }}
        />
      </BulkBar>
    </div>
  );
}

// ===== 🔀 دمج: تختار ⭐ وبتشوف بالظبط هيحصل إيه، وعدد المستندات المربوطة بكل واحد قبل التأكيد =====
// Merge: pick ⭐ and see exactly what will happen, with each one's linked documents count, before confirming
const DOC_AR: Record<string, string> = { "Sales Invoice": "فاتورة", "Payment Entry": "دفعة", "Journal Entry": "قيد", "Delivery Note": "إذن تسليم", "Sales Order": "أمر بيع" };
function MergeDialog({ rows, reps, routeName, linkedOf, defaultKeep, onClose, onConfirm }: {
  rows: CustomerRow[];
  reps?: Map<string, CustomersRep>;
  routeName?: (r: CustomerRow) => string;
  linkedOf?: (ids: string[]) => Promise<Record<string, Record<string, number>>>;
  defaultKeep?: string;
  onClose: () => void;
  onConfirm: (keep: CustomerRow, drops: CustomerRow[]) => Promise<void>;
}) {
  const [keepId, setKeepId] = useState(defaultKeep ?? rows[0]?.id);
  const [linked, setLinked] = useState<Record<string, Record<string, number>> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let off = false;
    linkedOf?.(rows.map((r) => r.id)).then((x) => !off && setLinked(x)).catch(() => !off && setLinked({}));
    return () => {
      off = true;
    };
  }, [rows, linkedOf]);
  const keep = rows.find((r) => r.id === keepId) ?? rows[0];
  const drops = rows.filter((r) => r.id !== keep.id);
  const docs = (id: string) => {
    const l = linked?.[id];
    if (!linked) return "…";
    const parts = Object.entries(l ?? {}).map(([d, n]) => `${formatNumber(n)} ${DOC_AR[d] ?? d}`);
    return parts.length ? parts.join("، ") : "مفيش مستندات";
  };
  const fills = (d: CustomerRow) =>
    [!keep.mobile && d.mobile ? "الموبايل" : "", !keep.areaKey && d.area ? "المنطقة" : "", !(keep.addr?.line1 || keep.address) && (d.addr?.line1 || d.address) ? "العنوان" : ""].filter(Boolean);
  return createPortal(
    <div className="fixed inset-0 z-[96] flex items-center justify-center bg-black/70 p-4" dir="rtl" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="w-[min(760px,96vw)] max-h-[90vh] overflow-y-auto rounded-2xl border border-cardBorder bg-card p-4 shadow-2xl">
        <h3 className="text-[19px] font-extrabold text-white">🔀 دول نفس العميل — ادمجهم</h3>
        <p className="text-[13px] text-gray-400 mt-1">اختار الأساسي ⭐ (اللي هيفضل). الدمج بيحصل في ERPNext بـ Rename + Merge: الفواتير والدفعات بتتنقل للأساسي زي ما هي، من غير ما حاجة تتلغي.</p>
        <div className="mt-3 flex flex-col gap-1.5">
          {rows.map((r) => {
            const rep = r.repId ? reps?.get(r.repId) : undefined;
            return (
              <label key={r.id} className={`flex items-center gap-2 rounded-xl border px-2 py-1.5 cursor-pointer ${r.id === keep.id ? "border-brandYellow/70 bg-brandYellow/10" : "border-cardBorder hover:bg-white/5"}`}>
                <input type="radio" name="keep" checked={r.id === keep.id} onChange={() => setKeepId(r.id)} className="accent-brandOrange" />
                <span className="text-[18px] leading-none">{r.id === keep.id ? "⭐" : "·"}</span>
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-[14px] font-bold text-white">{r.name}</span>
                  <span className="block truncate text-[12px] text-gray-400">
                    {routeName?.(r) || "المصنع"} · {rep?.name ?? "من غير مندوب"} · {r.area ?? "من غير منطقة"} · {r.mobile ?? "من غير موبايل"}
                  </span>
                </span>
                <span className="shrink-0 text-[12px] font-bold text-gray-300">{docs(r.id)}</span>
              </label>
            );
          })}
        </div>
        <div className="mt-3 rounded-xl border border-statusAmber/50 bg-statusAmber/10 p-3 text-[13px] text-gray-100 leading-[1.9]">
          <p className="font-extrabold text-statusAmber">اللي هيحصل بالظبط:</p>
          {drops.map((d) => (
            <p key={d.id}>
              • «{d.name}»: {fills(d).length ? `${fills(d).join(" و")} بيتنسخ لـ «${keep.name}»، ` : ""}
              {linked ? `${docs(d.id)} بيتنقلوا لـ «${keep.name}» (من غير إلغاء)` : "المستندات بتتنقل…"}، وبعدين «{d.name}» بيتشال من ERPNext.
            </p>
          ))}
          <p className="text-gray-400 mt-1">⚠ الدمج مالوش رجوع من الداشبورد. ERPNext بيكتب اسم الأساسي على المستندات المنقولة.</p>
        </div>
        <div className="mt-4 flex items-center justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="px-4 py-1.5 rounded-xl border border-cardBorder text-gray-200 font-bold hover:bg-white/5">
            إلغاء
          </button>
          <button
            type="button"
            disabled={busy || !linked || drops.length === 0}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm(keep, drops);
              } finally {
                setBusy(false);
              }
            }}
            className="px-4 py-1.5 rounded-xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white font-extrabold disabled:opacity-50"
          >
            {busy ? "جاري الدمج..." : `🔀 ادمج ${formatNumber(drops.length)} في ⭐ «${keep.name}»`}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ===== 🖨️ تقرير الخط للطباعة (A4 بالطول، أبيض) - the printable route report (A4 portrait, white) =====
// بيتعرض فوق الصفحة، وزرار الطباعة بيفتح نافذة المتصفح (اختار "Save as PDF"): اسم الملف من عنوان الصفحة
// Shown over the page; the print button opens the browser dialog (choose "Save as PDF"): the file name is the page title
export function RouteReport({ routeName, rep, reps, badge, rows, issues, inactiveDays, today, onBack, onBackRoutes }: {
  routeName: string;
  rep: CustomersRep;
  reps: Map<string, CustomersRep>;
  badge: ReactNode; // لافتة الخط + صورة المندوب + العربية - the route sign + rep photo + van
  rows: CustomerRow[];
  issues: Record<IssueKey, CustomerRow[]>;
  inactiveDays: number;
  today: string;
  onBack: () => void;
  onBackRoutes: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const groups = useMemo(() => {
    const map = new Map<string, { label: string; rows: CustomerRow[] }>();
    for (const r of rows) {
      const g = map.get(r.areaKey) ?? { label: r.area ?? "بدون منطقة", rows: [] };
      g.rows.push(r);
      map.set(r.areaKey, g);
    }
    return Array.from(map.entries())
      .sort(([ka, a], [kb, b]) => (ka === "" ? 1 : kb === "" ? -1 : b.rows.length - a.rows.length))
      .map(([, g]) => ({ ...g, rows: g.rows.slice().sort((a, b) => a.name.localeCompare(b.name, "ar")) }));
  }, [rows]);
  const fileName = `تقرير-${routeName.trim().replace(/\s+/g, "-")}-${today}`;
  const print = () => {
    const was = document.title;
    document.title = fileName;
    const restore = () => {
      document.title = was;
      window.removeEventListener("afterprint", restore);
    };
    window.addEventListener("afterprint", restore);
    window.print();
  };
  const active = rows.filter((r) => r.daysSince !== null && r.daysSince <= inactiveDays).length;
  const summary: [string, number][] = [
    ["العملاء", rows.length],
    [`نشطين (آخر ${inactiveDays} يوم)`, active],
    [`مش نشطين (+${cfg.status.activeDays} يوم)`, issues.inactive.length],
    ["من غير عنوان", issues.address.length],
    ["من غير موبايل", issues.mobile.length],
    ["من غير منطقة", issues.area.length],
    ["أكتر من مندوب", issues.conflict.length],
  ];
  const now = new Date();
  const dateText = `${fmtDate(today)} — ${formatTime12(now, true)}`;
  let index = 0;
  const cell = "border border-gray-300 px-1.5 py-1 align-top";
  const head = "border border-gray-400 bg-gray-100 px-1.5 py-1 font-bold text-[10px]";

  const sheet = (
    <div className="print-root fixed inset-0 z-[60] overflow-auto bg-black/80" dir="rtl">
      {/* شريط فوق التقرير (مش بيتطبع) - the bar above the report (not printed) */}
      <div className="print-toolbar sticky top-0 z-[1] flex items-center gap-2 bg-card border-b border-cardBorder px-4 py-2">
        <button type="button" onClick={onBackRoutes} className="flex items-center gap-1 px-2.5 py-1 rounded-xl border border-cardBorder bg-background text-gray-200 font-bold text-[14px]">
          <ArrowRight size={16} /> رجوع للخطوط
        </button>
        <button type="button" onClick={onBack} className="flex items-center gap-1 px-2.5 py-1 rounded-xl border border-cardBorder bg-background text-gray-200 font-bold text-[14px]">
          <ArrowRight size={16} /> رجوع للخط
        </button>
        <span className="text-gray-400 text-[13px]">معاينة الطباعة — A4 بالطول · الملف: {fileName}.pdf</span>
        <button type="button" onClick={print} className="ms-auto flex items-center gap-2 px-4 py-1.5 rounded-xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white font-extrabold">
          <Printer size={18} /> طباعة / حفظ PDF
        </button>
      </div>

      <div className="print-sheet mx-auto my-6 w-[210mm] bg-white text-black shadow-2xl p-[10mm] text-[11px] leading-[1.55]" style={{ fontFamily: "var(--font-cairo), Cairo, Arial, sans-serif" }}>
        {/* رأس التقرير - the report header */}
        <div className="flex items-center gap-3 border-b-2 border-gray-800 pb-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" className="w-14 h-14 object-contain" />
          <div className="flex-1">
            <p className="text-[11px] text-gray-600">{dashboardConfig.sales.repApp.companyName}</p>
            <h1 className="text-[20px] font-extrabold leading-tight">تقرير {routeName} — مراجعة العملاء</h1>
            <p className="text-[11px] text-gray-700">
              المندوب: <b>{rep.name}</b> · العربية: <b>{rep.van}</b> · التاريخ: <b>{dateText}</b>
            </p>
          </div>
          <div className="flex items-center gap-2">{badge}</div>
        </div>

        {/* الملخص - the summary */}
        <div className="grid grid-cols-7 gap-1.5 my-3">
          {summary.map(([label, value]) => (
            <div key={label} className="border border-gray-300 rounded-md px-1.5 py-1 text-center">
              <p className="text-[9px] text-gray-600 leading-tight">{label}</p>
              <p className="text-[16px] font-extrabold font-numbers">{formatNumber(value)}</p>
            </div>
          ))}
        </div>

        {/* كل العملاء متجمعين بالمنطقة (عنوان الجدول بيتكرر في كل صفحة) - every customer by area (the header repeats per page) */}
        <h2 className="text-[14px] font-extrabold mt-2 mb-1">كل عملاء الخط ({formatNumber(rows.length)})</h2>
        <table className="w-full border-collapse text-[10px]">
          <thead>
            <tr>
              <th className={`${head} w-[22px]`}>م</th>
              <th className={head}>الاسم</th>
              <th className={head}>الموبايل</th>
              <th className={head}>العنوان</th>
              <th className={head}>آخر شراء</th>
              <th className={`${head} w-[44px]`}>باكت 3 شهور</th>
              <th className={`${head} w-[54px]`}>المديونية</th>
              <th className={`${head} w-[40px]`}>الحالة</th>
              <th className={`${head} w-[46px]`}>لسه شغال؟ ✓/✗</th>
              <th className={`${head} w-[110px]`}>ملاحظات</th>
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.label}>
              <tr className="print-avoid">
                <td colSpan={10} className="border border-gray-400 bg-gray-200 px-2 py-1 font-extrabold text-[11px]">
                  📍 {g.label} ({formatNumber(g.rows.length)})
                </td>
              </tr>
              {g.rows.map((r) => {
                index += 1;
                return (
                  <tr key={r.id} className="print-avoid">
                    <td className={`${cell} text-center font-numbers`}>{index}</td>
                    <td className={`${cell} font-bold`}>{r.name}</td>
                    <td className={`${cell} font-numbers whitespace-nowrap`} dir="ltr">{r.mobile ?? "—"}</td>
                    <td className={cell}>{r.address ?? "—"}</td>
                    <td className={`${cell} whitespace-nowrap`}>{r.lastDate ? fmtDate(r.lastDate) : "—"}</td>
                    <td className={`${cell} text-center font-numbers`}>{formatNumber(r.three.packets)}</td>
                    <td className={`${cell} text-center font-numbers`}>{r.debt > 0.5 ? formatNumber(Math.round(r.debt)) : "—"}</td>
                    <td className={`${cell} text-center`}>{statusText(r, inactiveDays)}</td>
                    <td className={cell}></td>
                    <td className={cell}></td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>

        {/* قسم لكل نوع مشكلة - a section per problem type */}
        {ISSUES.map((i) => {
          const list = issues[i.key];
          if (list.length === 0) return null;
          return (
            <div key={i.key} className="mt-4">
              <h2 className="text-[13px] font-extrabold mb-1 print-avoid">
                {i.icon} {i.label} ({formatNumber(list.length)})
              </h2>
              <table className="w-full border-collapse text-[10px]">
                <thead>
                  <tr>
                    <th className={`${head} w-[22px]`}>م</th>
                    <th className={head}>الاسم</th>
                    <th className={head}>المنطقة</th>
                    <th className={head}>الموبايل</th>
                    <th className={head}>آخر شراء</th>
                    {i.key === "conflict" && <th className={head}>اشترى كمان من</th>}
                    <th className={`${head} w-[160px]`}>ملاحظات / التصحيح</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r, n) => (
                    <tr key={r.id} className="print-avoid">
                      <td className={`${cell} text-center font-numbers`}>{n + 1}</td>
                      <td className={`${cell} font-bold`}>{r.name}</td>
                      <td className={cell}>{r.area ?? "—"}</td>
                      <td className={`${cell} font-numbers`} dir="ltr">{r.mobile ?? "—"}</td>
                      <td className={`${cell} whitespace-nowrap`}>{lastText(r)}</td>
                      {i.key === "conflict" && (
                        <td className={cell}>{r.repHistory.filter((h) => h.id !== rep.id).map((h) => `${reps.get(h.id)?.name ?? h.id} (${fmtDate(h.last)})`).join("، ")}</td>
                      )}
                      <td className={cell}></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}

        {/* التوقيعات - the signatures */}
        <div className="print-avoid grid grid-cols-3 gap-6 mt-8 text-[12px]">
          {["توقيع المندوب", "توقيع المسؤول", "التاريخ"].map((label) => (
            <div key={label} className="text-center">
              <div className="h-10 border-b border-gray-500" />
              <p className="mt-1 font-bold">{label}</p>
              {label === "توقيع المندوب" && <p className="text-gray-600">{rep.name}</p>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
  return mounted ? createPortal(sheet, document.body) : null;
}
