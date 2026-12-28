"use client";

// 📍 المنطقة: خانة واحدة بتدوّر (من غير أزرار). وانت بتكتب بتطلع المناطق اللي شبهها (من غير فرق أ/ا، ة/ه، ى/ي والتشكيل):
// مناطق الخط الأول وبعدين كل المناطق. لو مفيش منطقة بنفس الاسم، آخر اختيار «➕ أضف منطقة جديدة: …» (الـ Territory بتتعمل في
// ERPNext لما العميل يتحفظ). كيبورد: ↑ ↓ Enter Esc، و RTL
// The area: ONE searchable input (no chips). Typing shows matching areas (Arabic-normalized): this route's areas first,
// then all areas. With no exact match the last option is «➕ أضف منطقة جديدة: …» (the Territory is created in ERPNext
// when the customer is saved). Keyboard ↑ ↓ Enter Esc, RTL
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, MapPin, Plus, X } from "lucide-react";
import { normalizeArabicForMatch } from "@/lib/governorates";

const norm = (t: string) => normalizeArabicForMatch(t).replace(/\s+/g, " ");
const MAX = 60;

type Opt = { kind: "route" | "all" | "new"; value: string };

interface AreaComboboxProps {
  value: string;
  areas: string[]; // كل المناطق - all areas
  routeAreas?: string[]; // مناطق الخط (بتظهر الأول) - this route's areas (shown first)
  onChange: (value: string) => void;
  onCreate?: (newArea: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string; // الغلاف - the wrapper
  inputClassName?: string; // الخانة نفسها - the input itself
  autoFocus?: boolean;
  // الكلام المكتوب بيتحفظ لما تسيب الخانة من غير اختيار (للفورم؛ مش للحفظ التلقائي) - typed text is kept on blur (forms)
  freeText?: boolean;
  big?: boolean; // تطبيق المناديب: أكبر للصباع - the rep app: bigger for fingers
}

export default function AreaCombobox({
  value,
  areas,
  routeAreas = [],
  onChange,
  onCreate,
  placeholder = "اكتب أو اختار المنطقة",
  disabled = false,
  className = "",
  inputClassName,
  autoFocus = false,
  freeText = false,
  big = false,
}: AreaComboboxProps) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null); // null = مش بيكتب (بيعرض القيمة) - not typing (shows the value)
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const typed = text !== null && text.trim() !== value.trim() ? text.trim() : "";
  const options = useMemo<Opt[]>(() => {
    const q = norm(typed);
    const seen = new Set<string>();
    const pick = (list: string[]) => {
      const hits: { v: string; rank: number }[] = [];
      for (const a of list) {
        const k = norm(a);
        if (!a.trim() || seen.has(k)) continue;
        const i = q ? k.indexOf(q) : 0;
        if (i < 0) continue;
        seen.add(k);
        hits.push({ v: a, rank: i === 0 ? 0 : 1 });
      }
      return q ? hits.sort((x, y) => x.rank - y.rank).map((h) => h.v) : hits.map((h) => h.v);
    };
    const mine = pick(routeAreas);
    const rest = pick(areas);
    const out: Opt[] = [...mine.map((v) => ({ kind: "route" as const, value: v })), ...rest.map((v) => ({ kind: "all" as const, value: v }))].slice(0, MAX);
    if (typed && !seen.has(norm(typed)) && ![...routeAreas, ...areas].some((a) => norm(a) === norm(typed))) out.push({ kind: "new", value: typed });
    return out;
  }, [typed, areas, routeAreas]);

  useEffect(() => setActive(0), [typed]);
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, open, listId]);

  const choose = (o: Opt) => {
    if (o.kind === "new") onCreate?.(o.value);
    onChange(o.value);
    setText(null);
    setOpen(false);
  };
  // سيب الخانة: نفس الاسم بالظبط (بعد التوحيد) = المنطقة الموجودة، وإلا الكلام زي ما هو (freeText) - on blur
  const settle = () => {
    if (typed && freeText) {
      const same = [...routeAreas, ...areas].find((a) => norm(a) === norm(typed));
      if (same) onChange(same);
      else {
        onCreate?.(typed);
        onChange(typed);
      }
    }
    setText(null);
    setOpen(false);
  };

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) settleRef.current();
    };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, []);
  const settleRef = useRef(settle);
  settleRef.current = settle;

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === "Enter" && typed) {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === "ArrowDown") setActive((a) => (options.length ? (a + 1) % options.length : 0));
    else if (e.key === "ArrowUp") setActive((a) => (options.length ? (a - 1 + options.length) % options.length : 0));
    else if (e.key === "Enter") {
      if (options[active]) choose(options[active]);
      else setOpen(false);
    } else if (e.key === "Escape") {
      setText(null);
      setOpen(false);
    } else if (e.key === "Tab") {
      settle();
      return;
    } else return;
    e.preventDefault();
  };

  const firstAll = options.findIndex((o) => o.kind === "all");
  const hasRoute = options.some((o) => o.kind === "route");
  const inputCls =
    inputClassName ??
    `w-full rounded-lg border border-cardBorder bg-background text-white outline-none focus:border-brandOrange disabled:opacity-50 ${big ? "h-14 rounded-2xl px-4 text-[18px]" : "px-3 py-2 text-[14px]"}`;
  const row = big ? "px-4 py-3 text-[17px]" : "px-3 py-2 text-[14px]";

  return (
    <div ref={wrap} className={`relative ${className}`}>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
        value={text ?? value}
        placeholder={placeholder}
        disabled={disabled}
        autoFocus={autoFocus}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
        className={`${inputCls} !pe-10`}
      />
      <button
        type="button"
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (value || text) {
            onChange("");
            setText("");
            setOpen(true);
          } else setOpen(!open);
          inputRef.current?.focus();
        }}
        disabled={disabled}
        aria-label={value || text ? "امسح" : "افتح القايمة"}
        className={`absolute top-1/2 -translate-y-1/2 text-gray-400 hover:text-white disabled:opacity-50 ${big ? "end-0 flex h-11 w-11 items-center justify-center" : "end-3"}`}
      >
        {value || text ? <X size={big ? 20 : 16} /> : <ChevronDown size={big ? 20 : 16} />}
      </button>

      {open && !disabled && (
        <div
          id={listId}
          role="listbox"
          dir="rtl"
          className={`absolute z-[70] start-0 end-0 mt-1 overflow-y-auto overscroll-contain rounded-xl border border-cardBorder bg-card shadow-2xl ${big ? "max-h-[calc(45*var(--vh,1vh))]" : "max-h-64"}`}
        >
          {options.length === 0 ? (
            <div className={`${row} text-gray-400`}>{typed ? "مفيش نتايج" : "اكتب اسم المنطقة"}</div>
          ) : (
            options.map((o, i) => (
              <div key={`${o.kind}:${o.value}`}>
                {i === 0 && hasRoute && <div className={`px-3 pt-2 pb-1 text-[12px] font-bold ${big ? "text-gray-400" : "text-gray-500"}`}>📍 مناطق الخط</div>}
                {i === firstAll && <div className={`px-3 pt-2 pb-1 text-[12px] font-bold ${big ? "text-gray-400" : "text-gray-500"} ${hasRoute ? "border-t border-cardBorder" : ""}`}>كل المناطق</div>}
                <div
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseMove={() => active !== i && setActive(i)}
                  onClick={() => choose(o)}
                  className={`${row} flex cursor-pointer items-center gap-2 text-start ${o.kind === "new" ? "border-t border-cardBorder font-bold text-statusGreen" : "text-gray-100"} ${
                    i === active ? "bg-brandOrange/20" : ""
                  }`}
                >
                  {o.kind === "new" ? (
                    <>
                      <Plus size={big ? 20 : 15} className="shrink-0" />
                      <span className="truncate">أضف منطقة جديدة: «{o.value}»</span>
                    </>
                  ) : (
                    <>
                      <MapPin size={big ? 17 : 13} className={`shrink-0 ${o.kind === "route" ? "text-brandOrange" : "text-gray-500"}`} />
                      <span className="truncate">{o.value}</span>
                      {norm(o.value) === norm(value) && <span className="ms-auto text-brandOrange">✓</span>}
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
