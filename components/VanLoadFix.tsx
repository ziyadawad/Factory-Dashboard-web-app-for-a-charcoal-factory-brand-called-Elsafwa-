"use client";

// ✏️🗑️ الأدمن بس: تعديل / إلغاء تحميل متسجل من السجل (إلغاء + amend في ERPNext). معاينة قبل ← بعد الأول، وبعدها تأكيد
// Admins only: edit / cancel a posted load from the history (cancel + amend in ERPNext). A before → after preview, then confirm
import { useState } from "react";
import { toEnglishDigits } from "@/lib/format";
import type { StockPreview } from "@/lib/stock-admin-types";
import type { VanLoad } from "@/lib/van-loads";

const n0 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);
const btn = "min-h-[40px] rounded-xl border px-3 text-[15px] font-extrabold disabled:opacity-40";

export default function VanLoadFix({ l, names, onDone }: { l: VanLoad; names: Map<string, string>; onDone: (text: string) => void }) {
  const items = l.approvedItems ?? l.items;
  const [mode, setMode] = useState<"edit" | "cancel" | null>(null);
  const [qtys, setQtys] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(newKey);
  const [preview, setPreview] = useState<StockPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = (m: "edit" | "cancel") => {
    setMode(m);
    setQtys(Object.fromEntries(items.map((i) => [i.code, i.qty])));
    setReason("");
    setPreview(null);
    setError(null);
    setKey(newKey());
  };
  const post = async (isPreview: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/sales/van-loads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: `${mode}_entry`, id: l.id, ...(mode === "edit" ? { qtys } : {}), reason, key, ...(isPreview ? { preview: true } : {}) }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(String(out.error ?? `HTTP ${res.status}`));
      if (isPreview) return setPreview(out.preview as StockPreview);
      const text = mode === "edit" ? `✅ التحميل اتعدل — ${out.result.name}` : `🗑️ التحميل اتلغى — ${out.result.name}`;
      setMode(null);
      onDone(text);
    } catch (e) {
      setPreview(null);
      setError(e instanceof TypeError ? "مفيش نت — جرب تاني" : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  if (!mode)
    return (
      <div data-load-fix className="flex flex-wrap gap-2">
        <button type="button" onClick={() => open("edit")} className={`${btn} border-sky-400/70 bg-sky-400/10 text-sky-300`}>
          ✏️ تعديل
        </button>
        <button type="button" onClick={() => open("cancel")} className={`${btn} border-statusRed/60 text-statusRed`}>
          🗑️ إلغاء
        </button>
      </div>
    );
  return (
    <div data-load-fix className="flex flex-col gap-2 rounded-xl border border-cardBorder bg-background/60 p-3">
      <b className="text-[16px] text-white">{mode === "edit" ? "✏️ عدّل الكميات (صفر = يتشال)" : "🗑️ إلغاء التحميل كله — البضاعة بترجع المخزن"}</b>
      {mode === "edit" && (
        <div className="flex flex-wrap gap-2">
          {items.map((i) => (
            <label key={i.code} className="flex items-center gap-2 rounded-lg border border-cardBorder px-2 py-1 text-[15px] text-gray-200">
              {toEnglishDigits(names.get(i.code) ?? i.code)}
              <input
                value={qtys[i.code] ?? 0}
                inputMode="numeric"
                onChange={(e) => (setPreview(null), setQtys((q) => ({ ...q, [i.code]: Number(toEnglishDigits(e.target.value).replace(/\D/g, "").slice(0, 5)) || 0 })))}
                className="h-10 w-16 rounded-lg border border-cardBorder bg-background text-center font-numbers text-[17px] font-extrabold text-white outline-none focus:border-brandOrange"
              />
            </label>
          ))}
        </div>
      )}
      <input value={reason} onChange={(e) => (setPreview(null), setReason(e.target.value))} maxLength={200} placeholder="السبب (لازم)" className="min-h-[40px] rounded-xl border border-cardBorder bg-background px-3 text-[16px] text-white outline-none focus:border-brandOrange" />
      {preview && (
        <ul className="flex flex-col gap-0.5 text-[14px] text-gray-300">
          {preview.lines.map((x) => (
            <li key={`${x.code}|${x.warehouse}`}>
              {toEnglishDigits(names.get(x.code) ?? x.code)} · {toEnglishDigits(x.warehouse)}: <b className="font-numbers">{n0(x.before)}</b> ← <b className="font-numbers text-white">{n0(x.after)}</b>
            </li>
          ))}
        </ul>
      )}
      {(error || preview?.problem) && <p className="text-[15px] font-bold text-statusRed">{error || preview?.problem}</p>}
      <div className="flex flex-wrap gap-2">
        {preview && !preview.problem ? (
          <button type="button" disabled={busy} onClick={() => post(false)} className={`${btn} border-statusRed/70 bg-statusRed/15 text-statusRed`}>
            {busy ? "جاري التسجيل…" : mode === "edit" ? "✅ تأكيد التعديل" : "✅ تأكيد الإلغاء"}
          </button>
        ) : (
          <button type="button" disabled={busy || !reason.trim()} onClick={() => post(true)} className={`${btn} border-brandOrange/60 bg-brandOrange/10 text-brandOrange`}>
            {busy ? "…" : "معاينة"}
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => setMode(null)} className={`${btn} border-cardBorder text-gray-300`}>
          رجوع
        </button>
      </div>
    </div>
  );
}
