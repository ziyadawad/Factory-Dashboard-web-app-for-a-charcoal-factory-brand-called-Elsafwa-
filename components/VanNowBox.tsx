"use client";

// 🚚 "حمولة العربية دلوقتي": رصيد مخزن العربية من ERPNext (Bin، قراية بس)، الأصناف اللي أكبر من صفر + الإجمالي، ومعاينة
// "بعد التحميل" لو فيه كميات. نفس الصندوق في لوحة الداشبورد وتبويب "🚚 تحميل" في تطبيق المناديب
// The current van load: the van warehouse's ERPNext Bin balances (read-only), items above zero + the total, and an
// "after the load" preview when quantities are entered. The same box on the dashboard sheet and the rep app's load tab
import { toEnglishDigits } from "@/lib/format";
import type { VanNow } from "@/lib/van-loads";

// الكسور بتظهر زي ما هي (زي 3.5 كرتونة) - fractions shown as they are (like 3.5 cartons)
const n0 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

// 🚚 حمولة العربية دلوقتي (رصيد مخزن العربية من ERPNext، الأصناف اللي أكبر من صفر) - the current van load (ERPNext Bin)
export default function VanNowBox({ van, after, afterLabel }: { van: VanNow; after?: Map<string, number> | null; afterLabel?: string }) {
  const changed = after && after.size > 0;
  const codes = [...van.items.map((i) => i.code), ...(changed ? Array.from(after!.keys()).filter((c) => !van.items.some((i) => i.code === c)) : [])];
  const nameOf = (code: string, fallback?: string) => van.items.find((i) => i.code === code)?.name ?? fallback ?? code;
  const now = (code: string) => van.items.find((i) => i.code === code)?.qty ?? 0;
  const afterTotal = changed ? codes.reduce((t, c) => t + (after!.get(c) ?? now(c)), 0) : 0;
  return (
    <section className="rounded-2xl border border-brandOrange/40 bg-brandOrange/[0.06] p-4 flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-3">
        <h3 className="text-[18px] font-extrabold text-white">🚚 حمولة العربية دلوقتي</h3>
        <span className="text-[14px] text-gray-400">{toEnglishDigits(van.warehouse)}</span>
        <span className="ms-auto text-[16px] text-gray-300">
          الإجمالي <b className="font-numbers text-[22px] text-brandOrange">{n0(van.total)}</b> باكو
          {changed && (
            <>
              <span className="text-gray-400"> ← {afterLabel} </span>
              <b className="font-numbers text-[22px] text-statusGreen">{n0(afterTotal)}</b>
            </>
          )}
        </span>
      </div>
      {codes.length === 0 ? (
        <p className="text-[15px] text-gray-400">العربية فاضية دلوقتي</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {codes.map((code) => {
            const a = after?.get(code);
            return (
              <span key={code} className="rounded-xl border border-cardBorder bg-background/60 px-3 py-1 text-[15px] text-gray-200">
                {toEnglishDigits(nameOf(code))} <b className="font-numbers text-white">{n0(now(code))}</b>
                {a !== undefined && a !== now(code) && (
                  <>
                    <span className="text-gray-400"> ← </span>
                    <b className="font-numbers text-statusGreen">{n0(a)}</b>
                  </>
                )}
              </span>
            );
          })}
        </div>
      )}
      {/* 🌙 تحميل الليل لشغل بكرة: الباقي من النهارده لوحده - the evening load is tomorrow's: what's left from today on its own */}
      {van.evening && (
        <p data-evening className="rounded-xl border border-violet-400/40 bg-violet-400/10 px-3 py-1.5 text-[15px] leading-relaxed text-gray-200">
          🌙 تحميل الليلة (لبكرة) <b className="font-numbers text-white">{n0(van.evening.total)}</b> · الباقي من النهارده <b className="font-numbers text-white">{n0(van.total - van.evening.total)}</b>
        </p>
      )}
    </section>
  );
}

