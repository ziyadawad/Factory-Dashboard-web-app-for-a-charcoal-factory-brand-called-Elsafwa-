"use client";

// أدوات كل خط: "🛠️ مراجعة وتصحيح"، "🗑️ سلة"، و"🖨️ تقرير الخط" للطباعة (A4 بالطول، أبيض، للقعدة مع المندوب)
// Per-route tools: the review list, the basket, and the printable route report (A4 portrait, white, to sit with the rep)

import { Fragment, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Printer, X } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import { formatNumber, formatTime12 } from "@/lib/format";
import { isMisfit } from "@/lib/customer-insights";
import type { BasketEntry, CustomerRow, CustomersRep, DraftEntry, DraftFields, ReviewEntry, SheetConflict, SheetMissing } from "@/lib/customer-types";
import { fmtDate, N, RepChip } from "./common";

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
  { key: "inactive", icon: "⏸", label: `مش نشط (مشتراش من أكتر من ${cfg.status.activeDays} يوم)` },
  { key: "conflict", icon: "🔀", label: "اشترى من أكتر من مندوب" },
];

// routeRows = عملاء الخط، all = كل العملاء (المتعارضين اللي بيلمسوا الخط ده) - the route's customers; all = for conflicts
export function routeIssues(routeRows: CustomerRow[], all: CustomerRow[], repId: string): Record<IssueKey, CustomerRow[]> {
  return {
    address: routeRows.filter((r) => !r.address && !r.gps),
    mobile: routeRows.filter((r) => !r.mobile),
    area: routeRows.filter((r) => !r.areaKey),
    inactive: routeRows.filter((r) => r.activity !== "active"),
    conflict: all.filter((r) => isMisfit(r) && r.reps.length > 1 && r.reps.includes(repId)),
  };
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const statusText = (r: CustomerRow, _inactiveDays: number) =>
  r.daysSince === null ? "مشتراش" : r.isNew ? "جديد" : r.activity === "active" ? "نشط" : r.activity === "notActive" ? "مش نشط" : "متوقف";
const lastText = (r: CustomerRow) => (r.lastDate ? `${fmtDate(r.lastDate)} (${r.daysSince} يوم)` : "—");

// ===== نافذة السبب (للسلة) - the reason dialog (to the basket) =====
export function ReasonDialog({ count, onConfirm, onClose }: { count: number; onConfirm: (reason: string, by: string) => void; onClose: () => void }) {
  const [reason, setReason] = useState(cfg.basketReasons[0] ?? "");
  const [other, setOther] = useState("");
  const [by, setBy] = useState(reviewerName);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const isOther = reason === "أخرى";
  const final = isOther ? (other.trim() ? `أخرى: ${other.trim()}` : "") : reason;
  const confirm = () => {
    if (!final) return;
    try {
      window.localStorage.setItem(REVIEWER_KEY, by.trim());
    } catch {}
    onConfirm(final, by.trim());
  };
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3" onClick={onClose} role="dialog" aria-modal="true" aria-label="نقل للسلة">
      <div className="w-[min(460px,95vw)] rounded-2xl border border-cardBorder bg-card p-5 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <h2 className="text-[20px] font-extrabold text-white">🗑️ نقل {formatNumber(count)} عميل للسلة</h2>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="ms-auto p-1.5 rounded-lg border border-cardBorder text-gray-300 hover:text-white">
            <X size={18} />
          </button>
        </div>
        <p className="text-[13px] text-gray-400">بيستخبوا من الخط والمؤشرات والتحليل بس — ERPNext مش بيتغير، وتقدر ترجّعهم من السلة.</p>
        <div className="flex flex-wrap gap-2">
          {cfg.basketReasons.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              className={`px-3 py-1 rounded-full border text-[14px] font-bold ${reason === r ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder text-gray-300 hover:bg-white/5"}`}
            >
              {r}
            </button>
          ))}
        </div>
        {isOther && (
          <input
            autoFocus
            value={other}
            onChange={(e) => setOther(e.target.value)}
            placeholder="اكتب السبب"
            className="px-3 py-1.5 rounded-xl border border-cardBorder bg-background text-white outline-none focus:border-brandOrange"
          />
        )}
        <label className="flex items-center gap-2 text-[14px] text-gray-300">
          اسمك:
          <input
            value={by}
            onChange={(e) => setBy(e.target.value)}
            placeholder="مين اللي نقل"
            className="flex-1 px-3 py-1 rounded-xl border border-cardBorder bg-background text-white outline-none focus:border-brandOrange"
          />
        </label>
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={confirm}
            disabled={!final}
            className="px-4 py-1.5 rounded-xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white font-extrabold disabled:opacity-40"
          >
            نقل للسلة
          </button>
          <button type="button" onClick={onClose} className="px-4 py-1.5 rounded-xl border border-cardBorder text-gray-300 hover:bg-white/5">
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}

// ===== التعديل جوه الجدول (مسودة عندنا لحد الرفع لـ ERPNext) - inline editing (a draft on our side until the ERPNext upload) =====
export type DraftApi = {
  map: Map<string, DraftEntry>;
  areas: string[]; // المناطق الموجودة (Territory + اللي في الداتا) - existing areas
  enabled: boolean;
  directWrite: boolean;
  save: (id: string, fields: DraftFields) => Promise<boolean>;
  undo: (id: string) => void;
};
type FieldKey = keyof DraftFields;
const NEW_AREA = "__new__";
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

// مدخل حقل واحد: موبايل / منطقة (قايمة + "منطقة جديدة") / عنوان / جملة-قطاعي - one field input
// onCommit = حفظ تلقائي: المدخل لما يسيبه أو Enter، والقايمة أول ما تتغير - auto-save: inputs on blur / Enter, selects on change
function FieldInput({ k, value, areas, onChange, onEnter, onCommit, autoFocus = false }: {
  k: FieldKey; value: string; areas: string[]; onChange: (v: string) => void; onEnter?: () => void; onCommit?: (v: string) => void; autoFocus?: boolean;
}) {
  const [newArea, setNewArea] = useState(k === "area" && !!value && !areas.includes(value));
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
  if (k === "area" && !newArea) {
    return (
      <select
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => (e.target.value === NEW_AREA ? (setNewArea(true), onChange("")) : (onChange(e.target.value), onCommit?.(e.target.value)))}
        className={`${base} border-cardBorder`}
      >
        <option value="">— اختار المنطقة —</option>
        {areas.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
        <option value={NEW_AREA}>➕ منطقة جديدة</option>
      </select>
    );
  }
  const bad = k === "mobile" && !mobileOk(value);
  return (
    <input
      autoFocus={autoFocus}
      dir={k === "mobile" ? "ltr" : undefined}
      inputMode={k === "mobile" ? "numeric" : undefined}
      value={value}
      placeholder={k === "mobile" ? "01xxxxxxxxx" : k === "area" ? "اسم المنطقة الجديدة" : k === "governorate" ? "المحافظة" : "العنوان بالتفصيل"}
      onChange={(e) => onChange(k === "mobile" ? digitsOnly(e.target.value).slice(0, 11) : e.target.value)}
      onKeyDown={key}
      onBlur={(e) => onCommit?.(e.target.value)}
      className={`${base} ${bad ? "border-statusRed" : "border-cardBorder"} ${k === "mobile" ? "font-numbers" : ""}`}
    />
  );
}

// خانة قابلة للتعديل: الضغط بيفتح المدخل، وبيتحفظ لوحده (بره / Enter / اختيار من القايمة)، Esc = إلغاء. المتعدل بيتنور كهرماني
// An editable cell: a click opens the input; it saves by itself (blur / Enter / picking from the list), Esc cancels
function EditCell({ r, k, api, className = "" }: { r: CustomerRow; k: FieldKey; api: DraftApi; className?: string }) {
  const draft = api.map.get(r.id);
  const drafted = draft?.fields[k];
  const shown = drafted ?? currentOf(r, k);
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
    if (v.trim() !== shown.trim()) {
      // الرجوع للقيمة اللي في ERPNext = شيل التعديل ده - going back to the ERPNext value = drop this edit
      const same = v.trim() === currentOf(r, k).trim();
      if (!(await api.save(r.id, { [k]: same ? "" : v.trim() } as DraftFields))) {
        done.current = false;
        return;
      }
    }
    setEditing(false);
  };
  if (editing) {
    return (
      <td
        className={`px-1 border-b border-cardBorder/60 ${className}`}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            done.current = true;
            setEditing(false);
          }
        }}
      >
        <FieldInput k={k} value={value} areas={api.areas} onChange={(v) => (setValue(v), setErr(""))} onCommit={commit} autoFocus />
        {err && <p className="text-[11px] text-statusRed">{err}</p>}
      </td>
    );
  }
  const mismatch = draft?.mismatch?.[k];
  // من شيتات المناديب: أزرق ومعاه 📄 لحد ما تأكده (✓ تمام) أو تعدّله - from the reps' sheets: blue with 📄 until confirmed or edited
  const fromSheet = drafted !== undefined && !!draft?.sheet?.includes(k);
  return (
    <td className={`px-2 border-b border-cardBorder/60 text-center ${className}`}>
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
            : drafted !== undefined
              ? `متعدل (مستني الرفع) — في ERPNext: ${currentOf(r, k) || "—"}`
              : "اضغط عشان تعدّل"
        }
        className={`max-w-[220px] truncate rounded-md px-1.5 py-0.5 border border-dashed text-[13px] ${
          fromSheet
            ? "border-sky-400 bg-sky-400/15 text-sky-200 font-bold"
            : drafted !== undefined
              ? "border-statusAmber bg-statusAmber/15 text-statusAmber font-bold"
              : shown
                ? "border-transparent text-gray-300 hover:border-gray-500"
                : "border-gray-600 text-statusRed hover:border-gray-400"
        } ${k === "mobile" ? "font-numbers" : ""}`}
        dir={k === "mobile" && shown ? "ltr" : undefined}
      >
        {fromSheet && <span className="me-1">📄</span>}
        {shown || "—"}
      </button>
      {mismatch !== undefined && <p className="text-[11px] text-statusRed leading-tight">ERPNext: {mismatch}</p>}
    </td>
  );
}

// "✏️ تعديل": فورم صغير بكل الحقول تحت الصف، وكل حقل بيتحفظ لوحده - every field under the row, each saving by itself
function EditRow({ r, api, cols, onClose }: { r: CustomerRow; api: DraftApi; cols: number; onClose: () => void }) {
  const d = api.map.get(r.id)?.fields ?? {};
  const init = (k: FieldKey) => d[k] ?? currentOf(r, k);
  const [vals, setVals] = useState<Partial<Record<FieldKey, string>>>({
    mobile: init("mobile"), area: init("area"), address: init("address"), governorate: init("governorate"), segment: init("segment"),
  });
  const [err, setErr] = useState("");
  const commit = async (k: FieldKey, v: string) => {
    if (k === "mobile" && !mobileOk(v)) return setErr("الموبايل لازم 11 رقم ويبدأ بـ 01");
    const now = (api.map.get(r.id)?.fields[k] ?? currentOf(r, k)).trim();
    if (v.trim() === now) return;
    await api.save(r.id, { [k]: v.trim() === currentOf(r, k).trim() ? "" : v.trim() } as DraftFields);
  };
  const label = (t: string, k: FieldKey) => (
    <label className="flex flex-col gap-0.5 min-w-[150px] flex-1">
      <span className="text-[12px] text-gray-400 font-bold">{t}</span>
      <FieldInput k={k} value={vals[k] ?? ""} areas={api.areas} onChange={(v) => (setVals((s) => ({ ...s, [k]: v })), setErr(""))} onCommit={(v) => commit(k, v)} />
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
          <button type="button" onClick={onClose} className="px-3 py-1 rounded-xl border border-cardBorder text-gray-300">
            تم ✓
          </button>
          {err && <span className="text-[12px] text-statusRed font-bold">{err}</span>}
        </div>
      </td>
    </tr>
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
  onMissing: (key: string, isNew: boolean) => void;
};
const SHEET_FIELD: Record<SheetConflict["field"], string> = { mobile: "☎️ الموبايل", area: "📍 المنطقة", address: "🏠 العنوان", governorate: "🗺️ المحافظة" };
const hintOf = (c: SheetConflict) => c.hint;

export function ReviewView({ issues, reviewed, reps, repId, erpBase, enabled, onOpen, onBasket, onReview, onUnreview, routeOf, drafts, header, sheet }: {
  issues: Record<IssueKey, CustomerRow[]>;
  reviewed: Map<string, ReviewEntry>;
  reps: Map<string, CustomersRep>;
  repId: string;
  erpBase: string;
  enabled: boolean; // قاعدة البيانات متظبطة - the database is configured
  onOpen: (id: string) => void;
  onBasket: (ids: string[]) => void;
  onReview: (ids: string[]) => void;
  onUnreview: (ids: string[]) => void;
  routeOf?: (r: CustomerRow) => string; // عمود "الخط" (صفحة كل الخطوط) - a "route" column (the all-routes page)
  drafts: DraftApi; // التعديل جوه الجدول - inline editing
  header?: ReactNode; // تقدم المراجعة وزرار ملف الرفع (صفحة الخط) - review progress and the download button (the route page)
  sheet?: SheetApi; // من شيتات المناديب - from the reps' sheets
}) {
  const [showReviewed, setShowReviewed] = useState(false);
  const [formFor, setFormFor] = useState<string | null>(null); // "✏️ تعديل" مفتوح لعميل - the edit form open for a customer
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // الأقسام: المشاكل + "📄 اتملا من الشيت" - the sections: the problems + "filled from the sheet"
  type Section = { key: IssueKey | "sheet"; icon: string; label: string; rows: CustomerRow[] };
  const sections: Section[] = [
    ...(sheet && sheet.filled.length ? [{ key: "sheet" as const, icon: "📄", label: "اتملا من الشيت (أكّد بـ ✓ تمام أو عدّل)", rows: sheet.filled }] : []),
    ...ISSUES.map((i) => ({ ...i, rows: issues[i.key] })),
  ];
  const visibleRows = (s: Section) => s.rows.filter((r) => showReviewed || !reviewed.has(r.id));
  const conflicts = (sheet?.conflicts ?? []).filter((c) => showReviewed || c.status === "");
  const missing = (sheet?.missing ?? []).filter((m) => showReviewed || m.status === "" || m.status === "new");
  const hinted = (sheet?.conflicts ?? []).filter((c) => c.status === "" && hintOf(c));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const toggleAll = (rows: CustomerRow[]) =>
    setSelected((s) => {
      const n = new Set(s);
      const allOn = rows.every((r) => n.has(r.id));
      for (const r of rows) {
        if (allOn) n.delete(r.id);
        else n.add(r.id);
      }
      return n;
    });
  const ids = Array.from(selected);
  const th = "px-2 py-1.5 text-center font-semibold text-gray-400 whitespace-nowrap border-b border-cardBorder";
  const td = "px-2 border-b border-cardBorder/60 text-center whitespace-nowrap";
  const act = "px-2 py-0.5 rounded-lg border text-[13px] font-bold whitespace-nowrap disabled:opacity-40";
  return (
    <div className="h-full min-h-0 flex flex-col gap-2">
      {/* العدد لكل نوع (الضغط بينزل للقسم) - the count per type (a click scrolls to the section) */}
      <div className="shrink-0 flex flex-wrap items-center gap-2">
        {sections.map((i) => (
          <a key={i.key} href={`#issue-${i.key}`} className="rounded-full border border-cardBorder bg-card px-3 py-1 text-[14px] font-bold text-gray-200 hover:bg-white/5">
            {i.icon} {i.label} <span className="font-numbers text-brandOrange">{formatNumber(visibleRows(i).length)}</span>
          </a>
        ))}
        {sheet && sheet.conflicts.length > 0 && (
          <a href="#issue-sheet-conflicts" className="rounded-full border border-statusAmber/50 bg-card px-3 py-1 text-[14px] font-bold text-gray-200 hover:bg-white/5">
            ⚠ مختلف عن الشيت <span className="font-numbers text-brandOrange">{formatNumber(sheet.conflicts.filter((c) => c.status === "").length)}</span>
          </a>
        )}
        {sheet && sheet.missing.length > 0 && (
          <a href="#issue-sheet-missing" className="rounded-full border border-sky-400/50 bg-card px-3 py-1 text-[14px] font-bold text-gray-200 hover:bg-white/5">
            🔎 مش لاقيهم في السيستم <span className="font-numbers text-brandOrange">{formatNumber(sheet.missing.length)}</span>
          </a>
        )}
        <label className="ms-auto flex items-center gap-1.5 text-[13px] text-gray-400 cursor-pointer">
          <input type="checkbox" checked={showReviewed} onChange={(e) => setShowReviewed(e.target.checked)} /> اظهر اللي اتراجعوا (✓ تمام)
        </label>
        {!enabled && <span className="text-[13px] text-statusRed font-bold">⚠ DATABASE_URL مش متظبط — السلة و«تمام» والتعديلات مش هيتحفظوا</span>}
      </div>
      {header}
      <div className="flex-1 min-h-0 overflow-y-auto rounded-2xl border border-cardBorder bg-card/90 p-3 flex flex-col gap-4">
        {sections.map((i) => {
          const rows = visibleRows(i);
          const isSheet = i.key === "sheet";
          return (
            <section key={i.key} id={`issue-${i.key}`} className="scroll-mt-2">
              <h3 className="sticky top-0 z-[1] bg-card/95 backdrop-blur text-[17px] font-extrabold text-white py-1">
                {i.icon} {i.label} <span className="text-gray-400 font-numbers">({formatNumber(rows.length)})</span>
              </h3>
              {rows.length === 0 ? (
                <p className="text-statusGreen text-[14px] px-2">كله تمام ✅</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-separate border-spacing-0 text-[14px] leading-[2.1]">
                    <thead>
                      <tr>
                        <th className={th}>
                          <input type="checkbox" aria-label="تحديد الكل" checked={rows.every((r) => selected.has(r.id))} onChange={() => toggleAll(rows)} />
                        </th>
                        <th className={`${th} text-start`}>الاسم</th>
                        {routeOf && <th className={th}>الخط</th>}
                        <th className={th}>المنطقة ✎</th>
                        <th className={th}>الموبايل ✎</th>
                        <th className={th}>العنوان ✎</th>
                        <th className={th}>النوع ✎</th>
                        {isSheet && <th className={th}>المحافظة ✎</th>}
                        {isSheet && <th className={th}>المندوب</th>}
                        <th className={th}>آخر شراء</th>
                        <th className={th}>باكت 3 شهور</th>
                        <th className={th}>المديونية</th>
                        {i.key === "conflict" && <th className={th}>المناديب التانيين</th>}
                        <th className={th}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => {
                        const done = reviewed.has(r.id);
                        const drafted = drafts.map.has(r.id);
                        const cols = 11 + (routeOf ? 1 : 0) + (i.key === "conflict" ? 1 : 0) + (isSheet ? 2 : 0);
                        const sheetRep = isSheet ? drafts.map.get(r.id)?.fields.rep : undefined;
                        return (
                          <Fragment key={r.id}>
                          <tr className={`${done ? "opacity-55" : "hover:bg-white/5"} ${drafted ? "bg-statusAmber/[0.06]" : ""}`}>
                            <td className={td}>
                              <input type="checkbox" aria-label={`تحديد ${r.name}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                            </td>
                            <td className="px-2 border-b border-cardBorder/60">
                              <button type="button" onClick={() => onOpen(r.id)} className="text-white font-semibold hover:underline text-start">
                                {r.name}
                              </button>
                              {done && <span className="ms-2 text-[12px] text-statusGreen">✓ اتراجع</span>}
                            </td>
                            {routeOf && <td className={`${td} text-gray-200 font-bold`}>{routeOf(r) || "—"}</td>}
                            <EditCell r={r} k="area" api={drafts} />
                            <EditCell r={r} k="mobile" api={drafts} />
                            <EditCell r={r} k="address" api={drafts} />
                            <EditCell r={r} k="segment" api={drafts} />
                            {isSheet && <EditCell r={r} k="governorate" api={drafts} />}
                            {isSheet && (
                              <td className={td}>
                                {sheetRep ? (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-dashed border-sky-400 bg-sky-400/15 px-1.5" title="من الشيت: العميل ملوش مندوب في ERPNext — بيتثبت في الداشبورد بعد الرفع">
                                    📄 <RepChip rep={reps.get(sheetRep)} small />
                                  </span>
                                ) : (
                                  <RepChip rep={r.repId ? reps.get(r.repId) : undefined} small />
                                )}
                              </td>
                            )}
                            <td className={`${td} text-gray-300`}>{lastText(r)}</td>
                            <td className={td}><N value={r.three.packets} className={r.three.packets ? "text-brandYellow font-bold" : "text-gray-600"} /></td>
                            <td className={td}><N value={r.debt} className={r.debt > 0.5 ? "text-brandOrange font-bold" : "text-gray-600"} /></td>
                            {i.key === "conflict" && (
                              <td className="px-2 border-b border-cardBorder/60">
                                <div className="flex flex-wrap gap-1.5">
                                  {r.repHistory.filter((h) => h.id !== repId).map((h) => (
                                    <span key={h.id} className="inline-flex items-center gap-1 whitespace-nowrap">
                                      <RepChip rep={reps.get(h.id)} small />
                                      <span className="text-[12px] text-gray-400">{fmtDate(h.last)}</span>
                                    </span>
                                  ))}
                                </div>
                              </td>
                            )}
                            <td className={td}>
                              <div className="flex items-center gap-1 justify-end">
                                <button type="button" disabled={!enabled} onClick={() => onBasket([r.id])} className={`${act} border-cardBorder text-gray-200 hover:bg-white/5`}>
                                  📦 للسلة
                                </button>
                                <button
                                  type="button"
                                  disabled={!drafts.enabled}
                                  onClick={() => setFormFor(formFor === r.id ? null : r.id)}
                                  className={`${act} border-sky-400/50 text-sky-200 hover:bg-sky-400/10`}
                                  title="عدّل الموبايل / المنطقة / العنوان / النوع هنا (بيتحفظ مسودة لحد الرفع)"
                                >
                                  ✏️ تعديل
                                </button>
                                {drafted && (
                                  <button type="button" onClick={() => drafts.undo(r.id)} className={`${act} border-statusAmber/60 text-statusAmber hover:bg-statusAmber/10`} title="شيل تعديلات العميل ده">
                                    ↶ تراجع
                                  </button>
                                )}
                                <a href={`${erpBase}${encodeURIComponent(r.id)}`} target="_blank" rel="noreferrer" className={`${act} border-cardBorder text-gray-400 hover:bg-white/5`} title="افتح في ERPNext">
                                  ↗
                                </a>
                                {done ? (
                                  <button type="button" disabled={!enabled} onClick={() => onUnreview([r.id])} className={`${act} border-cardBorder text-gray-400 hover:bg-white/5`} title="رجّعها للمراجعة">
                                    ↺
                                  </button>
                                ) : (
                                  <button type="button" disabled={!enabled} onClick={() => onReview([r.id])} className={`${act} border-statusGreen/50 text-statusGreen hover:bg-statusGreen/10`}>
                                    ✓ تمام
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {formFor === r.id && <EditRow r={r} api={drafts} cols={cols} onClose={() => setFormFor(null)} />}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}
        {sheet && sheet.conflicts.length > 0 && (
          <section id="issue-sheet-conflicts" className="scroll-mt-2">
            <h3 className="sticky top-0 z-[1] bg-card/95 backdrop-blur text-[17px] font-extrabold text-white py-1 flex flex-wrap items-center gap-2">
              ⚠ مختلف عن الشيت <span className="text-gray-400 font-numbers">({formatNumber(conflicts.length)})</span>
              <span className="text-[12px] text-gray-400 font-bold">ERPNext مش بيتغير غير لو دوست «خد الشيت» (بيبقى تعديل في ملف الرفع)</span>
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
            </h3>
            {conflicts.length === 0 ? (
              <p className="text-statusGreen text-[14px] px-2">كله اتحسم ✅</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-separate border-spacing-0 text-[14px] leading-[2.1]">
                  <thead>
                    <tr>
                      <th className={`${th} text-start`}>الاسم</th>
                      {routeOf && <th className={th}>الخط</th>}
                      <th className={th}>الخانة</th>
                      <th className={th}>📄 في الشيت</th>
                      <th className={th}>🖥️ في السيستم</th>
                      <th className={th}>ملحوظة</th>
                      <th className={th}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {conflicts.map((c) => {
                      const r = sheet.byId.get(c.customerId);
                      const mono = c.field === "mobile" ? "font-numbers" : "";
                      return (
                        <tr key={c.key} className={c.status ? "opacity-60" : "hover:bg-white/5"}>
                          <td className="px-2 border-b border-cardBorder/60">
                            {r ? (
                              <button type="button" onClick={() => onOpen(r.id)} className="text-white font-semibold hover:underline text-start">{r.name}</button>
                            ) : (
                              <span className="text-gray-400">{c.customerId}</span>
                            )}
                          </td>
                          {routeOf && <td className={`${td} text-gray-200 font-bold`}>{r ? routeOf(r) || "—" : "—"}</td>}
                          <td className={`${td} text-gray-300`}>{SHEET_FIELD[c.field]}</td>
                          <td className={`${td} text-sky-200 font-bold ${mono}`} dir={c.field === "mobile" ? "ltr" : undefined}>{c.sheetValue}</td>
                          <td className={`${td} text-gray-300 ${mono}`} dir={c.field === "mobile" ? "ltr" : undefined}>{c.erpValue || "—"}</td>
                          <td className={`${td} text-[12px] text-statusAmber`}>{hintOf(c) || ""}</td>
                          <td className={td}>
                            <div className="flex items-center gap-1 justify-end">
                              {c.status === "" ? (
                                <>
                                  <button type="button" disabled={!enabled} onClick={() => sheet.onConflict([c.key], "sheet")} className={`${act} border-sky-400/60 text-sky-200 hover:bg-sky-400/10`}>
                                    📄 خد الشيت
                                  </button>
                                  <button type="button" disabled={!enabled} onClick={() => sheet.onConflict([c.key], "erp")} className={`${act} border-cardBorder text-gray-200 hover:bg-white/5`}>
                                    🖥️ سيب السيستم
                                  </button>
                                </>
                              ) : (
                                <>
                                  <span className={`text-[12px] font-bold ${c.status === "taken" ? "text-sky-200" : "text-gray-400"}`}>
                                    {c.status === "taken" ? "✓ اتاخد من الشيت (في ملف الرفع)" : "✓ فضل زي السيستم"}
                                  </span>
                                  <button type="button" disabled={!enabled} onClick={() => sheet.onConflict([c.key], "")} className={`${act} border-cardBorder text-gray-400 hover:bg-white/5`} title="رجّعها">
                                    ↺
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
              </div>
            )}
          </section>
        )}
        {sheet && sheet.missing.length > 0 && (
          <section id="issue-sheet-missing" className="scroll-mt-2">
            <h3 className="sticky top-0 z-[1] bg-card/95 backdrop-blur text-[17px] font-extrabold text-white py-1">
              🔎 مش لاقيهم في السيستم <span className="text-gray-400 font-numbers">({formatNumber(missing.length)})</span>
              <span className="ms-2 text-[12px] text-gray-400 font-bold">دوّر عليهم في ERPNext — أو «➕ عميل جديد» يتضاف في ملف الرفع</span>
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-0 text-[14px] leading-[2.1]">
                <thead>
                  <tr>
                    <th className={`${th} text-start`}>الاسم (في الشيت)</th>
                    <th className={th}>الموبايل</th>
                    <th className={th}>المنطقة</th>
                    <th className={th}>المندوب</th>
                    <th className={th}>آخر بيع</th>
                    <th className={th}>في السيستم</th>
                    <th className={th}></th>
                  </tr>
                </thead>
                <tbody>
                  {missing.map((m) => (
                    <tr key={m.key} className={m.status === "new" ? "bg-statusGreen/[0.06]" : "hover:bg-white/5"}>
                      <td className="px-2 border-b border-cardBorder/60 text-white font-semibold">{m.name}</td>
                      <td className={`${td} font-numbers text-gray-200`} dir="ltr">{m.mobiles.slice(0, 2).join(" / ") || "—"}</td>
                      <td className={`${td} text-gray-300`}>{[m.area, m.governorate].filter(Boolean).join(" — ") || "—"}</td>
                      <td className={`${td} text-gray-300`}>{m.rep || "—"}</td>
                      <td className={`${td} text-gray-300`}>{m.last ? fmtDate(m.last) : "—"}</td>
                      <td className="px-2 border-b border-cardBorder/60 text-[13px]">
                        {m.reason === "ambiguous" && m.candidates.length > 0 ? (
                          <span className="flex flex-wrap items-center gap-1">
                            <span className="text-statusAmber font-bold">أكتر من احتمال:</span>
                            {m.candidates.map((c) => (
                              <button key={c.id} type="button" onClick={() => sheet.byId.has(c.id) && onOpen(c.id)} className="rounded-md border border-cardBorder px-1.5 text-gray-200 hover:bg-white/5">
                                {c.name}
                              </button>
                            ))}
                          </span>
                        ) : (
                          <span className="text-gray-500">مش موجود</span>
                        )}
                      </td>
                      <td className={td}>
                        {m.status === "new" ? (
                          <span className="inline-flex items-center gap-1">
                            <span className="text-[12px] font-bold text-statusGreen">✓ عميل جديد (في ملف الرفع)</span>
                            <button type="button" disabled={!enabled} onClick={() => sheet.onMissing(m.key, false)} className={`${act} border-cardBorder text-gray-400 hover:bg-white/5`} title="شيله من ملف الرفع">
                              ↶
                            </button>
                          </span>
                        ) : (
                          <button type="button" disabled={!enabled} onClick={() => sheet.onMissing(m.key, true)} className={`${act} border-statusGreen/50 text-statusGreen hover:bg-statusGreen/10`}>
                            ➕ عميل جديد
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
      {/* شريط التحديد الجماعي - the bulk selection bar */}
      {ids.length > 0 && (
        <div className="shrink-0 flex items-center gap-2 rounded-2xl border border-brandOrange/50 bg-brandOrange/10 px-3 py-2">
          <span className="font-bold text-white">تم تحديد {formatNumber(ids.length)} عميل</span>
          <button type="button" disabled={!enabled} onClick={() => { onBasket(ids); setSelected(new Set()); }} className="px-3 py-1 rounded-xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white font-extrabold disabled:opacity-40">
            📦 نقل للسلة
          </button>
          <button type="button" disabled={!enabled} onClick={() => { onReview(ids); setSelected(new Set()); }} className="px-3 py-1 rounded-xl border border-statusGreen/50 text-statusGreen font-bold disabled:opacity-40">
            ✓ تمام
          </button>
          <button type="button" onClick={() => setSelected(new Set())} className="ms-auto px-3 py-1 rounded-xl border border-cardBorder text-gray-300">
            إلغاء التحديد
          </button>
        </div>
      )}
    </div>
  );
}

// ===== 🗑️ السلة - the basket =====
export function BasketView({ entries, byId, enabled, onOpen, onRestore, onDisable, routeName }: {
  entries: BasketEntry[];
  byId: Map<string, CustomerRow>;
  enabled: boolean;
  onOpen: (id: string) => void;
  onRestore: (ids: string[]) => void;
  onDisable: (id: string, name: string) => void;
  routeName?: (repId: string) => string; // عمود "الخط" (صفحة كل الخطوط) - a "route" column (the all-routes page)
}) {
  const th = "px-2 py-1.5 text-center font-semibold text-gray-400 whitespace-nowrap border-b border-cardBorder";
  const td = "px-2 border-b border-cardBorder/60 text-center whitespace-nowrap";
  return (
    <div className="h-full min-h-0 flex flex-col gap-2">
      <p className="shrink-0 text-[13px] text-gray-400">
        العملاء دول مستخبيين من الخط والمؤشرات والتحليل في الداشبورد بس — ERPNext زي ما هو. «🔒 اقفله في ERPNext» بيقفل العميل هناك فعلًا (بعد تأكيد).
        {!enabled && <span className="text-statusRed font-bold"> ⚠ DATABASE_URL مش متظبط</span>}
      </p>
      <div className="flex-1 min-h-0 overflow-auto rounded-2xl border border-cardBorder bg-card/90">
        {entries.length === 0 ? (
          <p className="text-center text-gray-500 py-12">السلة فاضية</p>
        ) : (
          <table className="w-full border-separate border-spacing-0 text-[14px] leading-[2.3]">
            <thead className="sticky top-0 bg-card z-[1]">
              <tr>
                <th className={`${th} text-start ps-4`}>الاسم</th>
                {routeName && <th className={th}>الخط</th>}
                <th className={th}>المنطقة</th>
                <th className={th}>السبب</th>
                <th className={th}>مين نقله</th>
                <th className={th}>إمتى</th>
                <th className={th}></th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => {
                const r = byId.get(e.id);
                const name = r?.name ?? e.id;
                return (
                  <tr key={e.id} className="hover:bg-white/5">
                    <td className="ps-4 pe-2 border-b border-cardBorder/60">
                      {r ? (
                        <button type="button" onClick={() => onOpen(e.id)} className="text-white font-semibold hover:underline text-start">{name}</button>
                      ) : (
                        <span className="text-gray-400">{name} <span className="text-[12px]">(مقفول أو اتمسح في ERPNext)</span></span>
                      )}
                    </td>
                    {routeName && <td className={`${td} text-gray-200 font-bold`}>{routeName(e.route) || "—"}</td>}
                    <td className={`${td} text-gray-300`}>{r?.area ?? "—"}</td>
                    <td className={`${td} text-gray-200`}>{e.reason}</td>
                    <td className={`${td} text-gray-300`}>{e.by || "—"}</td>
                    <td className={`${td} text-gray-300`}>
                      {e.at ? <>{fmtDate(new Date(e.at).toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }))} {formatTime12(e.at)}</> : "—"}
                    </td>
                    <td className={td}>
                      <div className="flex items-center gap-1 justify-end">
                        <button type="button" disabled={!enabled} onClick={() => onRestore([e.id])} className="px-2 py-0.5 rounded-lg border border-statusGreen/50 text-statusGreen text-[13px] font-bold hover:bg-statusGreen/10 disabled:opacity-40">
                          ↩ رجّع
                        </button>
                        {r && (
                          <button type="button" onClick={() => onDisable(e.id, name)} className="px-2 py-0.5 rounded-lg border border-statusRed/50 text-statusRed text-[13px] font-bold hover:bg-statusRed/10">
                            🔒 اقفله في ERPNext
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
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
