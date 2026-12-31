"use client";

// ⚙️ صفحة 9 «إدارة المصنع»: المستخدمين، الرسايل، الأسعار، سجل العمليات (زي ما هو)، الإعدادات. الأدمن بيعدّل والباقي مشاهدة
// بس (والسيرفر بيرفض أي كتابة منهم)
// Page 9, "Factory management": users, messages, prices, the operations log (as it was) and settings. The admin edits,
// the others only view (and the server refuses their writes)
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ControlPayload } from "@/lib/control-types";
import type { SectionId } from "@/lib/perms";
import { useViewer } from "@/lib/share-context";
import { usePolling } from "@/lib/usePolling";
import ReadyReportsTab, { readyDeptsOf } from "../ready-reports/ReadyReportsTab";
import { useMessages } from "./MessageBell";
import { useCustomerChanges } from "../NewCustomerBell";
import { errorText, getJson } from "./ui";
import dynamic from "next/dynamic";
import PageSkeleton from "../PageSkeleton";

// كل تاب كوده لوحده - each tab is its own chunk
const loading = () => <PageSkeleton />;
const ActivityFeed = dynamic(() => import("../ActivityFeed"), { ssr: false, loading });
const AuditLogPage = dynamic(() => import("../audit/AuditLogPage"), { ssr: false, loading });
const MessagesTab = dynamic(() => import("./MessagesTab"), { ssr: false, loading });
const PricesTab = dynamic(() => import("./PricesTab"), { ssr: false, loading });
const SettingsTab = dynamic(() => import("./SettingsTab"), { ssr: false, loading });
const StockTab = dynamic(() => import("./StockTab"), { ssr: false, loading });
const UsersTab = dynamic(() => import("./UsersTab"), { ssr: false, loading });

type TabId = SectionId | "control.reports"; // 📑 التقارير: بصلاحية كل قسم مش بجزء مستخبي - reports: by each department's permission, not a hidden section
const TABS: { id: TabId; icon: string; title: string; short: string }[] = [
  { id: "control.users", icon: "👥", title: "المستخدمين والصلاحيات", short: "المستخدمين" },
  { id: "control.messages", icon: "💬", title: "الرسائل والإشعارات", short: "الرسائل" },
  { id: "control.prices", icon: "💲", title: "الأسعار", short: "الأسعار" },
  { id: "control.log", icon: "🧾", title: "سجل العمليات", short: "السجل" },
  { id: "control.stock", icon: "📦", title: "المخزن والإنتاج", short: "المخزن" },
  { id: "control.reports", icon: "📑", title: "التقارير الجاهزة", short: "التقارير" },
  { id: "control.settings", icon: "🛠️", title: "الإعدادات", short: "الإعدادات" },
];

export default function ControlPage({ active, onOverlayChange }: { active: boolean; onOverlayChange: (open: boolean) => void }) {
  const viewer = useViewer();
  const router = useRouter();
  const [picked, setPicked] = useState<TabId | null>(null);
  const [reportsOn, setReportsOn] = useState(viewer.settings.readyReports); // ⚙️ من الإعدادات - from the settings
  const tabs = TABS.filter((t) => (t.id === "control.reports" ? reportsOn && readyDeptsOf(viewer).length > 0 : !viewer.hide.includes(t.id)));
  const [live, setLive] = useState(false); // ⚡ على الموبايل بيتفتح بالضغط، وعلى اللابتوب دايما ظاهر - tapped open on phones; always shown on laptops
  const [to, setTo] = useState<string | null>(null);
  // ?ctl=settings | user:<id> (راجعين من المعاينة): التاب بيتفتح مرة واحدة - back from a preview: opens that tab once
  const [user, setUser] = useState<string | null>(null);
  // 👥 سجل العمليات على فلتر «تغييرات العملاء» (للأدمن) - the operations log filtered to customer changes (admins)
  const [changes, setChanges] = useState(false);
  const news = useCustomerChanges();
  useEffect(() => {
    const url = new URL(window.location.href);
    const ctl = url.searchParams.get("ctl");
    if (!ctl) return;
    if (ctl === "changes") setChanges(true);
    setPicked(ctl === "settings" ? "control.settings" : ctl === "changes" || ctl === "log" ? "control.log" : "control.users");
    if (ctl.startsWith("user:")) setUser(ctl.slice(5));
    url.searchParams.delete("ctl");
    window.history.replaceState(window.history.state, "", url); // بعلامة Next، وإلا أول «رجوع» بيعمل reload - with Next's mark, or the first Back reloads
  }, []);
  const tab = tabs.find((t) => t.id === picked)?.id ?? tabs[0]?.id ?? null;
  const { data, error, mutate } = usePolling<ControlPayload>("/api/control", getJson, 60_000, active && tab !== "control.log", { keepPreviousData: true, revalidateOnFocus: true });
  useEffect(() => {
    if (data) setReportsOn(data.settings.readyReports);
  }, [data]);
  const unread = useMessages().unread.length;
  const badges: Partial<Record<TabId, number>> = { "control.messages": unread, "control.log": news.pending + news.unseen };
  const needs = tab === "control.users" || tab === "control.settings" || (tab === "control.messages" && viewer.admin);
  const manage = (id: TabId) => (viewer.manage as TabId[]).includes(id);
  const viewOnly = tab !== null && tab !== "control.users" && !manage(tab);
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 max-[1023px]:h-auto" dir="rtl">
      <div className="tab-bar tab-bar-strong flex shrink-0 flex-wrap items-center gap-2 max-[1023px]:grid max-[1023px]:grid-cols-7 max-[639px]:grid-cols-4 max-[1023px]:gap-1" role="tablist" aria-label="إدارة المصنع">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => (setPicked(t.id), setTo(null))}
            className={`relative flex items-center justify-center gap-2 rounded-xl border px-4 py-2 text-[17px] max-[1399px]:gap-1.5 max-[1399px]:px-2.5 max-[1399px]:text-[15px] font-extrabold transition-colors max-[1023px]:min-h-[56px] max-[1023px]:flex-col max-[1023px]:gap-0 max-[1023px]:px-1 max-[1023px]:py-1 max-[1023px]:text-[12px] ${tab === t.id ? "border-[#FFB066] bg-brandOrange text-black" : "border-[#64748B] bg-[#1E293B] text-white hover:bg-[#334155]"}`}
          >
            <span className="text-[20px] leading-none">{t.icon}</span>
            <span className="whitespace-nowrap max-[1023px]:hidden">{t.title}</span>
            <span className="min-[1024px]:hidden">{t.short}</span>
            {(badges[t.id] ?? 0) > 0 && <span className="absolute -top-1.5 end-1 grid h-5 min-w-5 place-items-center rounded-full bg-statusRed px-1 font-numbers text-[12px] text-white">{badges[t.id]!}</span>}
          </button>
        ))}
        {viewOnly && <span className="ms-auto rounded-full border border-cardBorder px-3 py-1 text-[14px] font-bold text-gray-300 max-[1023px]:col-span-full max-[1023px]:ms-0 max-[1023px]:text-center">👁️ مشاهدة فقط</span>}
      </div>
      <div className={tab === "control.log" || tab === "control.messages" ? "min-h-0 flex-1" : "min-h-0 flex-1 overflow-y-auto pe-1 max-[1023px]:overflow-visible max-[1023px]:pe-0"} role="tabpanel">
        {tab === null ? (
          <p className="py-10 text-center text-gray-400">مفيش تابات متاحة</p>
        ) : needs && !data ? (
          <p className={`py-10 text-center text-[17px] ${error ? "text-statusRed" : "text-gray-400"}`}>{error ? errorText(error) : "جاري التحميل…"}</p>
        ) : tab === "control.users" ? (
          <UsersTab key={user ?? ""} first={user} data={data!} onChanged={() => mutate().then(() => router.refresh())} onMessage={viewer.admin ? (id) => (setTo(id), setPicked("control.messages")) : null} />
        ) : tab === "control.messages" ? (
          <MessagesTab admin={manage("control.messages")} users={data?.users ?? []} to={to} />
        ) : tab === "control.prices" ? (
          <PricesTab admin={manage("control.prices")} active={active} />
        ) : tab === "control.log" ? (
          <div className="flex h-full min-h-0 gap-3 max-[1023px]:h-auto max-[1023px]:flex-col max-[1023px]:gap-2">
            <div className="min-h-0 min-w-0 flex-1"><AuditLogPage active={active} changes={changes} onChanges={setChanges} /></div>
            {/* ⚡ لايف للأدمن بس (والسيرفر بيرفض غيره) - live, admins only (the server refuses the rest) */}
            {viewer.admin && !changes && (
              <aside data-live-feed className="flex min-h-0 w-[290px] shrink-0 flex-col max-[1279px]:w-[250px] min-[1600px]:w-[350px] max-[1023px]:-order-1 max-[1023px]:w-full">
                <button type="button" aria-expanded={live} onClick={() => setLive((x) => !x)} className="min-h-[44px] rounded-xl border border-cardBorder bg-card px-3 text-start text-[15px] font-bold text-gray-200 min-[1024px]:hidden">{live ? "▾" : "◂"} ⚡ اللي بيحصل دلوقتي</button>
                <div className={`min-h-0 flex-1 max-[1023px]:mt-2 max-[1023px]:h-[380px] max-[1023px]:flex-none ${live ? "" : "max-[1023px]:hidden"}`}><ActivityFeed strip active={active} onDetailsChange={onOverlayChange} /></div>
              </aside>
            )}
          </div>
        ) : tab === "control.stock" ? (
          <StockTab admin={manage("control.stock")} active={active} />
        ) : tab === "control.reports" ? (
          <ReadyReportsTab active={active} onOverlayChange={onOverlayChange} />
        ) : (
          <SettingsTab admin={manage("control.settings")} data={data!} onChanged={() => mutate()} />
        )}
      </div>
    </div>
  );
}
