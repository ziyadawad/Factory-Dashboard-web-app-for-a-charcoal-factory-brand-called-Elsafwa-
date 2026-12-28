"use client";

// 🌐 ويب سايت المصنع (صفحة الأسعار والطلبات اللي الـ QR بيفتحها): اللينك والـ QR، الزيارات والطلبات بالأرقام، والطلبات نفسها
// The factory's website (the prices + orders page the QR opens): the link and QR, visit / order numbers, and the orders
import { useEffect, useRef } from "react";
import { formatNumber } from "@/lib/format";
import { ORDERS_URL, ordersFetcher } from "@/lib/order-alerts";
import type { OrderSummary, SiteStats } from "@/lib/order-requests";
import { usePolling } from "@/lib/usePolling";
import OrderRequestsPanel from "../OrderRequestsPanel";
import SiteQr from "./SiteQr";

export const SITE_STATS_URL = `${ORDERS_URL}?stats=1`;
const dmy = (iso: string) => iso.split("-").reverse().join("/");

export default function WebsitePage({ active, ordersOn, summary, canCancel, onChanged, focus }: {
  active: boolean;
  ordersOn: boolean;
  summary: OrderSummary | undefined;
  canCancel: boolean;
  onChanged: () => void;
  focus: number; // الجرس اتضغط: روح للجديد - the bell was tapped: go to the new ones
}) {
  const { data: s, error } = usePolling<SiteStats>(ordersOn ? SITE_STATS_URL : null, ordersFetcher, 60_000, active && ordersOn);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) box.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focus]);
  const n = (v: number | undefined) => (v === undefined ? (error ? "—" : "…") : formatNumber(Math.round(v)));
  const cells: [string, string, string, string][] = [
    ["👁️ زيارات النهارده", n(s?.visits.today), s ? `${n(s.visitors.today)} زائر` : "", "text-sky-300"],
    ["👁️ آخر 7 أيام", n(s?.visits.week), s ? `${n(s.visitors.week)} زائر` : "", "text-sky-300"],
    ["👁️ الشهر ده", n(s?.visits.month), s ? `من البداية ${n(s.visits.total)}` : "", "text-sky-300"],
    ["🛎️ طلبات النهارده", n(s?.orders.today), s ? `${n(s.status.new)} لسه جديد` : "", "text-brandOrange"],
    ["🛎️ طلبات الشهر", n(s?.orders.month), s ? `بـ ${n(s.value.month)} ج.م` : "", "text-brandOrange"],
    ["📦 اتسلّم", n(s?.status.delivered), s ? `بـ ${n(s.value.delivered)} ج.م` : "", "text-statusGreen"],
  ];
  return (
    <div className="grid h-full min-h-0 grid-cols-[350px_minmax(0,1fr)] gap-4 max-[1023px]:flex max-[1023px]:h-auto max-[1023px]:flex-col" dir="rtl" data-website>
      <div className="min-h-0 overflow-y-auto max-[1023px]:order-last max-[1023px]:overflow-visible">
        <SiteQr />
      </div>
      {ordersOn ? (
        <div className="flex min-h-0 min-w-0 flex-col gap-3">
          <section data-site-stats className="grid shrink-0 grid-cols-6 gap-2 max-[1023px]:grid-cols-3" aria-label="أرقام الويب سايت">
            {cells.map(([label, value, sub, cls]) => (
              <div key={label} className="min-w-0 rounded-2xl border border-cardBorder bg-card px-2 py-2 text-center">
                <p className="truncate text-[14px] font-bold text-gray-300 max-[639px]:text-[12px]">{label}</p>
                <p className={`font-numbers text-[28px] font-extrabold leading-tight ${cls}`}>{value}</p>
                <p className="truncate text-[13px] text-gray-400 max-[639px]:text-[12px]">{sub || "\u00a0"}</p>
              </div>
            ))}
          </section>
          <p className="shrink-0 text-[13px] text-gray-400">
            {s?.since ? <>عداد الزيارات شغال من <span className="font-numbers" dir="ltr">{dmy(s.since)}</span> — اللي قبل كده مكانش بيتسجل</> : "عداد الزيارات لسه بادئ — اللي قبل كده مكانش بيتسجل"}
          </p>
          <div ref={box} className="min-h-0 flex-1 max-[1023px]:flex-none">
            <OrderRequestsPanel active={active} summary={summary} canCancel={canCancel} onChanged={onChanged} focus={focus} />
          </div>
        </div>
      ) : (
        <p className="py-10 text-center text-gray-400">🔒 الطلبات مش من صلاحياتك</p>
      )}
    </div>
  );
}
