"use client";

// 🧾 «أبلكيشن البيع»: المناديب الأربعة + المصنع، وكل واحد معاه فواتير النهارده وقيمتها. الدخول بضغطة من غير رقم
// The sales app chooser: the 4 reps + the factory, each with today's invoices and value. One tap opens the app, no PIN
import { useState } from "react";
import { dashboardConfig } from "@/config/dashboard.config";
import { openApp } from "@/lib/factory-open";
import { formatNumber } from "@/lib/format";
import { SELL_URL, type SellToday, type SellUser } from "@/lib/sell-types";
import { useViewer } from "@/lib/share-context";
import { usePolling } from "@/lib/usePolling";
import RepAvatar from "../RepAvatar";

const sales = dashboardConfig.sales;
const COLORS = dashboardConfig.customers.repColors as Record<string, string>;
const lineOf = (id: string) => dashboardConfig.customers.routes.find((r) => r.repId === id)?.name ?? null;
// الأسامي من config فالصفحة بتبان على طول، والأرقام بتيجي بعدها - names come from config so the page shows at once; the numbers follow
const USERS: Omit<SellUser, "invoices" | "total">[] = [
  ...[...sales.reps].map((r) => ({ id: r.id, name: r.name, van: r.van, line: lineOf(r.id), factory: false })).sort((a, b) => (a.line ?? "").localeCompare(b.line ?? "", "ar")),
  { id: sales.factory.id, name: sales.factory.name, van: sales.factory.subtitle, line: null, factory: true },
];
const load = async (url: string): Promise<SellToday> => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

export default function SellPage({ active, onProblem }: { active: boolean; onProblem: (text: string) => void }) {
  const { data, error } = usePolling<SellToday>(SELL_URL, load, 60_000, active);
  const [busy, setBusy] = useState<string | null>(null);
  const { repPhotos, repNames, sells } = useViewer();
  const mine = USERS.filter((u) => sells.includes(u.id)); // 🔒 حساباته بس، والسيرفر بيفحص - only this user's accounts; the server checks
  const factoryPhoto = repPhotos[sales.factory.id];
  const show = (v: number | null | undefined) => (typeof v === "number" ? formatNumber(Math.round(v)) : data || error ? "—" : "…");
  const open = async (u: (typeof USERS)[number]) => {
    if (busy) return;
    setBusy(u.id);
    const problem = await openApp(u);
    if (problem) onProblem(problem);
    setBusy(null);
  };
  return (
    <div className="flex h-full min-h-0 flex-col gap-4" dir="rtl" data-sell>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-2xl border border-cardBorder bg-card/80 px-5 py-3">
        <h2 className="text-[22px] font-extrabold text-white">مين هيبيع؟</h2>
        <p className="flex flex-wrap items-baseline gap-x-2 text-[17px] font-bold text-gray-300">
          النهارده: <b className="font-numbers text-[26px] text-rose-300">{show(data?.invoices)}</b> فاتورة ·<b className="font-numbers text-[26px] text-statusGreen">{show(data?.total)}</b> ج.م
        </p>
      </div>
      <div className={`grid min-h-0 flex-1 gap-4 ${mine.length > 3 ? "grid-cols-5" : "grid-cols-3"} max-[1023px]:flex-none max-[1023px]:grid-cols-2 max-[639px]:!grid-cols-1 max-[639px]:gap-3`}>
        {mine.map((u) => {
          const day = data?.users.find((x) => x.id === u.id);
          const color = u.factory ? "#F43F5E" : COLORS[u.id] ?? "#FF7A00";
          return (
            <button
              key={u.id}
              type="button"
              data-sell-user={u.id}
              disabled={!!busy}
              onClick={() => void open(u)}
              style={{ borderColor: `${color}88`, boxShadow: `0 0 26px -14px ${color}` }}
              className={`flex min-h-0 min-w-0 flex-col items-center justify-center gap-[clamp(8px,calc(2*var(--vh,1vh)),22px)] rounded-3xl border-[1.5px] bg-card/90 px-3 py-4 text-center transition hover:brightness-125 active:scale-[0.98] disabled:opacity-60 max-[1023px]:min-h-[230px] max-[639px]:!min-h-0 max-[639px]:flex-row max-[639px]:flex-wrap max-[639px]:justify-start max-[639px]:text-start ${u.factory ? "max-[1023px]:col-span-2 max-[639px]:!col-span-1" : ""}`}
            >
              {u.factory ? (
                <span className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-full border-4 bg-white max-[639px]:h-16 max-[639px]:w-16" style={{ borderColor: color }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={factoryPhoto ?? "/rep/logo-round.png"} alt="" className="h-full w-full object-contain" />
                </span>
              ) : (
                <span className="shrink-0 max-[639px]:[zoom:0.67]"><RepAvatar id={u.id} name={u.name} color={color} size={96} /></span>
              )}
              <span className="flex min-w-0 max-w-full flex-col gap-1 max-[639px]:flex-1">
                <span className="text-[24px] font-extrabold leading-tight text-white max-[639px]:text-[20px]">{repNames[u.id] ?? u.name}</span>
                <span className="text-[16px] font-bold leading-snug text-gray-300">{u.line ? `${u.line} · ${u.van}` : u.van}</span>
              </span>
              <span className="flex flex-col items-center gap-0.5 max-[639px]:items-end">
                <span className="whitespace-nowrap text-[16px] font-bold text-gray-300"><b className="font-numbers text-[28px] text-white max-[639px]:text-[24px]">{show(day?.invoices)}</b> فاتورة</span>
                <span className="whitespace-nowrap text-[15px] font-bold text-gray-300"><b className="font-numbers text-[22px] text-statusGreen max-[639px]:text-[19px]">{show(day?.total)}</b> ج.م</span>
              </span>
              <span className="rounded-xl px-4 py-2 text-[16px] font-extrabold text-white max-[639px]:w-full max-[639px]:text-center" style={{ background: `${color}40` }}>
                {busy === u.id ? "بيفتح…" : "🔑 ادخل على طول"}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
