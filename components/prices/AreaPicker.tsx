"use client";

// 📍 المنطقة: خانة بتدوّر في مناطق المحافظة (من غير فرق أ/ا، ى/ي، ة/ه)، وآخر اختيار دايما "مش لاقي منطقتي".
// القايمة جوه الصفحة تحت الخانة (مش عايمة) عشان كيبورد الموبايل ميغطيهاش
// The area: a search box over the governorate's areas (Arabic-normalized), always ending with "can't find my area".
// The list sits in the page under the box (not floating), so the phone keyboard never covers it
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { normalizeArabic } from "@/lib/arabic";

export const NOT_LISTED = "مش لاقي منطقتي";

export default function AreaPicker({
  areas,
  value,
  other,
  onChange,
  invalid,
}: {
  areas: string[] | null; // null = لسه ما اختارش محافظة - no governorate yet
  value: string;
  other: boolean; // اختار "مش لاقي منطقتي" - "can't find my area" is chosen
  onChange: (area: string, other: boolean, typed: string) => void;
  invalid: { id: string; "aria-invalid": boolean; "aria-describedby": string | undefined };
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(""); // الكلام المكتوب قبل الاختيار - what is typed before choosing
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const key = normalizeArabic(text);
  const hits = useMemo(() => {
    const all = (areas ?? []).map((a) => ({ a, at: normalizeArabic(a).replace(/^ال/, "").indexOf(key.replace(/^ال/, "")) }));
    // اللي بيبدأ بالكلام الأول - names starting with the text come first
    return key ? all.filter((x) => x.at >= 0).sort((x, y) => Number(x.at > 0) - Number(y.at > 0)).map((x) => x.a) : all.map((x) => x.a);
  }, [areas, key]);
  const chosen = other ? NOT_LISTED : value;

  useEffect(() => setText(""), [areas]);
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, open, listId]);

  const show = () => {
    setOpen(true);
    setActive(0);
  };
  const choose = (i: number) => {
    const last = i >= hits.length;
    onChange(last ? "" : hits[i], last, last ? text.trim() : "");
    setText("");
    setOpen(false);
    if (!last) input.current?.blur();
  };
  const leave = () => {
    setOpen(false);
    // كتب اسم منطقة موجودة وخرج من غير ما يدوس عليها - typed a listed area and left without tapping it
    const same = key ? (areas ?? []).findIndex((a) => normalizeArabic(a) === key) : -1;
    if (same >= 0) {
      onChange(areas![same], false, "");
      setText("");
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return show();
      setActive((i) => Math.min(hits.length, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1))));
    } else if (e.key === "Enter" && open) {
      e.preventDefault(); // يختار، مش يبعت الطلب - choose, don't send the order
      choose(active);
    } else if (e.key === "Escape" && open) {
      e.stopPropagation(); // يقفل القايمة بس - closes the list only
      setOpen(false);
    }
  };

  const row = (i: number, label: string, cls = "") => (
    <li key={label} id={`${listId}-${i}`} role="option" aria-selected={chosen === label} className={`${i === active ? "pr-area-on " : ""}${cls}`} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(i)}>
      {label}
    </li>
  );
  return (
    <>
      <input
        {...invalid}
        ref={input}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-required
        autoComplete="off"
        maxLength={60}
        disabled={!areas}
        placeholder={!areas ? "اختار المحافظة الأول" : open && chosen ? chosen : "اكتب أو اختار المنطقة"}
        value={open || text ? text : chosen}
        onFocus={show}
        onClick={() => !open && show()}
        onChange={(e) => {
          setText(e.target.value);
          show();
          if (chosen) onChange("", false, ""); // بدأ يدوّر على منطقة تانية - searching for another area
        }}
        onBlur={leave}
        onKeyDown={onKey}
      />
      {open && areas && (
        <ul id={listId} role="listbox" aria-label="المناطق" className="pr-areas">
          {hits.map((a, i) => row(i, a))}
          {hits.length === 0 && (
            <li role="presentation" className="pr-area-none">
              مفيش منطقة بالاسم ده
            </li>
          )}
          {row(hits.length, NOT_LISTED, "pr-area-other")}
        </ul>
      )}
    </>
  );
}
