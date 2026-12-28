"use client";

// 🔎 بحث في كل العملاء (في الهيدر، في كل صفحات العملاء): بالاسم أو الموبايل، من كل الخطوط، وكل نتيجة بلافتة الخط والمندوب
// والمنطقة. الضغط بيفتح تفاصيله (وبيروح لخطه، أو للمراجعة لو هو فيها)
// Search every customer (in the header, on every customers page): by name or mobile across all routes, each result with
// its route sign, rep and area. A click opens his details (and goes to his route, or to the review if he is there)
import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { normalizeArabic } from "@/lib/arabic";
import type { CustomerRow, CustomersRep } from "@/lib/customer-types";
import RepAvatar from "../RepAvatar";

const digits = (v: string) => v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "");

export default function GlobalSearch({ rows, reps, routeName, inReview, onPick, initial = "" }: {
  initial?: string; // البحث مليان من الأول (عميل من فاتورة ومش في القايمة) - prefilled (a customer from an invoice who isn't in the list)
  rows: CustomerRow[];
  reps: Map<string, CustomersRep>;
  routeName: (repId: string) => string | undefined;
  inReview: (id: string) => boolean; // في «🛠️ المراجعة» - in the review
  onPick: (r: CustomerRow) => void;
}) {
  const [q, setQ] = useState(initial);
  const [open, setOpen] = useState(initial !== "");
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, []);
  const hits = useMemo(() => {
    const text = q.trim();
    if (text.length < 2) return [];
    const key = normalizeArabic(text);
    const num = digits(text);
    const out: { r: CustomerRow; score: number }[] = [];
    for (const r of rows) {
      const name = normalizeArabic(r.name);
      let score = 0;
      if (num.length >= 3 && r.mobile && digits(r.mobile).includes(num)) score = 3;
      else if (key && name.startsWith(key)) score = 2;
      else if (key && name.includes(key)) score = 1;
      if (score) out.push({ r, score });
    }
    return out.sort((a, b) => b.score - a.score || a.r.name.localeCompare(b.r.name, "ar")).slice(0, 14).map((x) => x.r);
  }, [q, rows]);
  const pick = (r: CustomerRow) => {
    setOpen(false);
    setQ("");
    onPick(r);
  };
  return (
    <div ref={box} className="relative w-[280px] max-[1599px]:w-[220px]">
      <Search size={16} className="absolute top-1/2 -translate-y-1/2 start-2.5 text-gray-500 pointer-events-none" />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setAt(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setAt((i) => Math.min(hits.length - 1, i + 1));
          else if (e.key === "ArrowUp") setAt((i) => Math.max(0, i - 1));
          else if (e.key === "Enter" && hits[at]) pick(hits[at]);
          else if (e.key === "Escape") setOpen(false);
        }}
        placeholder="🔎 عميل بالاسم أو الموبايل (كل الخطوط)"
        className="w-full rounded-xl border border-cardBorder bg-background/80 ps-8 pe-7 py-1.5 text-[14px] text-white placeholder:text-gray-500 outline-none focus:border-brandOrange"
        aria-label="بحث في كل العملاء"
      />
      {q && (
        <button type="button" onClick={() => setQ("")} className="absolute top-1/2 -translate-y-1/2 end-2 text-gray-500 hover:text-white" aria-label="امسح">
          <X size={15} />
        </button>
      )}
      {open && q.trim().length >= 2 && (
        <div role="listbox" className="absolute z-[95] top-full mt-1 start-0 w-[420px] max-h-[calc(60*var(--vh,1vh))] overflow-y-auto rounded-xl border border-cardBorder bg-card shadow-2xl p-1">
          {hits.length === 0 ? (
            <p className="px-3 py-3 text-[13px] text-gray-400">مفيش عميل بالاسم / الرقم ده</p>
          ) : (
            hits.map((r, i) => {
              const rep = r.repId ? reps.get(r.repId) : undefined;
              const route = r.repId ? routeName(r.repId) : undefined;
              return (
                <button
                  key={r.id}
                  type="button"
                  role="option"
                  aria-selected={i === at}
                  onMouseEnter={() => setAt(i)}
                  onClick={() => pick(r)}
                  className={`w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-start ${i === at ? "bg-white/10" : "hover:bg-white/5"}`}
                >
                  {/* لافتة الخط بلون المندوب - the route sign in the rep's color */}
                  <span className="shrink-0 min-w-[46px] rounded-md px-1.5 text-center text-[12px] font-extrabold text-white" style={{ background: rep?.color ?? "#4B5563" }}>
                    {r.isDistributor ? "موزع" : route ?? "المصنع"}
                  </span>
                  {rep && <RepAvatar id={rep.id} name={rep.name} color={rep.color} size={24} />}
                  <span className="flex-1 min-w-0">
                    <span className="block truncate text-[14px] font-bold text-white">{r.name}</span>
                    <span className="block truncate text-[12px] text-gray-400">
                      {rep?.name ?? "من غير مندوب"} · {r.area ?? "من غير منطقة"}
                      {r.mobile ? <span className="font-numbers" dir="ltr"> · {r.mobile}</span> : null}
                    </span>
                  </span>
                  {inReview(r.id) && <span className="shrink-0 rounded-full border border-statusAmber/60 px-1.5 text-[11px] font-bold text-statusAmber">🛠️ المراجعة</span>}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
