"use client";

// 🚚 اختيار الخط: كل اختيار = علامة «خط X» بلون الخط + صورة المندوب الدايرية (حلقة بلونه) + اسمه.
// «🏭 عملاء المصنع» و«🚛 موزع» بأيقوناتهم. نفس الشكل في القايمة وفي الخانة المقفولة. كيبورد (↑ ↓ Home End Enter Esc
// وأول حرف / رقم الخط) و RTL. Route picking: every option = the «خط X» sign in the route color + the rep's round photo
// (a ring in his color) + his name; factory / distributor keep their icons. Keyboard and RTL friendly.
import { KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import type { CustomersRep } from "@/lib/customer-types";
import RepAvatar from "../RepAvatar";

export type MoveOption = { key: string; label: string; color: string; rep?: CustomersRep };

// اختيار واحد: [خط 2] (صورة) كريم عوض - one option
export function RouteOptionView({ o }: { o: MoveOption }) {
  if (!o.rep) return <span className="min-w-0 flex-1 truncate text-[14px] font-bold text-gray-200 leading-[28px]">{o.label}</span>;
  return (
    <>
      <span
        className="shrink-0 rounded-lg border px-1.5 text-[13px] font-black leading-[22px] whitespace-nowrap"
        style={{ color: o.color, borderColor: `${o.color}AA`, background: `${o.color}22` }}
      >
        {o.label}
      </span>
      <span className="shrink-0 px-0.5">
        <RepAvatar id={o.rep.id} name={o.rep.name} color={o.color} size={28} />
      </span>
      <span className="min-w-0 flex-1 truncate text-[14px] font-bold text-white">{o.rep.name}</span>
    </>
  );
}

// أول حرف من اسم المندوب / الاختيار، أو رقم الخط - the first letter of the rep / option, or the route number
const matches = (o: MoveOption, ch: string) => {
  if (/\d/.test(ch)) return (/\d+/.exec(o.label)?.[0] ?? "") === ch;
  const text = (o.rep?.name ?? o.label.replace(/^[^A-Za-z؀-ۿ]+/, "")).trim();
  return text.toLowerCase().startsWith(ch.toLowerCase());
};

// القايمة (فوق كل حاجة جنب الزرار): selected = علامة ✓، disabled = «هنا» - the list (above everything, next to its anchor)
export function RouteListbox({ id, anchor, options, selected, disabledKey, title, matchWidth = false, onPick, onClose }: {
  id?: string;
  anchor: DOMRect;
  options: MoveOption[];
  selected?: string;
  disabledKey?: string;
  title?: string;
  matchWidth?: boolean;
  onPick: (key: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const enabled = (i: number) => options[i] && options[i].key !== disabledKey;
  const first = () => options.findIndex((_, i) => enabled(i));
  const [active, setActive] = useState(() => {
    const i = options.findIndex((o) => o.key === (selected ?? disabledKey));
    return i >= 0 && enabled(i) ? i : first();
  });
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close.current();
    };
    const onResize = () => close.current();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", onResize);
    };
  }, []);
  useEffect(() => {
    document.getElementById(`${baseId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, baseId]);

  const step = (from: number, dir: 1 | -1) => {
    for (let k = 1; k <= options.length; k++) {
      const i = (from + dir * k + options.length * 2) % options.length;
      if (enabled(i)) return i;
    }
    return from;
  };
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === "ArrowDown") setActive((a) => step(a, 1));
    else if (e.key === "ArrowUp") setActive((a) => step(a, -1));
    else if (e.key === "Home") setActive(step(-1, 1));
    else if (e.key === "End") setActive(step(options.length, -1));
    else if (e.key === "Enter" || e.key === " ") {
      if (enabled(active)) onPick(options[active].key);
    } else if (e.key === "Tab") {
      onClose();
      return; // سيب التاب يكمل - let Tab move on
    } else if (e.key === "Escape") onClose();
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const n = options.length;
      for (let k = 1; k <= n; k++) {
        const i = (active + k) % n;
        if (enabled(i) && matches(options[i], e.key)) {
          setActive(i);
          break;
        }
      }
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const width = matchWidth ? Math.max(250, anchor.width) : 260;
  const height = (title ? 32 : 8) + options.length * 42;
  // RTL: يمين القايمة على يمين الخانة - the list's right edge on the field's right edge
  const left = matchWidth
    ? Math.min(Math.max(8, anchor.right - width), window.innerWidth - width - 8)
    : Math.min(Math.max(8, anchor.left + anchor.width / 2 - width / 2), window.innerWidth - width - 8);
  const below = anchor.bottom + 4 + height < window.innerHeight;
  const top = below ? anchor.bottom + 4 : Math.max(8, anchor.top - 4 - height);
  const titleId = `${baseId}-title`;

  return createPortal(
    <div
      ref={ref}
      id={id}
      dir="rtl"
      role="listbox"
      tabIndex={-1}
      aria-label={title ? undefined : "الخط"}
      aria-labelledby={title ? titleId : undefined}
      aria-activedescendant={active >= 0 ? `${baseId}-${active}` : undefined}
      onKeyDown={onKey}
      className="fixed z-[80] max-h-[70vh] overflow-y-auto rounded-2xl border border-cardBorder bg-card shadow-2xl p-1.5 flex flex-col gap-0.5 outline-none"
      style={{ left, top, width }}
    >
      {title && (
        <p id={titleId} className="px-2 pt-0.5 pb-1 text-[12px] font-bold text-gray-400">
          {title}
        </p>
      )}
      {options.map((o, i) => {
        const here = o.key === disabledKey;
        const isSel = o.key === selected;
        return (
          <div
            key={o.key}
            id={`${baseId}-${i}`}
            role="option"
            aria-selected={isSel || (selected === undefined && i === active)}
            aria-disabled={here || undefined}
            onMouseMove={() => !here && active !== i && setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => !here && onPick(o.key)}
            className={`flex items-center gap-2 rounded-xl px-2 py-[5px] text-start select-none ${here ? "opacity-50 cursor-default" : "cursor-pointer"} ${
              i === active && !here ? "bg-white/10 ring-1 ring-white/20" : ""
            }`}
          >
            <RouteOptionView o={o} />
            {here && <span className="shrink-0 text-[11px] text-gray-400">هنا</span>}
            {isSel && <Check size={16} className="shrink-0 text-brandOrange" aria-hidden />}
          </div>
        );
      })}
    </div>,
    document.body
  );
}

// بديل <select> للخط: الخانة المقفولة بتعرض الاختيار بنفس الشكل - a <select> replacement; the closed field looks the same
export function RouteSelect({ value, options, onChange, className = "", ariaLabel = "الخط", disabled = false }: {
  value: string;
  options: MoveOption[];
  onChange: (key: string) => void;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const listId = useId();
  const current = useMemo(() => options.find((o) => o.key === value), [options, value]);
  const open = () => btn.current && setAnchor(btn.current.getBoundingClientRect());
  const close = () => {
    setAnchor(null);
    btn.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <button
        ref={btn}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={!!anchor}
        aria-controls={anchor ? listId : undefined}
        disabled={disabled}
        onClick={() => (anchor ? close() : open())}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
            e.preventDefault();
            open();
          }
        }}
        className={`${className} flex items-center gap-2 text-start !py-1.5 disabled:opacity-50`}
      >
        {current ? <RouteOptionView o={current} /> : <span className="flex-1 leading-[28px] text-gray-500">— اختار الخط —</span>}
        <ChevronDown size={16} className={`shrink-0 text-gray-400 transition-transform ${anchor ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {anchor && (
        <RouteListbox
          id={listId}
          anchor={anchor}
          options={options}
          selected={value}
          matchWidth
          onClose={close}
          onPick={(k) => {
            onChange(k);
            close();
          }}
        />
      )}
    </>
  );
}
