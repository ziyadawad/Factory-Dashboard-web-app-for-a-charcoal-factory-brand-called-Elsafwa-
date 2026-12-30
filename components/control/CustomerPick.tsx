"use client";

// 👤 اختيار عميل بالاسم أو الموبايل - picking a customer by name or phone
import { useEffect, useState } from "react";
import { btnPlain, errorText, field, getJson } from "./ui";

export type Found = { id: string; name: string; area?: string | null };
export default function CustomerPick({ value, onPick }: { value: Found | null; onPick: (c: Found | null) => void }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<Found[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) return setList(null);
    let live = true;
    const t = setTimeout(() => {
      getJson<{ customers: Found[] }>(`/api/customers/search?limit=12&q=${encodeURIComponent(q.trim())}`)
        .then((d) => live && (setList(d.customers), setError(null)))
        .catch((e) => live && setError(errorText(e)));
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);
  if (value)
    return (
      <div className="flex items-center gap-2 rounded-xl border border-sky-400/60 bg-sky-400/10 px-3 py-2 text-[16px] font-bold text-white">
        <span className="min-w-0 flex-1 truncate">👤 {value.name}</span>
        <button type="button" onClick={() => onPick(null)} className={btnPlain}>غيّر</button>
      </div>
    );
  return (
    <div className="flex flex-col gap-1">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="اسم العميل أو موبايله…" aria-label="بحث عميل" className={field} />
      {error && <p className="text-[14px] text-statusRed">{error}</p>}
      {list && (
        <div className="max-h-56 overflow-y-auto rounded-xl border border-cardBorder">
          {list.map((c) => (
            <button key={c.id} type="button" onClick={() => onPick(c)} className="flex min-h-[44px] w-full items-center gap-2 border-b border-cardBorder/50 px-3 text-start text-[15px] text-gray-100 last:border-0 hover:bg-cardBorder">
              <span className="min-w-0 flex-1 truncate font-bold">{c.name}</span>
              <span className="shrink-0 text-[13px] text-gray-400">{c.area}</span>
            </button>
          ))}
          {!list.length && <p className="px-3 py-2 text-[15px] text-gray-400">مفيش عميل بالاسم ده</p>}
        </div>
      )}
    </div>
  );
}
