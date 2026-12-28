"use client";

// ✏️ تعديل عميل / ➕ عميل جديد: الاسم، الموبايل، المنطقة، المحافظة، العنوان، النوع (جملة / قطاعي)، الخط.
// مفيش حاجة بتتحفظ لوحدها: «💾 حفظ» بس هو اللي بيكتب في ERPNext (Customer + Contact + Address؛ الاسم = customer_name، والكود مش بيتغير)
// Edit a customer / ➕ a new one: name, mobile, area, governorate, address, type (wholesale / retail), route. Nothing saves by
// itself: only «💾 حفظ» writes to ERPNext (Customer + Contact + Address; the name = customer_name; the ID never changes)
import { useMemo, useState } from "react";
import { X } from "lucide-react";
import type { CustomerRow, DraftFields } from "@/lib/customer-types";
import AreaCombobox from "./AreaCombobox";
import GovernorateSelect from "./GovernorateSelect";
import type { MoveApi } from "./RouteTools";
import { RouteSelect } from "./RoutePicker";

export type EditValues = { name: string; mobile: string; area: string; governorate: string; address: string; segment: "" | "جملة" | "قطاعي"; route: string };
const digits = (v: string) => v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "");

export function valuesOf(r: CustomerRow, routeKey: string): EditValues {
  return {
    name: r.name,
    mobile: r.mobile ?? "",
    area: r.area ?? "",
    governorate: r.addr?.state ?? "",
    address: r.addr?.line1 || r.address || "",
    segment: r.segment ?? "",
    route: routeKey,
  };
}

// الفرق بين القيم الجديدة والقديمة (اللي اتغير بس بيتبعت) - only the changed values are sent
export function changedFields(was: EditValues, now: EditValues): { fields: DraftFields; route: string | null } {
  const fields: DraftFields = {};
  if (now.name.trim() !== was.name.trim()) fields.name = now.name.trim();
  if (digits(now.mobile) !== digits(was.mobile)) fields.mobile = digits(now.mobile);
  if (now.area.trim() !== was.area.trim()) fields.area = now.area.trim();
  if (now.governorate.trim() !== was.governorate.trim()) fields.governorate = now.governorate.trim();
  if (now.address.trim() !== was.address.trim()) fields.address = now.address.trim();
  if (now.segment && now.segment !== was.segment) fields.segment = now.segment;
  return { fields, route: now.route !== was.route ? now.route : null };
}

export default function CustomerEditForm({ initial, areas, routeAreas, moves, mode, busy, error, onSave, onCancel }: {
  initial: EditValues;
  areas: string[];
  routeAreas?: (route: string) => string[]; // مناطق الخط (بتظهر الأول) - the route's areas (shown first)
  moves?: MoveApi;
  mode: "edit" | "create";
  busy: boolean;
  error?: string | null;
  onSave: (values: EditValues) => void;
  onCancel: () => void;
}) {
  const [v, setV] = useState<EditValues>(initial);
  const set = <K extends keyof EditValues>(k: K, val: EditValues[K]) => setV((was) => ({ ...was, [k]: val }));
  const mobile = digits(v.mobile);
  const mobileBad = mobile !== "" && !/^01\d{9}$/.test(mobile);
  const nameBad = !v.name.trim();
  const dirty = useMemo(() => JSON.stringify(v) !== JSON.stringify(initial), [v, initial]);
  const canSave = !busy && !nameBad && !mobileBad && (mode === "create" || dirty);
  const label = "block text-[13px] font-bold text-gray-400 mb-1";
  const input = "w-full rounded-xl border border-cardBorder bg-background px-3 py-2 text-[15px] text-white placeholder:text-gray-600 outline-none focus:border-brandOrange";

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) onSave({ ...v, mobile });
      }}
    >
      <div className="grid grid-cols-2 max-[900px]:grid-cols-1 gap-3">
        <div>
          <label className={label}>الاسم *</label>
          <input className={`${input} ${nameBad ? "border-statusRed" : ""}`} value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="اسم المحل / العميل" autoFocus={mode === "create"} />
        </div>
        <div>
          <label className={label}>الموبايل</label>
          <input
            className={`${input} font-numbers ${mobileBad ? "border-statusRed" : ""}`}
            dir="ltr"
            inputMode="numeric"
            value={v.mobile}
            onChange={(e) => set("mobile", e.target.value)}
            placeholder="01xxxxxxxxx"
          />
          {mobileBad && <p className="mt-1 text-[12px] text-statusRed">لازم 11 رقم ويبدأ بـ 01</p>}
        </div>
        <div>
          <label className={label}>المنطقة (الحي / القرية — مش المحافظة)</label>
          <AreaCombobox
            value={v.area}
            areas={areas}
            routeAreas={routeAreas?.(v.route)}
            onChange={(a) => set("area", a)}
            inputClassName={input}
            freeText
          />
        </div>
        <div>
          <label className={label}>المحافظة</label>
          <GovernorateSelect value={v.governorate} onChange={(g) => set("governorate", g)} />
        </div>
        <div className="col-span-2 max-[900px]:col-span-1">
          <label className={label}>العنوان</label>
          <input className={input} value={v.address} onChange={(e) => set("address", e.target.value)} placeholder="الشارع / علامة مميزة" />
        </div>
        <div>
          <label className={label}>النوع</label>
          <div className="flex gap-2">
            {(["قطاعي", "جملة"] as const).map((seg) => (
              <button
                key={seg}
                type="button"
                onClick={() => set("segment", seg)}
                aria-pressed={v.segment === seg}
                className={`flex-1 rounded-xl border px-3 py-2 text-[15px] font-bold ${v.segment === seg ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder bg-background text-gray-300 hover:bg-white/5"}`}
              >
                {seg === "جملة" ? "🏪 جملة" : "🛒 قطاعي"}
              </button>
            ))}
          </div>
        </div>
        {moves && (
          <div>
            <span className={label}>الخط</span>
            <RouteSelect
              className={input}
              value={v.route}
              onChange={(k) => set("route", k)}
              options={
                mode === "edit" && !moves.options.some((o) => o.key === v.route)
                  ? [{ key: v.route, label: moves.label(v.route) || "—", color: "#9CA3AF" }, ...moves.options]
                  : moves.options
              }
            />
          </div>
        )}
      </div>
      {error && <p className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[14px] font-bold text-statusRed">⚠ {error}</p>}
      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={!canSave}
          className="px-5 py-2 rounded-xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white text-[15px] font-extrabold disabled:opacity-40"
        >
          {busy ? "جاري الحفظ في ERPNext..." : mode === "create" ? "💾 حفظ العميل الجديد" : "💾 حفظ"}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className="flex items-center gap-1 px-4 py-2 rounded-xl border border-cardBorder text-gray-300 text-[15px] font-bold hover:bg-white/5">
          <X size={15} /> إلغاء
        </button>
        <span className="text-[12px] text-gray-500">
          {mode === "create" ? "بيتعمل في ERPNext على طول (Customer + الموبايل + العنوان)" : dirty ? "متحفظش لسه — اضغط «💾 حفظ»" : "غيّر أي خانة واضغط «💾 حفظ»"}
        </span>
      </div>
    </form>
  );
}
