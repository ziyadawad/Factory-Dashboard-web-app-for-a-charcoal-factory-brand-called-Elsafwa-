"use client";

// 🔄 تحديث البيانات: زرار مدوّر زي ملء الشاشة. بيجيب كل داتا الصفحة من غير reload (ملء الشاشة والشيتات المفتوحة بيفضلوا)،
// والأيقونة بتلف، وبعدها «اتحدّث ✓ 9:12 م» (أو رسالة خطأ قصيرة). F5 / R جوه الداشبورد = نفس الحاجة (من غير reload المتصفح)
// Refresh data: a round button like fullscreen. Refetches the whole page without a reload (fullscreen and open sheets
// stay), the icon spins, then "اتحدّث ✓ 9:12 م" (or a short error). F5 / R inside the dashboard = the same (no browser reload)
import { useCallback, useEffect, useState } from "react";
import { useSWRConfig } from "swr";
import { RefreshCw } from "lucide-react";
import { installAutoRefreshAfterWrites, refreshAll, REFRESH_EVENT, setErrorList } from "@/lib/refresh-bus";

const timeAr = (d: Date) => {
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "ص" : "م"}`;
};
// كتابات مش محتاجة تحديث (دخول / خروج / سلة العملاء / الواتساب / الميزان) - writes that need no refresh
const NO_AUTO = /\/login|\/logout|^\/api\/auth|^\/api\/customers\/basket|^\/api\/wa\/|^\/api\/scale|^\/api\/share|^\/api\/control\/stock\/preview/;

export default function RefreshButton({ className = "", keys = true, autoAfterWrites = true }: { className?: string; keys?: boolean; autoAfterWrites?: boolean }) {
  const { cache } = useSWRConfig();
  const [spinning, setSpinning] = useState(false);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);

  useEffect(() => {
    setErrorList(() => Array.from(cache.keys()).flatMap((k) => (cache.get(k) as { error?: unknown } | undefined)?.error ?? []));
    if (autoAfterWrites) installAutoRefreshAfterWrites((p) => NO_AUTO.test(p));
    return () => setErrorList(null);
  }, [cache, autoAfterWrites]);

  const run = useCallback(async () => {
    setSpinning(true);
    try {
      const r = await refreshAll();
      setNote(r.ok ? { text: `اتحدّث ✓ ${timeAr(new Date())}`, bad: false } : { text: "⚠️ جزء من البيانات ما اتحدثش — جرب تاني", bad: true });
    } catch {
      setNote({ text: "⚠️ التحديث ما نفعش — جرب تاني", bad: true });
    } finally {
      setSpinning(false);
    }
  }, []);

  // التحديث من بره (بعد كتابة / من شيت): الأيقونة بتلف برضه - a refresh from elsewhere (after a write): the icon spins too
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const on = () => {
      setSpinning(true);
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        setSpinning(false);
        setNote((n) => (n?.bad ? n : { text: `اتحدّث ✓ ${timeAr(new Date())}`, bad: false }));
      }, 1500);
    };
    window.addEventListener(REFRESH_EVENT, on);
    return () => {
      window.removeEventListener(REFRESH_EVENT, on);
      if (t) clearTimeout(t);
    };
  }, []);

  // ⌨️ F5 / R (مش جوه خانة كتابة) - F5 / R (not inside a text field)
  useEffect(() => {
    if (!keys) return;
    const onKey = (e: KeyboardEvent) => {
      const f5 = e.key === "F5" || e.code === "F5";
      const r = (e.key === "r" || e.key === "R" || e.code === "KeyR") && !e.ctrlKey && !e.metaKey && !e.altKey;
      if (!f5 && !r) return;
      if (f5 && (e.ctrlKey || e.shiftKey)) return; // Ctrl+F5 / Shift+F5 = reload حقيقي لو حد عايزه - a real reload if wanted
      const target = e.target as HTMLElement | null;
      if (r && target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      e.preventDefault();
      void run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keys, run]);

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), note.bad ? 12_000 : 8000); // الحمرا كمان بتروح لوحدها - the red one goes away too
    return () => clearTimeout(t);
  }, [note]);

  return (
    <span className={`relative inline-flex ${className}`}>
      <button
        type="button"
        onClick={() => void run()}
        disabled={spinning}
        className="p-2 bg-background border border-cardBorder rounded-xl hover:bg-cardBorder transition-colors"
        title="🔄 تحديث البيانات (F5 / R)"
        aria-label="تحديث البيانات"
      >
        <RefreshCw className={`w-5 h-5 text-gray-300 ${spinning ? "animate-spin" : ""}`} />
      </button>
      {note && (
        <span
          role="status"
          className={`pointer-events-none absolute top-full mt-1 left-1/2 -translate-x-1/2 z-[200] whitespace-nowrap rounded-lg border px-2 py-0.5 text-[12px] font-bold ${
            note.bad ? "border-statusRed/60 bg-statusRed/15 text-statusRed" : "border-statusGreen/50 bg-background/95 text-statusGreen"
          }`}
        >
          {note.text}
        </span>
      )}
    </span>
  );
}
