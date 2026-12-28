"use client";

// 📱 شريط تحت (موبايل / تابلت بس): الرئيسية · مبيعات المناديب · العملاء · الخزنة · المزيد — اللي المستخدم مسموحله بس.
// «المزيد» = شيت بكل الصفحات التانية المسموحة (نفس الصلاحيات). الديسكتوب مش بيستخدمه
// The bottom bar (phone / tablet only): home · reps' sales · customers · treasury · more — only what the user may open.
// "More" = a sheet with every other allowed page (same permissions). The desktop never uses it
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { dashboardConfig } from "@/config/dashboard.config";
import { useAccess, useShareHref, useViewer } from "@/lib/share-context";
import { openFactoryApp } from "@/lib/factory-open";
import { HOME_URL, setLaunchMark } from "@/lib/home-launch";
import { ChartColumn, Factory, HandCoins, HandHeart, Globe, House, ReceiptText, LucideIcon, MessageCircle, MoreHorizontal, SlidersHorizontal, Truck, UserCheck, Users, Wallet, Warehouse, X, Landmark, TreePine } from "lucide-react";

export type MobileNavItem = { id: string; title: string; color?: string; onOpen: () => void };

export const NAV_ICONS: Record<string, LucideIcon> = {
  home: House,
  main: UserCheck,
  treasury: Landmark,
  wallets: Wallet,
  debtors: HandCoins,
  charity: HandHeart,
  suppliers: TreePine,
  production: Factory,
  stock: Warehouse,
  sales: Truck,
  customers: Users,
  month: ChartColumn,
  whatsapp: MessageCircle,
  audit: SlidersHorizontal,
  sell: ReceiptText,
  website: Globe,
};
const TAB_IDS = ["home", "sales", "customers", "treasury"];
const SHORT: Record<string, string> = { home: "الرئيسية", sales: "المناديب", customers: "العملاء", treasury: "الخزنة" };

export default function MobileTabBar({ items, active }: { items: MobileNavItem[]; active: string | null }) {
  const [more, setMore] = useState(false);
  const tabs = TAB_IDS.map((id) => items.find((i) => i.id === id)).filter((x): x is MobileNavItem => !!x);
  const rest = items.filter((i) => !TAB_IDS.includes(i.id));
  const moreActive = !!active && !TAB_IDS.includes(active);
  return (
    <>
      <nav className="m-tabbar fixed inset-x-0 bottom-0 z-40 border-t border-cardBorder bg-card/95 backdrop-blur" style={{ paddingBottom: "env(safe-area-inset-bottom)" }} aria-label="التنقل">
        <ul className="mx-auto flex max-w-[720px] items-stretch">
          {tabs.map((t) => {
            const Icon = NAV_ICONS[t.id] ?? House;
            const on = active === t.id;
            return (
              <li key={t.id} className="flex-1">
                <button type="button" onClick={() => (setMore(false), t.onOpen())} aria-current={on ? "page" : undefined} className={`flex h-[60px] w-full flex-col items-center justify-center gap-0.5 text-[12px] font-bold ${on ? "text-brandOrange" : "text-gray-400"}`}>
                  <Icon className="h-6 w-6" strokeWidth={on ? 2.5 : 2} />
                  <span className="truncate">{SHORT[t.id] ?? t.title}</span>
                </button>
              </li>
            );
          })}
          {rest.length > 0 && (
            <li className="flex-1">
              <button type="button" onClick={() => setMore(true)} aria-expanded={more} className={`flex h-[60px] w-full flex-col items-center justify-center gap-0.5 text-[12px] font-bold ${moreActive || more ? "text-brandOrange" : "text-gray-400"}`}>
                <MoreHorizontal className="h-6 w-6" />
                <span>المزيد</span>
              </button>
            </li>
          )}
        </ul>
      </nav>
      {more && <MoreSheet items={rest} active={active} onClose={() => setMore(false)} />}
    </>
  );
}

function MoreSheet({ items, active, onClose }: { items: MobileNavItem[]; active: string | null; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="m-keep fixed inset-0 z-[60] flex items-end bg-black/60" onClick={onClose} role="dialog" aria-modal="true" aria-label="المزيد">
      <div className="m-sheet w-full rounded-t-3xl border-t border-cardBorder bg-card" onClick={(e) => e.stopPropagation()} style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
        <div className="flex items-center gap-2 border-b border-cardBorder px-4 py-2">
          <h2 className="flex-1 text-[19px] font-extrabold text-white">كل الصفحات</h2>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 place-items-center rounded-xl border border-cardBorder bg-background text-gray-300">
            <X className="h-5 w-5" />
          </button>
        </div>
        <ul className="grid grid-cols-3 gap-2 p-3 sm:grid-cols-4">
          {items.map((i) => {
            const Icon = NAV_ICONS[i.id] ?? House;
            return (
              <li key={i.id}>
                <button type="button" onClick={() => (onClose(), i.onOpen())} className={`flex min-h-[88px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl border px-1 py-2 text-center text-[14px] font-bold leading-tight ${active === i.id ? "border-brandOrange bg-brandOrange/10 text-white" : "border-cardBorder bg-background/60 text-gray-200"}`}>
                  <Icon className="h-7 w-7" style={{ color: i.color }} />
                  <span className="line-clamp-2">{i.title}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

// 🔗 نفس الشريط في صفحة برّه الداشبورد (العملاء): كل زرار بيفتح لينكه (نفس الصلاحيات) - the same bar on a route outside
// the dashboard (customers): each button opens its link (same permissions)
export function useRouteNav(): MobileNavItem[] {
  const access = useAccess();
  const viewer = useViewer();
  const router = useRouter();
  const shareHref = useShareHref();
  return useMemo(() => {
    const tiles = access ? access.tiles.flatMap((id) => dashboardConfig.home.tiles.filter((t) => t.id === id)) : dashboardConfig.home.tiles;
    const go = (href: string) => () => {
      setLaunchMark();
      router.push(shareHref(href));
    };
    const items: MobileNavItem[] = [{ id: "home", title: "الرئيسية", onOpen: go(HOME_URL) }];
    for (const t of tiles) items.push({ id: t.id, title: t.title, color: t.color, onOpen: go(t.href) });
    if (!access || access.pages.includes("whatsapp")) items.push({ id: "whatsapp", title: "واتساب", color: "#22C55E", onOpen: go("/?page=whatsapp") });
    if (viewer.can.factory_sell || !access || access.pages.includes("sales")) items.push({ id: "sell", title: dashboardConfig.home.sellTile.title, color: dashboardConfig.home.sellTile.color, onOpen: () => void openFactoryApp(!!viewer.can.factory_sell).then((e) => e && window.alert(e)) });
    if (viewer.control) items.push({ id: "audit", title: "إدارة المصنع", color: "#F59E0B", onOpen: go("/?page=audit") });
    return items;
  }, [access, viewer.control, viewer.can, router, shareHref]);
}
