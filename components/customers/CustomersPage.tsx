"use client";

// صفحة "👥 العملاء" (/customers): قراية بس من ERPNext (الملاحظات عندنا). الرئيسية = 4 خطوط (مندوب بعربيته) + أزرار
// الكل / المناطق / جودة البيانات / التحليل + العملاء المش متظبطين. الضغط على خط بيفتح صفحته (مناطقه وعملاؤه)، وعلى عميل لوحته.
// المكان بيتكتب في الرابط (?route=karim&view=areas) فالريفرش بيرجع لنفس الصفحة. البيانات بتتجاب بس والصفحة مفتوحة
// The customers page: read-only from ERPNext (notes on our side). Landing = 4 routes (a rep with his van) + buttons
// for all / areas / data quality / insights + the unsettled customers. A route opens its page (areas and customers),
// a customer opens his panel. The place is kept in the URL (?route=karim&view=areas) so a refresh stays there

import { forgetReturn, peekReturn } from "@/lib/customer-link";
import { useAccess, useShareHref, useAllowed } from "@/lib/share-context";
import UserChip from "@/components/UserChip";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR, { preload } from "swr";
import Link from "next/link";
import { ArrowRight, Download, MapPin, Phone, RefreshCw, Search, Users } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import { normalizeArabic } from "@/lib/arabic";
import { formatNumber, formatTime12 } from "@/lib/format";
import { useRepAttendance } from "@/lib/useRepAttendance";
import { useSelectedMonth } from "@/lib/use-selected-month";
import type { RepPresence } from "@/lib/types";
import {
  buildInsights, DISTRIBUTORS, isLost, isMisfit, moveRow, routeKeyOf, SEG_OF, segStat, type CustomerStatus, type InsightLink, type SegKey,
} from "@/lib/customer-insights";
import Header from "../Header";
import MobileTabBar, { useRouteNav } from "../MobileTabBar";
import { canvasStyle, useViewportFit } from "@/lib/useViewportFit";
import { useMobileBack } from "@/lib/useMobileBack";
import { MOVE_DIST, MOVE_FACTORY, MOVE_MULTI, type BasketData, type CustomerNote, type CustomerRow, type CustomersData, type MonthSales, type CustomersRep, type DraftEntry, type DraftFields, type ReviewEntry, type Segment, type SyncSummary } from "@/lib/customer-types";
import { fetcher, fmtDate, Money, N, NO_REP, recency, RepChip } from "./common";
import CustomerPanel from "./CustomerPanel";
import NewCustomersView from "./NewCustomersView";
import CustomerChangesView from "./CustomerChangesView";
import ToFactoryDialog, { type FactoryReason } from "./ToFactoryDialog";
import { useCustomerChanges, usePendingNewCustomers } from "../NewCustomerBell";
import GlobalSearch from "./GlobalSearch";
import MonthPicker from "./MonthPicker";
import RepAvatar from "../RepAvatar";
import DistributorLoadingIllustration from "../DistributorLoadingIllustration";
import FactoryIllustration from "../FactoryIllustration";
import VanIllustration from "../VanIllustration";
import InsightsPanel from "./InsightsPanel";
import AreasWheel, { areaSlices } from "./AreasWheel";
import KpiList, { type ListSort } from "./KpiList";
import CustomerEditForm, { changedFields, type EditValues } from "./CustomerEditForm";
import { MoveButton, MoveCell, MovedBadge, ReviewView, reviewState, type Acks, RouteBasket, RouteReport, reviewerName, routeIssues, type DraftApi, type MoveApi, type SheetApi } from "./RouteTools";
import { FACTORY_SPLIT_LABEL } from "@/lib/factory-split";
import { BASKET_TABS, basketTabsOf, hasAddress, type BasketMark, type BasketTab } from "@/lib/customer-basket";

const ambient = dashboardConfig.sizes.ambient;
const REFRESH_MS = dashboardConfig.customers.cacheMinutes * 60_000;

// الشهر المختار مشترك مع الداشبورد (نفس المتجر و?month=) - the selected month is shared with the dashboard

type Status = CustomerStatus;
type Sort = "top" | "recent" | "debt" | "oldest";
type TableKey =
  | "name" | "mobile" | "area" | "type" | "rep" | "last" | "invoices" | "monthPackets" | "monthAmount"
  | "threePackets" | "allPackets" | "allAmount" | "avg" | "debt" | "oldestUnpaid";

const STATUS: { id: Status; label: string; test: (r: CustomerRow) => boolean }[] = [
  { id: "active", label: "🟢 نشط", test: (r) => r.activity === "active" },
  { id: "notActive", label: "🟡 مش نشط", test: (r) => r.activity === "notActive" },
  { id: "new", label: "✨ جديد", test: (r) => r.isNew },
  { id: "inactive", label: "🔴 متوقف", test: (r) => r.inactive },
  { id: "debt", label: "💰 عليه مديونية", test: (r) => r.debt > 0.5 },
];
// فلاتر مش في الشرايح (بتيجي من كارت مؤشر أو اقتراح) - filters not among the chips (from a KPI card or a suggestion)
const EXTRA_LABEL: Partial<Record<Status, string>> = { lost: "🚶 وقفوا قريب", month: "🛒 اشتروا الشهر ده" };
const statusLabel = (s: Status) => EXTRA_LABEL[s] ?? STATUS.find((x) => x.id === s)?.label ?? s;

const SORTS: { id: Sort; label: string }[] = [
  { id: "top", label: "الأكثر شراء" },
  { id: "recent", label: "آخر شراء" },
  { id: "debt", label: "المديونية" },
  { id: "oldest", label: "الأقدم" },
];
const chip = (on: boolean) =>
  `px-3 py-1 rounded-full border text-[14px] font-bold whitespace-nowrap transition-colors ${
    on ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder bg-background/70 text-gray-300 hover:bg-white/5"
  }`;

const byText = (a: string | null, b: string | null) => (a ?? "").localeCompare(b ?? "", "ar");

function sortRows(rows: CustomerRow[], sort: Sort): CustomerRow[] {
  const out = rows.slice();
  if (sort === "top") out.sort((a, b) => b.three.packets - a.three.packets || b.all.packets - a.all.packets || byText(a.name, b.name));
  if (sort === "recent") out.sort((a, b) => byText(b.lastDate, a.lastDate) || byText(a.name, b.name));
  if (sort === "debt") out.sort((a, b) => b.debt - a.debt || byText(a.name, b.name));
  if (sort === "oldest") out.sort((a, b) => byText(a.firstDate ?? a.created ?? "9999", b.firstDate ?? b.created ?? "9999") || byText(a.name, b.name));
  return out;
}

// كارت مؤشر (زي الأول): أرقام المندوب المختار بشريحة باسمه، والضغط بيفلتر - a KPI card (as before): the chosen rep's
// numbers with a chip of his name; clicking filters the list
// subOptional = الكلام جنب الرقم بيستخبى لو الكارت ضيق (والتلميح فيه) - the text beside the number hides on a narrow card
function Kpi({ label, value, sub, subOptional = false, note, color = "text-white", money = false, rep, selected, onClick }: {
  label: string; value: number; sub?: string; subOptional?: boolean; note?: string; color?: string; money?: boolean;
  rep: { name: string; color: string } | null; selected: boolean; onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      title={sub ? `${label}: ${formatNumber(Math.round(value))} — ${sub}` : undefined}
      className={`relative min-w-0 overflow-hidden kpi-card text-start rounded-2xl border px-3 py-2.5 transition-colors ${
        selected ? "border-brandOrange/70 bg-brandOrange/10 shadow-[0_0_16px_rgba(255,122,0,0.25)]" : "border-cardBorder bg-card/90 hover:bg-white/[0.05]"
      }`}
    >
      {/* المقاسات من .kpi-card في globals.css: نفس مقاس الصف القديم على 1920، وبتصغر شوية مع عرض الكارت على اللابتوب
          Sizes from .kpi-card in globals.css: the old row's sizes at 1920, scaling down a little with the card width on a laptop */}
      <p className="kpi-label text-gray-400 font-semibold leading-[1.7] whitespace-nowrap truncate">{label}</p>
      <p className="leading-[1.25] whitespace-nowrap">
        {money ? <Money value={value} className={`kpi-num font-extrabold ${color}`} /> : <N value={value} className={`kpi-num font-extrabold ${color}`} />}
        {sub && <span className={`kpi-sub text-gray-500 ms-1.5 ${subOptional ? "kpi-sub-optional" : ""}`}>{sub}</span>}
      </p>
      {note && <p className="kpi-note text-gray-500 whitespace-nowrap leading-[1.6] truncate">{note}</p>}
      {/* شريحة المندوب في الركن فوق (الاسم الأول بس) عشان العنوان والرقم ميتغطوش - the rep chip in the top corner (first name
          only) so the label and number are never covered; the full name on hover */}
      {rep && (
        <span
          className="absolute top-2 end-2 rounded-full px-2 text-[11px] font-bold text-gray-100 leading-[1.7] whitespace-nowrap"
          style={{ background: `${rep.color}33`, border: `1px solid ${rep.color}99` }}
          title={rep.name}
        >
          {rep.name.split(" ")[0]}
        </span>
      )}
    </button>
  );
}

// جملة / قطاعي: لون ثابت لكل نوع - wholesale / retail: a fixed color each
const SEG_COLOR: Record<Segment, string> = { جملة: "#F59E0B", قطاعي: "#38BDF8" };
function SegChip({ segment }: { segment: Segment }) {
  const c = SEG_COLOR[segment];
  return (
    <span className="shrink-0 rounded-full px-1.5 text-[11px] font-bold leading-[1.7]" style={{ color: c, background: `${c}1f`, border: `1px solid ${c}66` }}>
      {segment}
    </span>
  );
}

// كارت عميل صغير (تاب حسب المندوب) - a compact customer card (the by-rep tab)
// selected !== undefined = وضع التحديد (الضغط بيحدد بدل ما يفتح) - selection mode (a click selects instead of opening)
function CustomerCard({ row, note, inactiveDays, onOpen, selected, moveLabel }: {
  row: CustomerRow; note?: CustomerNote; inactiveDays: number; onOpen: () => void; selected?: boolean;
  moveLabel?: (key: string) => string; // "🔀 منقول من خط 3" - moved from
}) {
  const r = recency(row.daysSince, inactiveDays);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-pressed={selected}
      className={`w-full text-start rounded-xl border px-3 py-2 transition-colors ${
        selected ? "border-brandOrange bg-brandOrange/15" : "border-cardBorder bg-background/60 hover:bg-white/[0.06]"
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {selected !== undefined && (
          <span className={`shrink-0 w-5 h-5 rounded-md border-2 flex items-center justify-center text-[13px] font-black ${selected ? "border-brandOrange bg-brandOrange text-white" : "border-gray-500"}`}>
            {selected ? "✓" : ""}
          </span>
        )}
        <p className="flex-1 min-w-0 truncate text-[16px] font-extrabold text-white leading-[1.6]">{row.name}</p>
        {row.isNew && <span className="shrink-0 text-[11px] font-bold text-sky-300 border border-sky-400/40 bg-sky-400/10 rounded-full px-1.5">جديد</span>}
        {row.movedFrom !== undefined && moveLabel && (
          <span className="shrink-0 text-[11px] font-bold text-statusAmber" title="اتنقل (مسودة لحد الرفع على ERPNext)">
            🔀 منقول من {moveLabel(row.movedFrom)}
          </span>
        )}
        <SegChip segment={row.segment} />
        <span className={`shrink-0 text-[12px] font-bold border rounded-full px-2 leading-[1.7] ${r.cls}`}>{r.text}</span>
      </div>
      <div className="flex items-center gap-3 text-[13px] text-gray-400 leading-[1.7] min-w-0">
        <span className="truncate min-w-0">
          <MapPin size={12} className="inline me-0.5" />
          {row.area ?? "—"}
        </span>
        <span className="ms-auto shrink-0">
          الشهر <N value={row.month.packets} className={row.month.packets > 0 ? "text-brandYellow font-bold" : "text-gray-600"} /> باكت
        </span>
        {row.debt > 0.5 && (
          <span className="shrink-0 text-brandOrange font-bold">
            💰 <N value={row.debt} />
          </span>
        )}
      </div>
      {note && note.tags.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-1">
          {note.tags.map((t) => (
            <span key={t} className="text-[11px] text-gray-300 bg-white/[0.06] border border-white/10 rounded-full px-1.5">
              {t}
            </span>
          ))}
        </div>
      )}
    </button>
  );
}

function TableView({ rows, reps, inactiveDays, onOpen, moves }: {
  rows: CustomerRow[]; reps: Map<string, CustomersRep>; inactiveDays: number; onOpen: (id: string) => void;
  moves?: MoveApi; // خانة المندوب بتنقل العميل - the rep cell moves the customer
}) {
  const [key, setKey] = useState<TableKey | null>(null);
  const [desc, setDesc] = useState(true);
  const canExport = useAllowed("customer_export");
  const [exporting, setExporting] = useState(false);
  const pick: Record<TableKey, (r: CustomerRow) => string | number> = {
    name: (r) => r.name,
    mobile: (r) => r.mobile ?? "",
    area: (r) => r.area ?? "",
    type: (r) => r.type ?? "",
    rep: (r) => (r.repId ? reps.get(r.repId)?.name ?? "" : ""),
    last: (r) => r.lastDate ?? "",
    invoices: (r) => r.all.invoices,
    monthPackets: (r) => r.month.packets,
    monthAmount: (r) => r.month.amount,
    threePackets: (r) => r.three.packets,
    allPackets: (r) => r.all.packets,
    allAmount: (r) => r.all.amount,
    avg: (r) => r.avgOrder,
    debt: (r) => r.debt,
    oldestUnpaid: (r) => (r.oldestUnpaid ? -r.oldestUnpaid.days : 1),
  };
  const sorted = useMemo(() => {
    if (!key) return rows;
    const f = pick[key];
    return rows.slice().sort((a, b) => {
      const x = f(a);
      const y = f(b);
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ar");
      return desc ? -c : c;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, key, desc]);
  const head = (k: TableKey, label: string) => (
    <th
      onClick={() => (key === k ? setDesc(!desc) : (setKey(k), setDesc(true)))}
      className="px-2 py-2 text-center font-semibold text-gray-400 whitespace-nowrap border-b border-cardBorder cursor-pointer hover:text-white select-none"
    >
      {label} {key === k ? (desc ? "▼" : "▲") : ""}
    </th>
  );
  const exportExcel = async () => {
    setExporting(true);
    try {
      const res = await fetch("/api/customers/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: sorted.map((r) => r.id) }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `العملاء ${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch {
      alert("التصدير فشل — جرّب تاني");
    } finally {
      setExporting(false);
    }
  };
  const td = "px-2 border-b border-cardBorder/60 text-center whitespace-nowrap";
  return (
    <div className="h-full min-h-0 flex flex-col rounded-2xl border border-cardBorder bg-card/90 overflow-hidden">
      <div className="shrink-0 flex items-center gap-3 px-4 py-2 border-b border-cardBorder">
        <p className="text-gray-300 font-semibold">
          <N value={sorted.length} className="text-white font-bold" /> عميل — اضغط على عنوان العمود عشان ترتب
        </p>
        {canExport && <button
          type="button"
          onClick={exportExcel}
          disabled={exporting}
          className="ms-auto flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white font-bold disabled:opacity-60"
        >
          <Download size={16} /> {exporting ? "جاري التصدير..." : "تصدير Excel"}
        </button>}
      </div>
      <div className="flex-1 min-h-0 overflow-auto">
        <table data-m-cards className="w-full border-separate border-spacing-0 text-[14px] leading-[2.2]">
          <thead className="sticky top-0 z-10 bg-card">
            <tr>
              {head("name", "العميل")}
              {head("mobile", "الموبايل")}
              {head("area", "المنطقة")}
              {head("type", "النوع")}
              {head("rep", "المندوب")}
              {head("last", "آخر شرا")}
              {head("invoices", "فواتير")}
              {head("monthPackets", "باكت الشهر")}
              {head("monthAmount", "مبلغ الشهر")}
              {head("threePackets", "باكت 3 شهور")}
              {head("allPackets", "باكت الإجمالي")}
              {head("allAmount", "مبلغ الإجمالي")}
              {head("avg", "متوسط الفاتورة")}
              {head("debt", "المديونية")}
              {head("oldestUnpaid", "أقدم مفتوحة")}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const rc = recency(r.daysSince, inactiveDays);
              return (
                <tr key={r.id} onClick={() => onOpen(r.id)} className="cursor-pointer hover:bg-white/5">
                  <td className="ps-3 pe-2 border-b border-cardBorder/60 text-white font-semibold max-w-[260px] truncate">
                    {r.name}
                    <MovedBadge r={r} api={moves} />
                  </td>
                  <td className={`${td} font-numbers text-gray-300`} dir="ltr">{r.mobile ?? "—"}</td>
                  <td className={`${td} text-gray-300`}>{r.area ?? "—"}</td>
                  <td className={`${td} text-gray-400`}>{r.type ?? "—"}</td>
                  <td className={td}>{moves ? <MoveCell r={r} api={moves} reps={reps} /> : <RepChip rep={r.repId ? reps.get(r.repId) : undefined} small />}</td>
                  <td className={td}>
                    <span className="font-numbers text-gray-300">{fmtDate(r.lastDate)}</span>{" "}
                    <span className={`text-[12px] font-bold border rounded-full px-1.5 ${rc.cls}`}>{rc.text}</span>
                  </td>
                  <td className={td}><N value={r.all.invoices} className="text-gray-200" /></td>
                  <td className={td}><N value={r.month.packets} className={r.month.packets ? "text-brandYellow font-bold" : "text-gray-600"} /></td>
                  <td className={td}><N value={r.month.amount} className="text-gray-200" /></td>
                  <td className={td}><N value={r.three.packets} className="text-gray-200" /></td>
                  <td className={td}><N value={r.all.packets} className="text-gray-200" /></td>
                  <td className={td}><N value={r.all.amount} className="text-gray-200" /></td>
                  <td className={td}><N value={r.avgOrder} className="text-gray-300" /></td>
                  <td className={td}><N value={r.debt} className={r.debt > 0.5 ? "text-brandOrange font-bold" : "text-gray-600"} /></td>
                  <td className={td}>
                    {r.oldestUnpaid ? (
                      <span className={r.oldestUnpaid.days > dashboardConfig.sales.debtWarningDays ? "text-statusRed" : "text-gray-300"}>
                        <span className="font-numbers">{fmtDate(r.oldestUnpaid.date)}</span> ({r.oldestUnpaid.days} يوم)
                      </span>
                    ) : (
                      <span className="text-gray-600">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AreasView({ rows, reps, onPick }: { rows: CustomerRow[]; reps: Map<string, CustomersRep>; onPick: (key: string) => void }) {
  const areas = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number; active: number; month: number; debt: number; reps: Map<string, number> }>();
    for (const r of rows) {
      const a = map.get(r.areaKey) ?? { key: r.areaKey, label: r.area ?? "بدون منطقة", count: 0, active: 0, month: 0, debt: 0, reps: new Map() };
      a.count += 1;
      if (r.activity === "active") a.active += 1;
      a.month += r.month.packets;
      a.debt += r.debt;
      const rep = r.repId ?? NO_REP;
      a.reps.set(rep, (a.reps.get(rep) ?? 0) + 1);
      map.set(r.areaKey, a);
    }
    return Array.from(map.values()).sort((a, b) => (a.key === "" ? 1 : b.key === "" ? -1 : b.count - a.count));
  }, [rows]);
  const th = "px-3 py-2 text-center font-semibold text-gray-400 whitespace-nowrap border-b border-cardBorder";
  const td = "px-3 border-b border-cardBorder/60 text-center whitespace-nowrap";
  return (
    <div className="h-full min-h-0 rounded-2xl border border-cardBorder bg-card/90 overflow-auto">
      <table data-m-cards className="w-full border-separate border-spacing-0 text-[15px] leading-[2.4]">
        <thead className="sticky top-0 z-10 bg-card">
          <tr>
            <th className={`${th} text-start ps-5`}>المنطقة</th>
            <th className={th}>العملاء</th>
            <th className={th}>النشطين</th>
            <th className={th}>باكت الشهر</th>
            <th className={th}>المديونية</th>
            <th className={`${th} text-start`}>المندوب اللي بيغطيها</th>
          </tr>
        </thead>
        <tbody>
          {areas.map((a) => (
            <tr key={a.key || "none"} onClick={() => onPick(a.key)} className="cursor-pointer hover:bg-white/5" title="اعرض عملاء المنطقة دي">
              <td className="ps-5 pe-2 border-b border-cardBorder/60 text-white font-bold">📍 {a.label}</td>
              <td className={td}><N value={a.count} className="text-gray-100 font-bold" /></td>
              <td className={td}><N value={a.active} className="text-statusGreen" /></td>
              <td className={td}><N value={a.month} className={a.month ? "text-brandYellow font-bold" : "text-gray-600"} /></td>
              <td className={td}><N value={a.debt} className={a.debt > 0.5 ? "text-brandOrange font-bold" : "text-gray-600"} /></td>
              <td className="px-3 border-b border-cardBorder/60">
                <div className="flex flex-wrap gap-1.5">
                  {Array.from(a.reps.entries())
                    .sort((x, y) => y[1] - x[1])
                    .map(([id, n]) => (
                      <span key={id} className="inline-flex items-center gap-1">
                        <RepChip rep={reps.get(id)} small /> <N value={n} className="text-gray-400 text-[12px]" />
                      </span>
                    ))}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function QualityView({ rows, reps, onOpen }: { rows: CustomerRow[]; reps: Map<string, CustomersRep>; onOpen: (id: string) => void }) {
  const lists = [
    { title: "📵 من غير موبايل", rows: rows.filter((r) => !r.mobile) },
    { title: "🏠 من غير عنوان", rows: rows.filter((r) => !hasAddress(r)) },
    { title: "📍 من غير منطقة", rows: rows.filter((r) => !r.areaKey) },
    { title: "🔀 بيتخدم من أكتر من مندوب", rows: rows.filter((r) => r.reps.length > 1), multi: true },
  ];
  return (
    <div className="h-full min-h-0 grid grid-cols-4 gap-3 overflow-x-auto" style={{ minWidth: 1100 }}>
      {lists.map((l) => (
        <div key={l.title} className="min-h-0 flex flex-col rounded-2xl border border-cardBorder bg-card/90 overflow-hidden">
          <p className="shrink-0 px-3 py-2 border-b border-cardBorder text-[17px] font-extrabold text-white">
            {l.title} <span className="text-gray-400 text-[15px]">(<N value={l.rows.length} />)</span>
          </p>
          <div className="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-1">
            {l.rows.length === 0 && <p className="text-center text-statusGreen py-8">كله تمام ✅</p>}
            {l.rows.map((r) => (
              <button key={r.id} type="button" onClick={() => onOpen(r.id)} className="text-start rounded-lg px-2 py-1 hover:bg-white/5 border border-transparent hover:border-cardBorder">
                <p className="text-[15px] font-semibold text-gray-100 truncate">{r.name}</p>
                <div className="flex flex-wrap items-center gap-1 text-[12px] text-gray-500">
                  {l.multi ? r.reps.map((id) => <RepChip key={id} rep={reps.get(id)} small />) : <RepChip rep={r.repId ? reps.get(r.repId) : undefined} small />}
                  {r.area && <span>· {r.area}</span>}
                </div>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ===== التنقل جوه الصفحة (والرابط بيتحدث عشان الريفرش يرجع لنفس المكان) =====
// Navigation inside the page (the URL is updated so a refresh returns to the same place):
//   (لا حاجة) = الخطوط · ?route=karim = صفحة خط · ?route=karim&view=areas|insights · ?view=all|areas|quality|insights|misfits
//   &area=<key> &status=<status> &customer=<id>
type GlobalView = "all" | "areas" | "quality" | "insights" | "misfits" | "distributors" | "review" | "basket" | "newcustomers" | "changes";
// newcustomers = 🆕 العملاء الجدد من التطبيق (مستني / تمام / مرفوض + العمولة) - new customers from the app (approval + commission)
// review = مراجعة وتصحيح، basket = السلة، print = تقرير الخط للطباعة - review, basket, print
type RouteView = "areas" | "insights" | "review" | "basket" | "print";
// seg = جملة / قطاعي جوه صفحة الخط (null = الكل) - wholesale / retail inside a route page (null = both)
// rf = فلتر الخط في صفحات المراجعة والسلة اللي لكل الخطوط - the route filter on the all-routes review / basket pages
// kpi / box = تفصيل مؤشر بالخط (?kpi=new) والخط اللي اتختار (&box=karim | factory | dist | multi)
// kpi / box = a KPI broken down by route (?kpi=new) and the chosen box (&box=karim | factory | dist | multi)
type Nav = {
  route: string | null; view: GlobalView | RouteView | null; area: string | null; status: Status | null; customer: string | null;
  seg: SegKey | null; rf: string | null; kpi: KpiId | null; box: string | null;
  list: ListKpi | null; // صفحة الخط: قايمة عملاء كارت مؤشر - a route page: a KPI card's customer list
};
const EMPTY_NAV: Nav = { route: null, view: null, area: null, status: null, customer: null, seg: null, rf: null, kpi: null, box: null, list: null };
const GLOBAL_VIEWS = new Set(["all", "areas", "quality", "insights", "misfits", "distributors", "review", "basket", "newcustomers", "changes"]);
const ROUTE_VIEWS = new Set(["areas", "insights", "review", "basket", "print"]);
const STATUSES = new Set(["active", "notActive", "inactive", "new", "debt", "lost", "month"]);

function readNav(): Nav {
  const p = new URLSearchParams(window.location.search);
  const route = p.get("route");
  // "quality" القديمة جوه الخط = "review" - the old in-route "quality" = "review"
  const view = route && p.get("view") === "quality" ? "review" : p.get("view");
  const status = p.get("status");
  return {
    route,
    view: view && (route ? ROUTE_VIEWS : GLOBAL_VIEWS).has(view) ? (view as Nav["view"]) : null,
    area: p.get("area"),
    status: status && STATUSES.has(status) ? (status as Status) : null,
    customer: p.get("customer"),
    seg: p.get("seg") === "wholesale" || p.get("seg") === "retail" ? (p.get("seg") as SegKey) : null,
    rf: p.get("rf"),
    kpi: KPI_IDS.has(p.get("kpi") ?? "") ? (p.get("kpi") as KpiId) : null,
    box: p.get("kpi") ? p.get("box") : null,
    list: route && LIST_KPIS.has(p.get("list") ?? "") ? (p.get("list") as ListKpi) : null,
  };
}

function navUrl(nav: Nav): string {
  const p = new URLSearchParams();
  if (nav.route) p.set("route", nav.route);
  if (nav.seg) p.set("seg", nav.seg);
  if (nav.rf) p.set("rf", nav.rf);
  if (nav.kpi) p.set("kpi", nav.kpi);
  if (nav.kpi && nav.box) p.set("box", nav.box);
  if (nav.view) p.set("view", nav.view);
  if (nav.route && nav.list) p.set("list", nav.list);
  if (nav.area !== null) p.set("area", nav.area);
  if (nav.status) p.set("status", nav.status);
  if (nav.customer) p.set("customer", nav.customer);
  // ?month= مشترك مع باقي الصفحات وبيتكتب في اللينك على طول - shared ?month= stays in the URL
  const month = new URLSearchParams(window.location.search).get("month");
  if (month) p.set("month", month);
  const q = p.toString();
  return `${window.location.pathname}${q ? `?${q}` : ""}`;
}


function statusTest(status: Status | null, inactiveDays: number): ((r: CustomerRow) => boolean) | null {
  if (!status) return null;
  if (status === "lost") return (r) => isLost(r, inactiveDays);
  if (status === "month") return (r) => r.activeMonth;
  return STATUS.find((x) => x.id === status)?.test ?? null;
}

function useFiltered(rows: CustomerRow[], area: string | null, status: Status | null, query: string, sort: Sort, inactiveDays: number) {
  return useMemo(() => {
    const q = normalizeArabic(query);
    const qDigits = query.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "");
    const test = statusTest(status, inactiveDays);
    const out = rows.filter((r) => {
      if (area !== null && r.areaKey !== area) return false;
      if (test && !test(r)) return false;
      if (q) {
        const inName = normalizeArabic(r.name).includes(q);
        const inMobile = qDigits.length >= 3 && (r.mobile ?? "").replace(/\D/g, "").includes(qDigits);
        if (!inName && !inMobile) return false;
      }
      return true;
    });
    return sortRows(out, sort);
  }, [rows, area, status, query, sort, inactiveDays]);
}

function kpisOf(rows: CustomerRow[]) {
  return {
    total: rows.length,
    activeMonth: rows.filter((r) => r.activeMonth).length,
    isNew: rows.filter((r) => r.isNew).length,
    notActive: rows.filter((r) => r.activity === "notActive").length,
    inactive: rows.filter((r) => r.inactive).length,
    debt: rows.reduce((t, r) => t + r.debt, 0),
    debtors: rows.filter((r) => r.debt > 0.5).length,
    packets: rows.reduce((t, r) => t + r.month.packets, 0),
    lastPackets: rows.reduce((t, r) => t + r.lastMonth.packets, 0),
  };
}

// ===== تفصيل كل مؤشر بالخط: كروت المؤشرات ← صناديق لكل خط ← الجدول - every KPI broken down by route: KPI → boxes → table =====
type KpiId = "total" | "month" | "new" | "notActive" | "inactive" | "debt" | "packets" | "review" | "basket";
const KPI_IDS = new Set(["total", "month", "new", "notActive", "inactive", "debt", "packets", "review", "basket"]);
// كروت المؤشرات اللي بتفتح قايمة في صفحة الخط، والترتيب الأول لكل واحدة - the KPI cards that open a list on a route page, with their first sort
type ListKpi = Exclude<KpiId, "review" | "basket">;
const LIST_KPIS = new Set(["total", "month", "new", "notActive", "inactive", "debt", "packets"]);
const LIST_SORT: Record<ListKpi, { key: ListSort; desc: boolean }> = {
  total: { key: "packets", desc: true },
  month: { key: "packets", desc: true },
  new: { key: "last", desc: true },
  notActive: { key: "last", desc: false },
  inactive: { key: "last", desc: false },
  debt: { key: "debt", desc: true },
  packets: { key: "packets", desc: true },
};
// اسم القايمة في الطباعة واسم الملف - the list's name when printed, and in the file name
const LIST_PRINT: Record<ListKpi, { title: string; short: string }> = {
  total: { title: "كل العملاء", short: "الكل" },
  month: { title: "عملاء اشتروا الشهر ده", short: "اشتروا-الشهر" },
  new: { title: "عملاء جداد الشهر ده", short: "جداد" },
  notActive: { title: "عملاء مش نشطين (31–60 يوم)", short: "مش-نشطين" },
  inactive: { title: "عملاء متوقفين 60+ يوم / مشتراش", short: "متوقفين" },
  debt: { title: "عملاء عليهم مديونية", short: "مديونية" },
  packets: { title: "عملاء اشتروا باكت الشهر", short: "باكت-الشهر" },
};
type KpiDef = {
  label: string;
  color: string;
  money?: boolean;
  test: (r: CustomerRow) => boolean; // مين بيتعد - who counts
  value: (rows: CustomerRow[]) => number; // رقم الصندوق - the box number
  secondary: (rows: CustomerRow[]) => string; // الرقم الصغير - the small number
};
const sumOf = (rows: CustomerRow[], pick: (r: CustomerRow) => number) => rows.reduce((t, r) => t + pick(r), 0);
const fmtN = (n: number) => formatNumber(Math.round(n));
function kpiDefs(): Record<Exclude<KpiId, "review" | "basket">, KpiDef> {
  return {
    total: { label: "👥 إجمالي العملاء", color: "text-white", test: () => true, value: (r) => r.length, secondary: (r) => `${fmtN(sumOf(r, (x) => x.month.packets))} باكت الشهر` },
    month: {
      label: "🟢 اشتروا الشهر ده", color: "text-statusGreen", test: (r) => r.activeMonth,
      value: (r) => r.filter((x) => x.activeMonth).length,
      secondary: (r) => `${fmtN(sumOf(r.filter((x) => x.activeMonth), (x) => x.month.amount))} ج.م`,
    },
    new: {
      label: "✨ جداد الشهر ده", color: "text-sky-300", test: (r) => r.isNew,
      value: (r) => r.filter((x) => x.isNew).length,
      secondary: (r) => `${fmtN(sumOf(r.filter((x) => x.isNew), (x) => x.month.packets))} باكت الشهر`,
    },
    notActive: {
      label: "🟡 مش نشطين (31–60 يوم)", color: "text-statusAmber", test: (r) => r.activity === "notActive",
      value: (r) => r.filter((x) => x.activity === "notActive").length,
      secondary: (r) => `مديونية ${fmtN(sumOf(r.filter((x) => x.activity === "notActive"), (x) => x.debt))} ج.م`,
    },
    inactive: {
      label: "🔴 متوقفين (+60 يوم / مشتراش)", color: "text-statusRed", test: (r) => r.inactive,
      value: (r) => r.filter((x) => x.inactive).length,
      secondary: (r) => `مديونية ${fmtN(sumOf(r.filter((x) => x.inactive), (x) => x.debt))} ج.م`,
    },
    debt: {
      label: "💰 إجمالي المديونية", color: "text-brandOrange", money: true, test: (r) => r.debt > 0.5,
      value: (r) => sumOf(r, (x) => x.debt),
      secondary: (r) => `عند ${fmtN(r.filter((x) => x.debt > 0.5).length)} عميل`,
    },
    packets: {
      label: "📦 باكت الشهر", color: "text-brandYellow", test: (r) => r.month.packets !== 0,
      value: (r) => sumOf(r, (x) => x.month.packets),
      secondary: (r) => `${fmtN(sumOf(r, (x) => x.month.amount))} ج.م`,
    },
  };
}
const REVIEW_LABEL = "🛠️ مراجعة وتصحيح";
const BASKET_LABEL = "🛠️ المراجعة";
const FACTORY_LABEL = "🏭 عملاء المصنع";
const OTHER_LABEL = `📦 ${FACTORY_SPLIT_LABEL.other}`; // عملاء خطوط اشتروا من المصنع مش من عربية - route customers who bought from the factory, not a van

// صندوق في صف التفصيل: رأسه (الخط أو المصنع أو الموزعين)، الرقم، رقم صغير، وشريط نصيبه من الإجمالي
// A breakdown box: its head (the route, the factory or the distributors), the number, a small number and a share bar
function BreakdownBox({ head, color, value, money = false, valueClass, secondary, share, small = false, onClick }: {
  head: ReactNode; color: string; value: number; money?: boolean; valueClass: string; secondary?: string; share: number | null; small?: boolean; onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group min-w-0 text-start rounded-3xl border-2 flex flex-col gap-2 overflow-hidden transition-transform hover:-translate-y-0.5 ${small ? "p-3" : "p-4"}`}
      style={{ borderColor: `${color}99`, background: `radial-gradient(circle at 50% -10%, ${color}38, transparent 60%), #141A2A`, boxShadow: `0 0 24px ${color}26` }}
    >
      <div className="min-h-0 flex items-center gap-2 min-w-0">{head}</div>
      <p className="leading-[1.15] whitespace-nowrap">
        {money ? (
          <Money value={value} className={`${small ? "text-[28px]" : "text-[40px] max-[1599px]:text-[32px]"} font-extrabold ${valueClass}`} />
        ) : (
          <N value={value} className={`${small ? "text-[28px]" : "text-[44px] max-[1599px]:text-[34px]"} font-extrabold ${valueClass}`} />
        )}
      </p>
      {secondary && <p className="text-[14px] max-[1599px]:text-[13px] text-gray-400 font-bold truncate">{secondary}</p>}
      {share !== null && (
        <div className="flex items-center gap-2">
          <div className="flex-1 h-2 rounded-full bg-background overflow-hidden">
            <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, share))}%`, background: color }} />
          </div>
          <span className="shrink-0 text-[12px] font-bold text-gray-400 font-numbers">{Math.round(share)}%</span>
        </div>
      )}
      <span className="text-[13px] font-bold opacity-70 group-hover:opacity-100" style={{ color }}>
        اعرض العملاء ←
      </span>
    </button>
  );
}

// مسار الصفحة "العملاء › جداد الشهر ده › خط 1" وكل خطوة بترجع - the breadcrumb; every step goes back
function Breadcrumb({ items }: { items: { label: string; onClick?: () => void }[] }) {
  return (
    <nav aria-label="المسار" className="flex flex-wrap items-center gap-1.5 text-[20px] font-extrabold">
      {items.map((it, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && <span className="text-gray-600">›</span>}
          {it.onClick ? (
            <button type="button" onClick={it.onClick} className="text-gray-400 hover:text-white hover:underline">
              {it.label}
            </button>
          ) : (
            <span className="text-white">{it.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

// صف كروت المؤشرات (الضغط بيفلتر، والضغط تاني بيلغي) - the KPI cards row (a click filters, again clears)
// split = سطر صغير "مناديب X · موزعين Y" تحت كل رقم - a small "reps X · distributors Y" line under each number
// onKpi = الضغط بيفتح تفصيل المؤشر بالخط (الصفحة الرئيسية)؛ من غيره الضغط بيفلتر القايمة (جوه الخط)
// onKpi = a click opens the KPI broken down by route (the landing); without it a click filters the list (inside a route)
function KpiRow({ rows, status, onStatus, split = false, onKpi, activeKpi, sales }: {
  sales?: MonthSales; // الصفحة الرئيسية: باكت الشهر من كل الفواتير (المناديب + المصنع) - the landing: packets from every invoice
  rows: CustomerRow[]; inactiveDays?: number; status: Status | null; onStatus: (s: Status | null) => void; split?: boolean; onKpi?: (k: KpiId) => void;
  activeKpi?: KpiId | null; // صفحة الخط: الكارت اللي قايمته مفتوحة - a route page: the card whose list is open
}) {
  const on = (id: KpiId, st: Status | null) => (activeKpi !== undefined ? activeKpi === id : st !== null && status === st);
  const k = kpisOf(rows);
  const toggleRaw = (s: Status) => onStatus(status === s ? null : s);
  const STATUS_KPI: Partial<Record<Status, KpiId>> = { month: "month", new: "new", notActive: "notActive", inactive: "inactive", debt: "debt" };
  const toggle = (s: Status) => (onKpi ? onKpi(STATUS_KPI[s] ?? "total") : toggleRaw(s));
  const parts = split ? { reps: kpisOf(rows.filter((r) => !r.isDistributor)), dist: kpisOf(rows.filter((r) => r.isDistributor)) } : null;
  const note = (pick: (x: ReturnType<typeof kpisOf>) => number) =>
    parts ? `مناديب ${formatNumber(Math.round(pick(parts.reps)))} · موزعين ${formatNumber(Math.round(pick(parts.dist)))}` : undefined;
  return (
    // 7 كروت في صف واحد دايما، بعرض متساوي - 7 cards always in one row, equal widths
    <div className="shrink-0 grid gap-3 max-[1599px]:gap-2 grid-cols-7">
      <Kpi label="👥 إجمالي العملاء" value={k.total} note={note((x) => x.total)} rep={null} selected={on("total", null)} onClick={() => (onKpi ? onKpi("total") : onStatus(null))} />
      <Kpi label="🟢 اشتروا الشهر ده" value={k.activeMonth} note={note((x) => x.activeMonth)} color="text-statusGreen" rep={null} selected={on("month", "month")} onClick={() => toggle("month")} />
      <Kpi label="✨ جداد الشهر ده" value={k.isNew} note={note((x) => x.isNew)} color="text-sky-300" rep={null} selected={on("new", "new")} onClick={() => toggle("new")} />
      <Kpi label="🟡 مش نشطين (31–60 يوم)" value={k.notActive} note={note((x) => x.notActive)} color="text-statusAmber" rep={null} selected={on("notActive", "notActive")} onClick={() => toggle("notActive")} />
      <Kpi label="🔴 متوقفين (+60 يوم / مشتراش)" value={k.inactive} note={note((x) => x.inactive)} color="text-statusRed" rep={null} selected={on("inactive", "inactive")} onClick={() => toggle("inactive")} />
      <Kpi label="💰 إجمالي المديونية" value={k.debt} sub={`عند ${k.debtors} عميل`} subOptional note={note((x) => x.debt)} color="text-brandOrange" money rep={null} selected={on("debt", "debt")} onClick={() => toggle("debt")} />
      {/* باكت الشهر لكل العملاء (أو الخط)، ومقارنة بالشهر اللي فات كله - this month's packets (all or the route) vs all of last month */}
      <Kpi
        label="📦 باكت الشهر"
        value={sales?.total ?? k.packets}
        sub={`الشهر اللي فات ${formatNumber(sales?.lastTotal ?? k.lastPackets)}`}
        note={sales ? `مناديب ${formatNumber(sales.reps)} · مصنع ${formatNumber(sales.factory.total)}` : note((x) => x.packets)}
        color="text-brandYellow"
        rep={null}
        selected={activeKpi !== undefined ? activeKpi === "packets" : !onKpi && status === "month"}
        onClick={() => (onKpi ? onKpi("packets") : toggleRaw("month"))}
      />
    </div>
  );
}

// ===== جملة / قطاعي في صفحة الخط - wholesale / retail on a route page =====
// كارت تاب (جملة / قطاعي / الكل) بأرقامه - a tab card (wholesale / retail / all) with its numbers
function SegCard({ title, color, rows, selected, onClick, inactiveDays }: {
  title: string; color: string; rows: CustomerRow[]; selected: boolean; onClick: () => void; inactiveDays: number;
}) {
  const st = segStat(rows, inactiveDays);
  const inv3 = rows.reduce((t, r) => t + r.three.invoices, 0);
  const avg = inv3 > 0 ? st.threeAmount / inv3 : 0;
  const areas = new Set(rows.filter((r) => r.areaKey).map((r) => r.areaKey)).size;
  const cell = (label: string, value: React.ReactNode) => (
    <div className="min-w-0">
      <p className="text-[12px] text-gray-400 truncate">{label}</p>
      <div className="leading-[1.3]">{value}</div>
    </div>
  );
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className="min-w-0 text-start rounded-2xl border-2 px-4 py-2.5 transition-colors"
      style={
        selected
          ? { borderColor: color, background: `${color}22`, boxShadow: `0 0 20px ${color}44` }
          : { borderColor: `${color}44`, background: "rgba(20,26,42,0.9)" }
      }
    >
      <p className="text-[20px] font-extrabold leading-[1.5]" style={{ color }}>
        {title} <span className="text-[14px] text-gray-400 font-bold">({formatNumber(st.customers)} عميل)</span>
      </p>
      {/* 8 أرقام في صفين: نشطين، مش نشطين، متوقفين، باكت، مبلغ، متوسط الفاتورة، المديونية، مناطق - 8 numbers in two rows */}
      <div className="grid grid-cols-4 gap-x-3 gap-y-1">
        {cell("🟢 نشطين", <N value={st.active} className="text-[18px] font-extrabold text-statusGreen" />)}
        {cell("🟡 مش نشطين", <N value={rows.filter((r) => r.activity === "notActive").length} className="text-[18px] font-extrabold text-statusAmber" />)}
        {cell("🔴 متوقفين", <N value={rows.filter((r) => r.activity === "stopped").length} className="text-[18px] font-extrabold text-statusRed" />)}
        {cell("باكت الشهر", <N value={st.month} className="text-[18px] font-extrabold text-brandYellow" />)}
        {cell("مبلغ الشهر", <N value={st.amount} className="text-[18px] font-extrabold text-white" />)}
        {cell("متوسط الفاتورة", <N value={avg} className="text-[18px] font-extrabold text-gray-200" />)}
        {cell("المديونية", <N value={st.debt} className="text-[18px] font-extrabold text-brandOrange" />)}
        {cell("مناطق", <N value={areas} className="text-[18px] font-extrabold text-gray-200" />)}
      </div>
    </button>
  );
}

// ===== الموزعين - distributors =====
const DIST_COLOR = dashboardConfig.customers.distributorColor;

// صفحة الموزعين: كارت كبير لكل موزع، الأكبر الأول - the distributors page: a big card each, biggest first
function DistributorsView({ rows, products, inactiveDays, onOpen }: { rows: CustomerRow[]; products: string[]; inactiveDays: number; onOpen: (id: string) => void }) {
  const sorted = rows.slice().sort((a, b) => b.three.packets - a.three.packets || b.all.packets - a.all.packets);
  return (
    <div className="h-full min-h-0 overflow-y-auto">
      {sorted.length === 0 && <p className="text-center text-gray-500 py-10">مفيش موزعين — ضيفهم في customers.distributors</p>}
      <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(420px,1fr))]">
        {sorted.map((d) => {
          const rc = recency(d.daysSince, inactiveDays);
          return (
            <div
              key={d.id}
              role="button"
              tabIndex={0}
              onClick={() => onOpen(d.id)}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpen(d.id)}
              className="cursor-pointer rounded-3xl border-2 p-4 flex flex-col gap-3 hover:brightness-110 transition"
              style={{ borderColor: `${DIST_COLOR}77`, background: `radial-gradient(circle at 90% 0%, ${DIST_COLOR}2e, transparent 50%), #141A2A`, boxShadow: `0 0 24px ${DIST_COLOR}22` }}
            >
              <div className="flex items-start gap-3 min-w-0">
                <span className="shrink-0 flex items-center justify-center rounded-2xl text-[30px]" style={{ width: 56, height: 56, background: `${DIST_COLOR}33` }} aria-hidden>
                  🚛
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-[26px] font-extrabold text-white leading-[1.4] truncate">{d.name}</p>
                  <p className="flex flex-wrap items-center gap-3 text-[14px] text-gray-400">
                    {d.mobile ? (
                      <a href={`tel:${d.mobile.replace(/[^\d+]/g, "")}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-1 text-gray-200 hover:underline">
                        <Phone size={13} /> <span dir="ltr" className="font-numbers">{d.mobile}</span>
                      </a>
                    ) : (
                      <span className="text-statusRed">📵 مفيش موبايل</span>
                    )}
                    <span>
                      <MapPin size={13} className="inline me-0.5" />
                      {d.area ?? "—"}
                    </span>
                  </p>
                </div>
                <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[13px] font-bold ${rc.cls}`}>آخر طلب {rc.text}</span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {[
                  { label: "باكت الشهر", node: <N value={d.month.packets} className="text-[24px] font-extrabold text-brandYellow" /> },
                  { label: "مبلغ الشهر", node: <N value={d.month.amount} className="text-[24px] font-extrabold text-white" /> },
                  { label: "طلبات الشهر / الكل", node: <span className="text-[24px] font-extrabold text-gray-100"><N value={d.month.invoices} /> <span className="text-[15px] text-gray-500">/ <N value={d.all.invoices} /></span></span> },
                  { label: "المديونية", node: <N value={d.debt} className={`text-[24px] font-extrabold ${d.debt > 0.5 ? "text-brandOrange" : "text-statusGreen"}`} /> },
                ].map((x) => (
                  <div key={x.label} className="rounded-xl border border-white/[0.07] bg-background/50 px-2.5 py-1.5 min-w-0">
                    <p className="text-[12px] text-gray-400 whitespace-nowrap">{x.label}</p>
                    <div className="leading-[1.3]">{x.node}</div>
                  </div>
                ))}
              </div>
              {/* باكت الشهر لكل منتج - this month's packets per product */}
              <div className="flex flex-wrap gap-1.5">
                {products.map((label, i) => (
                  <span key={label} className="flex-1 min-w-[70px] text-center rounded-lg border border-cardBorder bg-background/70 px-2 text-[14px] leading-[1.8]">
                    <span className="text-gray-400 font-semibold">{label}</span>{" "}
                    <N value={d.monthProducts[i] ?? 0} className={(d.monthProducts[i] ?? 0) > 0 ? "text-brandYellow font-bold" : "text-gray-600"} />
                  </span>
                ))}
              </div>
              <p className="text-[12px] text-gray-500">
                آخر 3 شهور <N value={d.three.packets} className="text-gray-300 font-bold" /> باكت · من الأول <N value={d.all.packets} className="text-gray-300 font-bold" /> باكت · آخر طلب {fmtDate(d.lastDate)}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BackButton({ onClick, label = "رجوع" }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-xl border border-cardBorder bg-card text-gray-300 hover:text-white hover:bg-cardBorder text-[14px] font-bold"
    >
      <ArrowRight size={16} /> {label}
    </button>
  );
}

function SearchSort({ query, setQuery, sort, setSort }: { query: string; setQuery: (q: string) => void; sort: Sort; setSort: (s: Sort) => void }) {
  return (
    <>
      <div className="relative shrink-0">
        <Search size={15} className="absolute top-1/2 -translate-y-1/2 start-2.5 text-gray-500" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="بحث بالاسم أو الموبايل"
          className="w-[210px] ps-8 pe-2 py-1 rounded-xl border border-cardBorder bg-card text-[14px] text-white placeholder:text-gray-500 outline-none focus:border-brandOrange"
        />
      </div>
      <select
        value={sort}
        onChange={(e) => setSort(e.target.value as Sort)}
        className="shrink-0 py-1 px-2 rounded-xl border border-cardBorder bg-card text-[14px] text-gray-200 outline-none focus:border-brandOrange"
        aria-label="الترتيب"
      >
        {SORTS.map((x) => (
          <option key={x.id} value={x.id}>
            {x.label}
          </option>
        ))}
      </select>
    </>
  );
}

// العملاء متجمعين بالمنطقة، 3–4 كروت في الصف - customers grouped by area, 3–4 cards per row
function AreaGroups({ rows, notes, inactiveDays, color, onOpen, selected, moveLabel }: {
  rows: CustomerRow[]; notes: Record<string, CustomerNote>; inactiveDays: number; color: string; onOpen: (id: string) => void;
  selected?: Set<string>; // وضع التحديد - selection mode
  moveLabel?: (key: string) => string;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, { label: string; rows: CustomerRow[] }>();
    for (const row of rows) {
      const g = map.get(row.areaKey) ?? { label: row.area ?? "بدون منطقة", rows: [] };
      g.rows.push(row);
      map.set(row.areaKey, g);
    }
    return Array.from(map.entries())
      .sort(([ka, a], [kb, b]) => (ka === "" ? 1 : kb === "" ? -1 : b.rows.length - a.rows.length || byText(a.label, b.label)))
      .map(([, g]) => g);
  }, [rows]);
  return (
    <div className="h-full min-h-0 overflow-y-auto rounded-2xl border border-cardBorder bg-card/90 p-3 flex flex-col gap-3" style={{ borderTopWidth: 4, borderTopColor: color }}>
      {rows.length === 0 && <p className="text-center text-gray-500 py-10">مفيش عملاء</p>}
      {groups.map((g) => (
        <div key={g.label} className="flex flex-col gap-1.5">
          <p className="sticky top-0 z-[1] bg-card/95 backdrop-blur text-[15px] font-bold text-gray-300 px-1 py-0.5 flex items-center gap-1">
            <MapPin size={14} style={{ color }} />
            {g.label}
            <span className="text-gray-500 font-semibold">({g.rows.length})</span>
          </p>
          <div className="grid gap-1.5 grid-cols-[repeat(auto-fill,minmax(330px,1fr))]">
            {g.rows.map((row) => (
              <CustomerCard key={row.id} row={row} note={notes[row.id]} inactiveDays={inactiveDays} onOpen={() => onOpen(row.id)} selected={selected ? selected.has(row.id) : undefined} moveLabel={moveLabel} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// لافتة الخط: "خط" صغيرة فوق والرقم كبير تحت، بلون الخط ونور حواليها (لو الاسم مش "خط N" بيتكتب كله)
// The route sign: "خط" small on top and the number big below, in the route color with a glow (any other name is shown whole)
function RouteSign({ name, color, small = false }: { name: string; color: string; small?: boolean }) {
  const m = /^\s*خط\s*(.+?)\s*$/.exec(name);
  return (
    <div
      className={`shrink-0 flex flex-col items-center justify-center rounded-2xl border-2 ${small ? "px-3 py-1 min-w-[64px]" : "px-4 py-1.5 min-w-[78px]"}`}
      style={{ borderColor: color, background: `linear-gradient(180deg, ${color}55, ${color}22)`, boxShadow: `0 0 22px ${color}66, inset 0 0 12px ${color}33` }}
    >
      {m ? (
        <>
          <span className={`${small ? "text-[12px]" : "text-[14px]"} font-extrabold text-white/90 leading-none`}>خط</span>
          <span className={`${small ? "text-[36px]" : "text-[48px]"} font-black text-white leading-[1.05] font-numbers`} style={{ textShadow: `0 0 12px ${color}` }}>
            {m[1]}
          </span>
        </>
      ) : (
        <span className={`${small ? "text-[20px]" : "text-[26px]"} font-black text-white leading-[1.3] whitespace-nowrap`}>{name}</span>
      )}
    </div>
  );
}
const vanNumber = (van: string) => /\d+/.exec(van)?.[0] ?? "";

// كارت خط: الخط هو العنوان الكبير ("خط 1" بلونه)، وتحته المندوب بصورته وعربيته. بعدين 3×2 أرقام، وسطر المناطق، و"افتح الخط".
// شاشة واسعة (4 في صف): العنوان فوق والمندوب تحته. أقل من 1600 (2×2): العنوان والمندوب في سطر واحد عشان الكارت يكفي
// A route card: the route is the big title ("خط 1" in its color), the rep with photo and van under it; then a 3×2
// stats grid, the areas line and "افتح الخط". Wide (4 in a row): title above the rep. Under 1600 (2×2): one row
function RouteCard({ name, rep, rows, month, onOpen, presence, arrived = false, reviewPct }: {
  month: number; // باكت عربية المندوب الشهر ده (زي صفحة المناديب) - his van's packets this month (as on the reps page)
  name: string; rep: CustomersRep; rows: CustomerRow[]; onOpen: () => void; presence?: RepPresence; arrived?: boolean;
  reviewPct?: number; // تقدم مراجعة الخط (customers.showReview) - the route's review progress
}) {
  // بصم النهارده = العربية ماشية ومنورة (وأول ما يبصم والصفحة مفتوحة: فلاش الفوانيس الأول)، من غير أي كلام
  // Punched today = the van drives with its lights on (a headlight flash first if it arrives while open), no text
  const driving = !!presence?.present && !arrived;
  const k = kpisOf(rows);
  const areas = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    for (const r of rows) {
      if (!r.areaKey) continue;
      const a = map.get(r.areaKey) ?? { label: r.area ?? r.areaKey, count: 0 };
      a.count += 1;
      map.set(r.areaKey, a);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [rows]);
  const stats: { label: string; value: number; cls: string }[] = [
    { label: "👥 العملاء", value: k.total, cls: "text-white" },
    { label: "🟢 اشتروا الشهر", value: k.activeMonth, cls: "text-statusGreen" },
    { label: "🔴 متوقفين", value: k.inactive, cls: "text-statusRed" },
    { label: "✨ جداد الشهر", value: k.isNew, cls: "text-sky-300" },
    { label: "📦 باكت الشهر", value: month, cls: "text-brandYellow" },
    { label: "💰 المديونية", value: k.debt, cls: "text-brandOrange" },
  ];
  // أسامي المناطق في التلميح بس (السطر فيه العدد بس) - area names only on hover (the line shows just the count)
  const areasText = areas.map((a) => `${a.label} ${formatNumber(a.count)}`).join(" · ");
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group min-w-0 min-h-0 h-full text-start rounded-3xl border-2 overflow-hidden transition-transform hover:-translate-y-0.5 flex flex-col justify-between max-[1599px]:justify-start p-4 max-[1599px]:p-3 gap-3 max-[1599px]:gap-2"
      style={{
        borderColor: `${rep.color}99`,
        background: `radial-gradient(circle at 50% -10%, ${rep.color}40, transparent 55%), #141A2A`,
        boxShadow: `0 0 30px ${rep.color}33, inset 0 0 0 1px ${rep.color}22`,
      }}
    >
      {/* العنوان: لافتة الخط يمين، المندوب بصورته جنب اسمه، ورسمة العربية برقمها شمال
          The header: the route sign on the right, the rep photo next to his name, the van drawing with its number on the left */}
      {/* واسعة: اللافتة والعربية فوق والمندوب سطر لوحده تحتهم (عشان الاسم ميتقطعش). 2×2: الكل في سطر واحد
          Wide: the sign and the van on top, the rep on his own line below (so the name never truncates). 2×2: one row */}
      <div className="shrink-0 flex flex-wrap items-center gap-2.5 min-w-0">
        <span className="max-[1599px]:hidden">
          <RouteSign name={name} color={rep.color} />
        </span>
        <span className="hidden max-[1599px]:block">
          <RouteSign name={name} color={rep.color} small />
        </span>
        <div className="flex-1 min-w-0 flex items-center gap-2 min-[1600px]:order-3 min-[1600px]:basis-full min-[1600px]:rounded-xl min-[1600px]:border min-[1600px]:border-white/[0.07] min-[1600px]:bg-background/40 min-[1600px]:px-2.5 min-[1600px]:py-1.5">
          <RepAvatar id={rep.id} name={rep.name} color={rep.color} size={44} />
          <div className="min-w-0">
            <p className="text-[12px] text-gray-500 leading-[1.3]">المندوب</p>
            <p className="text-[18px] max-[1599px]:text-[15px] font-extrabold text-white leading-[1.35] truncate">{rep.name}</p>
          </div>
        </div>
        <span className="max-[1599px]:hidden min-[1600px]:order-2 min-[1600px]:ms-auto">
          <VanIllustration number={vanNumber(rep.van)} color={rep.color} title={rep.van} width={90} driving={driving} flash={arrived} />
        </span>
        <span className="hidden max-[1599px]:block">
          <VanIllustration number={vanNumber(rep.van)} color={rep.color} title={rep.van} width={72} driving={driving} flash={arrived} />
        </span>
      </div>

      {/* 3×2 أرقام: واسعة = ارتفاع ثابت والمسافات بتتوزع بالتساوي على الكارت، 2×2 = بتملا الباقي
          A 3×2 stats grid: wide = a fixed height with the card's spacing spread evenly; 2×2 = fills what is left */}
      <div className="shrink-0 h-[280px] max-[1599px]:h-auto max-[1599px]:flex-1 max-[1599px]:min-h-0 grid grid-cols-3 grid-rows-2 gap-2 max-[1599px]:gap-1.5">
        {stats.map((s) => (
          // واسعة: خانة في النص برقم كبير. 2×2: العنوان والرقم في سطر واحد عشان الخانة القصيرة متقطعش
          // Wide: a centered tile with a big number. 2×2: label and number on one line so the short cell never clips
          <div
            key={s.label}
            className="min-w-0 rounded-xl border border-white/[0.07] bg-background/50 px-2 py-1 flex flex-col items-center justify-center text-center gap-1 max-[1599px]:flex-row max-[1599px]:justify-between max-[1599px]:text-start max-[1599px]:gap-1.5"
          >
            <p className="min-w-0 text-[13px] max-[1599px]:text-[11px] text-gray-400 font-semibold max-w-full leading-[1.35] max-[1599px]:truncate">{s.label}</p>
            <N value={s.value} className={`text-[28px] max-[1599px]:text-[17px] font-extrabold leading-[1.15] ${s.cls}`} />
          </div>
        ))}
      </div>

      {/* المناطق في سطر واحد (بيتقطع بـ ...) - the areas on one line (ellipsis) */}
      <p className="shrink-0 text-[14px] max-[1599px]:text-[13px] text-gray-300 truncate leading-[1.6]" title={areasText}>
        📍 <span className="font-bold text-white">{formatNumber(areas.length)} منطقة</span>
        {reviewPct !== undefined && (
          <span
            className={`ms-2 rounded-full px-2 text-[12px] font-extrabold ${reviewPct >= 100 ? "bg-statusGreen/20 text-statusGreen" : "bg-statusAmber/15 text-statusAmber"}`}
            title="تقدم مراجعة وتصحيح الخط"
          >
            🛠️ {reviewPct}%
          </span>
        )}
      </p>
      <p className="shrink-0 text-center text-[14px] max-[1599px]:text-[13px] font-bold opacity-80 group-hover:opacity-100 leading-[1.4]" style={{ color: rep.color }}>
        افتح الخط ←
      </p>
    </button>
  );
}

// "⚠ عملاء مش متظبطين": من اشترى منهم وآخر شرا من كل مندوب، واقتراح الخط - the "not settled" customers: who they bought from,
// the last purchase per rep, and the suggested route (the rep with most purchases)
function MisfitsView({ rows, reps, routes, onOpen, moves }: {
  rows: CustomerRow[]; reps: Map<string, CustomersRep>; routes: Map<string, string>; onOpen: (id: string) => void; moves?: MoveApi;
}) {
  const sorted = useMemo(
    () => rows.slice().sort((a, b) => b.reps.length - a.reps.length || b.three.packets - a.three.packets || b.all.packets - a.all.packets || byText(a.name, b.name)),
    [rows]
  );
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (text: string, id: string) => {
    navigator.clipboard?.writeText(text).then(() => setCopied(id)).catch(() => {});
  };
  const th = "px-2 py-2 text-center font-semibold text-gray-400 whitespace-nowrap border-b border-cardBorder";
  const td = "px-2 border-b border-cardBorder/60 text-center";
  return (
    <div className="h-full min-h-0 flex flex-col rounded-2xl border border-statusAmber/40 bg-card/90 overflow-hidden">
      <p className="shrink-0 px-4 py-2 border-b border-cardBorder text-[14px] text-gray-400">
        العملاء دول مش ظاهرين جوه الخطوط لحد ما يبقى ليهم مندوب واحد.{" "}
        {moves?.enabled ? (
          <>«خليه عند خط X» بتنقله على طول وبشكل نهائي (Sales Team في ERPNext + بيتثبت على الخط ده في كل حتة).</>
        ) : (
          <>
            لتثبيت عميل على خط: انسخ السطر وحطه في <span dir="ltr" className="font-numbers text-gray-200">customers.repOverrides</span> في الكونفج.
          </>
        )}
      </p>
      <div className="flex-1 min-h-0 overflow-auto">
        <table data-m-cards className="w-full border-separate border-spacing-0 text-[14px] leading-[2.1]">
          <thead className="sticky top-0 z-10 bg-card">
            <tr>
              <th className={`${th} text-start ps-4`}>العميل</th>
              <th className={th}>المنطقة</th>
              <th className={th}>السبب</th>
              <th className={`${th} text-start`}>اشترى من (فواتير آخر 90 يوم / من الأول · آخر شرا)</th>
              <th className={th}>آخر شرا</th>
              <th className={th}>باكت 3 شهور</th>
              <th className={th}>الاقتراح</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const best = r.repHistory[0];
              const line = best ? `"${r.id}": "${best.id}",` : "";
              return (
                <tr key={r.id} className="hover:bg-white/5">
                  <td className="ps-4 pe-2 border-b border-cardBorder/60">
                    <button type="button" onClick={() => onOpen(r.id)} className="text-white font-semibold hover:underline text-start">
                      {r.name}
                    </button>
                  </td>
                  <td className={`${td} text-gray-300 whitespace-nowrap`}>{r.area ?? "—"}</td>
                  <td className={`${td} whitespace-nowrap`}>
                    {r.repId === null ? (
                      <span className="text-gray-300">🏭 عملاء المصنع</span>
                    ) : (
                      <span className="text-statusAmber font-bold">🔀 {r.reps.length} مناديب</span>
                    )}
                  </td>
                  <td className="px-2 border-b border-cardBorder/60">
                    {r.repHistory.length === 0 ? (
                      <span className="text-gray-500">بيشتري من المصنع على طول</span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5 py-1">
                        {r.repHistory.map((h) => (
                          <span key={h.id} className="inline-flex items-center gap-1 whitespace-nowrap">
                            <RepChip rep={reps.get(h.id)} small />
                            <span className="text-[12px] text-gray-400">
                              <span className="font-numbers text-gray-200">{h.invoices90}</span>/<span className="font-numbers">{h.invoicesAll}</span> · {fmtDate(h.last)}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className={`${td} font-numbers text-gray-300 whitespace-nowrap`}>{fmtDate(r.lastDate)}</td>
                  <td className={td}>
                    <N value={r.three.packets} className={r.three.packets ? "text-brandYellow font-bold" : "text-gray-600"} />
                  </td>
                  <td className={`${td} whitespace-nowrap`}>
                    {moves?.enabled && r.repHistory.some((h) => reps.has(h.id)) ? (
                      // "خليه عند خط X" بضغطة (مسودة لحد الرفع) - one click (a draft until the upload)
                      <div className="flex flex-wrap justify-center gap-1 py-1">
                        {r.repHistory.filter((h) => reps.has(h.id)).map((h) => (
                          <button
                            key={h.id}
                            type="button"
                            onClick={() => void moves.move([r.id], h.id)}
                            className="inline-flex items-center gap-1 rounded-full border px-2 text-[13px] font-bold text-gray-100 hover:bg-white/5 leading-[1.8]"
                            style={{ borderColor: `${reps.get(h.id)?.color ?? "#9CA3AF"}99` }}
                          >
                            <span className="inline-block w-2 h-2 rounded-full" style={{ background: reps.get(h.id)?.color }} />
                            خليه عند {routes.get(h.id) ?? reps.get(h.id)?.name}
                          </button>
                        ))}
                      </div>
                    ) : best ? (
                      <button
                        type="button"
                        onClick={() => copy(line, r.id)}
                        className="inline-flex items-center gap-1 rounded-full border border-cardBorder px-2 py-0.5 text-[13px] text-gray-200 hover:bg-white/5"
                        title={`انسخ: ${line}`}
                      >
                        ضمه لـ {routes.get(best.id) ?? ""} {reps.get(best.id)?.name ?? best.id} {copied === r.id ? "✓ اتنسخ" : "📋"}
                      </button>
                    ) : (
                      <span className="text-gray-500 text-[13px]">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const SEG_DETAILS_KEY = "elsafwa:customers-seg-details";
// زرار "🖨️ طباعة تقرير الخط" (الكود موجود، والزرار مستخبي لحد ما customers.showPrintButton = true)
// The route report print button (the code stays; the button is hidden until customers.showPrintButton = true)
const SHOW_PRINT = dashboardConfig.customers.showPrintButton;

const GLOBAL_TITLES: Record<GlobalView, string> = {
  all: "📋 كل العملاء",
  areas: "📍 المناطق",
  quality: "🧹 جودة البيانات",
  insights: "🧠 تحليل واقتراحات",
  misfits: "⚠ عملاء مش متظبطين",
  review: "🛠️ مراجعة وتصحيح — كل الخطوط",
  basket: "🛠️ المراجعة — كل الخطوط",
  distributors: "🚛 الموزعين",
  newcustomers: "🆕 العملاء الجدد",
  changes: "🔔 تغييرات العملاء",
};

// هيكل خفيف مكان الصفحة لحد ما بيانات العملاء توصل أول مرة (بعد كده بتيجي من الكاش على طول)
// A light skeleton until the customers data arrives the first time (afterwards it comes from the cache at once)
function CustomersSkeleton() {
  const bar = "rounded-2xl bg-white/[0.06] animate-pulse";
  return (
    <div className="absolute inset-0 p-4 flex flex-col gap-3" aria-label="جاري تحميل العملاء">
      <div className={`${bar} h-8 w-64`} />
      <div className="grid grid-cols-6 gap-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className={`${bar} h-[104px]`} />
        ))}
      </div>
      <div className="flex-1 min-h-0 flex gap-4">
        <div className="flex-1 grid grid-cols-4 max-[1599px]:grid-cols-2 gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className={`${bar} h-full rounded-3xl`} />
          ))}
        </div>
        <div className="w-[300px] max-[1599px]:w-[250px] flex flex-col gap-3">
          <div className={`${bar} flex-1`} />
          <div className={`${bar} h-36`} />
          <div className={`${bar} h-16`} />
        </div>
      </div>
      <p className="sr-only">جاري تحميل العملاء...</p>
    </div>
  );
}

export default function CustomersPage() {
  // 📱 موبايل / تابلت: الشريط اللي تحت + زرار الرجوع بيقفل الشيت - phone / tablet: the bottom bar + Back closes the sheet
  const fit = useViewportFit();
  const mobile = fit.mobile;
  const mobileNav = useRouteNav();
  useMobileBack(mobile);
  const access = useAccess();
  const shareHref = useShareHref(); // لينك مشاركة: الروابط تحت /link/<اللينك> - a share link: links under /link/<link>
  const [selectedMonth, setSelectedMonth] = useSelectedMonth();
  // داتا كل شهر في كاش SWR بمفتاح الشهر؛ وقت تغيير الشهر الداتا اللي قبلها بتفضل ظاهرة بشيمر لحد ما الجديدة توصل
  // Each month's data is cached in SWR keyed by month; on a switch the previous data stays on screen (shimmer) until it lands
  const { data, error, isLoading, isValidating, mutate } = useSWR<CustomersData>(`/api/customers?month=${selectedMonth}`, fetcher, {
    refreshInterval: REFRESH_MS,
    revalidateOnFocus: false,
    keepPreviousData: true,
    dedupingInterval: 60_000,
  });
  const monthLoading = !!data && data.month !== selectedMonth;
  // الشهر اللي قبله بيتجهز في الخلفية (التنقل للشهر اللي فات بيبقى فوري) - the previous month is prefetched (going back is instant)
  useEffect(() => {
    if (!data || data.month !== selectedMonth) return;
    const [y, m] = selectedMonth.split("-").map(Number);
    const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
    const t = setTimeout(() => void preload(`/api/customers?month=${prev}`, fetcher), 1500);
    return () => clearTimeout(t);
  }, [data, selectedMonth]);
  const [nav, setNav] = useState<Nav>(EMPTY_NAV);
  const newCustomers = usePendingNewCustomers();
  const changes = useCustomerChanges();
  const basketIdsRef = useRef<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("top");
  const [localNotes, setLocalNotes] = useState<Record<string, CustomerNote | null>>({});
  // حضور المناديب (لعربية كل خط) كل دقيقة والخطوط ظاهرة بس - rep attendance (each route's van), every minute on the landing only
  const { presence, arrived } = useRepAttendance(!!nav.route || !nav.view);

  // الرابط ← المكان، وزرار الرجوع في المتصفح - the URL → the place, and the browser back button
  // ?name= (من فاتورة): اسم العميل، للبحث لو مش في القايمة - the customer's name from an invoice, searched when he isn't in the list
  const [linkName, setLinkName] = useState("");
  useEffect(() => {
    setNav(readNav());
    setLinkName(new URLSearchParams(window.location.search).get("name") ?? "");
    const onPop = () => setNav(readNav());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const navRef = useRef(nav);
  navRef.current = nav;
  const go = useCallback((next: Partial<Nav>, opts: { replace?: boolean } = {}) => {
    const target: Nav = { ...EMPTY_NAV, ...next };
    forgetReturn(); // راح مكان تاني = مفيش رجوع للفاتورة - moved on = no way back to the invoice
    if (opts.replace) window.history.replaceState(null, "", navUrl(target));
    else window.history.pushState(null, "", navUrl(target));
    // البحث بيتمسح لما تروح صفحة تانية بس (مش مع شرايح المنطقة) - search clears only when moving to another page
    const was = navRef.current;
    if (target.route !== was.route || target.view !== was.view || target.kpi !== was.kpi || target.box !== was.box) setQuery("");
    setNav(target);
  }, []);
  const openCustomer = useCallback((id: string) => {
    const target = { ...readNav(), customer: id };
    window.history.pushState({ customer: true }, "", navUrl(target));
    setNav(target);
  }, []);
  // 🔎 من البحث: يروح لمكان العميل (خطه، أو «🛠️ المراجعة» لو هو فيها، أو الموزعين / عملاء المصنع) ويفتح تفاصيله
  // From the search: go where the customer is (his route, or the review if he is in it, or distributors / factory) and open him
  const jumpToCustomer = useCallback(
    (r: CustomerRow) => {
      const route = !r.isDistributor && !isMisfit(r) && r.repId ? r.repId : null;
      if (route) go({ route, view: basketIdsRef.current.has(r.id) ? "basket" : null });
      else go({ view: r.isDistributor ? "distributors" : "misfits" });
      openCustomer(r.id);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [go]
  );
  const closeCustomer = useCallback(() => {
    if ((window.history.state as { customer?: boolean } | null)?.customer) window.history.back();
    // جاي من فاتورة: الرجوع بيفتحها تاني - came from an invoice: going back reopens it
    else if (peekReturn() && peekReturn()?.customer === readNav().customer) window.history.back();
    else {
      const target = { ...readNav(), customer: null };
      window.history.replaceState(null, "", navUrl(target));
      setNav(target);
    }
  }, []);

  const reps = useMemo(() => new Map((data?.reps ?? []).map((r) => [r.id, r])), [data]);
  const routeNames = useMemo(() => new Map((data?.routes ?? []).map((r) => [r.repId, r.name])), [data]);
  const notes = useMemo(() => {
    const out: Record<string, CustomerNote> = { ...(data?.notes ?? {}) };
    for (const [id, n] of Object.entries(localNotes)) {
      if (n) out[id] = n;
      else delete out[id];
    }
    return out;
  }, [data, localNotes]);
  // السلة و"تمت المراجعة" (Postgres بتاعنا) - the basket and "reviewed" (our Postgres)
  const canEdit = useAllowed("customer_edit");
  const { data: basketRaw, mutate: mutateBasket } = useSWR<BasketData>("/api/customers/basket", fetcher, { refreshInterval: 60_000, revalidateOnFocus: false });
  // 🗑️ السلة بتتحسب من الداتا (lib/customer-basket.ts) + «↩ استرجاع» / «❌ للحذف» بالإيد - the basket is computed + manual marks
  // 🔒 مشاهدة بس: نفس البيانات والتعديل مقفول - view only: the same data with editing off
  const basketData = useMemo(() => (basketRaw && !canEdit ? { ...basketRaw, enabled: false } : basketRaw), [basketRaw, canEdit]);
  const marks = useMemo(() => new Map<string, BasketMark>((basketData?.states ?? []).map((x) => [x.id, x.state])), [basketData]);
  const heldTabs = useMemo(() => new Map((basketData?.states ?? []).filter((x) => x.state === "hold").map((x) => [x.id, x.tabs ?? []])), [basketData]);
  // ✓ تمام لكل مشكلة (الـ ✓ القديم على العميل كله مبقاش بيحل حاجة) - ✓ تمام per problem (the old whole-customer ✓ solves nothing now)
  const reviewed = useMemo(() => {
    const m: Acks = new Map();
    for (const a of basketData?.acks ?? []) {
      const was = m.get(a.id) ?? new Map<string, ReviewEntry>();
      was.set(a.problem, { id: a.id, by: a.by, at: a.at });
      m.set(a.id, was);
    }
    return m;
  }, [basketData]);
  // 🔀 النقل (مسودة rep مش من الشيت): بيتطبق على كل حاجة على طول، زي customers.repOverrides
  // Moves (a rep draft not from the sheet): applied everywhere at once, like customers.repOverrides
  const moveTo = useMemo(
    () => new Map((basketData?.drafts ?? []).filter((d) => d.fields.rep && !d.sheet?.includes("rep")).map((d) => [d.id, d.fields.rep!])),
    [basketData]
  );
  const baseById = useMemo(() => new Map((data?.customers ?? []).map((r) => [r.id, r])), [data]);
  const rawAll = useMemo(
    () =>
      (data?.customers ?? []).map((r) => {
        const to = moveTo.get(r.id);
        const from = to ? routeKeyOf(r) : "";
        return to && to !== from ? { ...moveRow(r, to), movedFrom: from } : r;
      }),
    [data, moveTo]
  );
  const rawById = useMemo(() => new Map(rawAll.map((r) => [r.id, r])), [rawAll]);
  // عميل الخط = موبايل + منطقة + عنوان (حتى لو مشتراش = متوقف)؛ الباقي في المراجعة (تاب لكل خانة ناقصة / هيتحذفوا)
  // A normal route customer = mobile + area + address and a purchase within stoppedDays; the rest are in the basket
  const stoppedDays = data?.stoppedDays ?? 60;
  const basketTabs = useMemo(() => {
    const m = new Map<string, BasketTab[]>();
    for (const r of rawAll) {
      const tabs = basketTabsOf(r, marks.get(r.id), stoppedDays, !r.isDistributor && !isMisfit(r) && !!r.repId, heldTabs.get(r.id));
      if (tabs.length) m.set(r.id, tabs);
    }
    return m;
  }, [rawAll, marks, stoppedDays, heldTabs]);
  const basketIds = useMemo(() => new Set(Array.from(basketTabs.keys())), [basketTabs]);
  basketIdsRef.current = basketIds;
  const basketRows = useMemo(() => rawAll.filter((r) => basketTabs.has(r.id)), [rawAll, basketTabs]);
  // الخط بتاع عميل السلة ("" = مش في خط: موزع / عملاء المصنع اللي اتعلّم عليهم «❌ للحذف») - a basket customer's route
  const basketRouteOf = useCallback((r: CustomerRow) => (!r.isDistributor && !isMisfit(r) && r.repId ? r.repId : ""), []);
  // 👥 أسماء متكررة = نفس الداتا مش الاسم بس: نفس الاسم (من غير " - <المنطقة>") + نفس المنطقة أو نفس الموبايل. نفس الاسم في منطقة
  // تانية وبموبايل تاني = محلين مختلفين (عمرهم ما بيظهروا). الربط بيتسلسل (أ = ب بالمنطقة، ب = ج بالموبايل ← مجموعة واحدة)
  // Repeated names = the same data, not just the name: the same name + the same area or the same mobile. The same name with a
  // different area AND a different mobile = different shops (never listed). Links chain (A~B by area, B~C by mobile → one group)
  const dupGroups = useMemo(() => {
    const byName = new Map<string, CustomerRow[]>();
    for (const r of rawAll) {
      if (r.isDistributor) continue;
      const k = normalizeArabic(r.name.replace(/\s+-\s+\S.*$/, ""));
      if (k) byName.set(k, [...(byName.get(k) ?? []), r]);
    }
    const mob = (r: CustomerRow) => (r.mobile ?? "").replace(/\D/g, "").slice(-10);
    const groups: CustomerRow[][] = [];
    for (const same of Array.from(byName.values())) {
      if (same.length < 2) continue;
      // اتحاد: كل اتنين بنفس المنطقة أو نفس الموبايل في مجموعة واحدة - union: any two with the same area or mobile join
      const parent = same.map((_, i) => i);
      const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      for (let i = 0; i < same.length; i++)
        for (let j = i + 1; j < same.length; j++) {
          const a = same[i];
          const b = same[j];
          if ((a.areaKey && a.areaKey === b.areaKey) || (mob(a).length >= 10 && mob(a) === mob(b))) parent[find(i)] = find(j);
        }
      const comp = new Map<number, CustomerRow[]>();
      same.forEach((r, i) => comp.set(find(i), [...(comp.get(find(i)) ?? []), r]));
      for (const g of Array.from(comp.values())) if (g.length > 1) groups.push(g);
    }
    const ok = new Set(basketData?.dupOk ?? []);
    // اللي اتقرر إنه محل مختلف أو للحذف بيطلع من المجموعة؛ المجموعة بتختفي لما يفضل فيها أقل من اتنين
    // A row decided as another shop or to delete leaves the group; the group disappears below two rows
    const out = new Set((basketData?.dupRows ?? []).filter((d) => d.decision === "distinct").map((d) => d.id));
    return groups
      .map((g) => g.filter((r) => !out.has(r.id) && marks.get(r.id) !== "delete"))
      .filter((g) => g.length > 1 && !ok.has(g.map((r) => r.id).sort().join("|")));
  }, [rawAll, basketData, marks]);
  const dupDecisions = useMemo(() => new Map((basketData?.dupRows ?? []).map((d) => [d.id, d.decision])), [basketData]);
  const dupsOf = useCallback((route: string | null) => dupGroups.filter((g) => route === null || g.some((r) => r.repId === route)), [dupGroups]);
  // اللي في السلة مستخبيين من الخطوط والمؤشرات والتحليل - customers in the basket are hidden from routes, KPIs and analysis
  const all = useMemo(() => rawAll.filter((r) => !basketIds.has(r.id)), [rawAll, basketIds]);
  const inactiveDays = data?.inactiveDays ?? 14;
  const misfits = useMemo(() => all.filter(isMisfit), [all]);
  const distributors = useMemo(() => all.filter((r) => r.isDistributor), [all]);
  const byRoute = useMemo(() => {
    const map = new Map<string, CustomerRow[]>();
    for (const r of all) {
      if (r.isDistributor || isMisfit(r) || !r.repId) continue;
      const arr = map.get(r.repId) ?? [];
      arr.push(r);
      map.set(r.repId, arr);
    }
    return map;
  }, [all]);

  const routeRep = nav.route ? reps.get(nav.route) ?? null : null;
  const routeRows = useMemo(() => (nav.route ? byRoute.get(nav.route) ?? [] : []), [byRoute, nav.route]);
  // التاب المختار (جملة / قطاعي / الكل) - the chosen tab (wholesale / retail / all)
  const segRows = useMemo(() => (nav.seg ? routeRows.filter((r) => r.segment === SEG_OF[nav.seg!]) : routeRows), [routeRows, nav.seg]);
  // صفحة المنطقة: منطقة واحدة (كل منطقة لوحدها، مفيش "مناطق صغيرة") - the area page: one area (every area on its own)
  const routeFiltered = useFiltered(segRows, nav.area, nav.status, query, sort, inactiveDays);
  // قايمة كارت المؤشر المفتوح - the open KPI card's list
  const listRows = useMemo(() => (nav.list ? segRows.filter(kpiDefs()[nav.list].test) : []), [segRows, nav.list]);
  const globalBase = nav.view === "misfits" ? misfits : all;
  const globalFiltered = useFiltered(globalBase, nav.area, nav.status, query, sort, inactiveDays);

  const insights = useMemo(() => {
    if (!data || nav.view !== "insights") return null;
    const routes = data.routes;
    return nav.route ? buildInsights(routeRows, all, nav.route, reps, inactiveDays, routes) : buildInsights(all, all, "all", reps, inactiveDays, routes);
  }, [data, nav.view, nav.route, routeRows, all, reps, inactiveDays]);

  // اقتراح ← المكان المناسب (خط، أو كل العملاء، أو المش متظبطين) - a suggestion → the right place
  const applyLink = useCallback(
    (link: InsightLink) => {
      if (link.rep === "all") go({ view: "all", area: link.area, status: link.status });
      else if (link.rep === NO_REP) go({ view: "misfits", area: link.area, status: link.status });
      else if (link.rep === DISTRIBUTORS) go({ view: "distributors" });
      else go({ route: link.rep, area: link.area, status: link.status, seg: link.seg ?? null });
    },
    [go]
  );
  // ===== السلة / المراجعة / القفل في ERPNext - basket / review / lock in ERPNext =====
  // "❌ اتنقل لـ «هيتحذفوا» · ↶ تراجع" (5 ثواني) - the undo toast (5 seconds)
  const [basketToast, setBasketToast] = useState<{ ids: string[]; at: number } | null>(null);
  useEffect(() => {
    if (!basketToast) return;
    const t = setTimeout(() => setBasketToast(null), 5000);
    return () => clearTimeout(t);
  }, [basketToast]);
  const [selectMode, setSelectMode] = useState(false);
  // "▾ التفاصيل" بتاعة الجملة / القطاعي (محفوظة في المتصفح، مقفولة أول مرة) - the segment details toggle (remembered, closed by default)
  const [segDetails, setSegDetails] = useState(false);
  useEffect(() => {
    try {
      setSegDetails(window.localStorage.getItem(SEG_DETAILS_KEY) === "1");
    } catch {}
  }, []);
  const toggleSegDetails = useCallback(
    () =>
      setSegDetails((was) => {
        try {
          window.localStorage.setItem(SEG_DETAILS_KEY, was ? "0" : "1");
        } catch {}
        return !was;
      }),
    []
  );
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => {
    setSelectMode(false);
    setPicked(new Set());
  }, [nav.route, nav.view]);
  // ===== "✓ اتسجل في السيستم": كل حركة بتتكتب في ERPNext على طول - every action is written to ERPNext at once =====
  const [syncToast, setSyncToast] = useState<{ tone: "ok" | "warn" | "err"; text: string; at: number } | null>(null);
  useEffect(() => {
    if (!syncToast) return;
    const t = setTimeout(() => setSyncToast(null), syncToast.tone === "err" ? 7000 : syncToast.tone === "warn" ? 4000 : 1800);
    return () => clearTimeout(t);
  }, [syncToast]);
  const showSync = useCallback(
    (sync: SyncSummary | undefined, more = 0) => {
      if (!sync) return setSyncToast({ tone: "ok", text: "✓ اتسجل", at: Date.now() });
      const left = more > 0 ? ` · فاضل ${formatNumber(more)}…` : "";
      if (sync.failed > 0)
        setSyncToast({ tone: "err", text: `⚠ متسجلش في ERPNext${sync.failed > 1 ? ` (${formatNumber(sync.failed)})` : ""}: ${sync.errors[0] ?? ""} — فاضل مستني وفيه «🔁 جرّب تاني»`, at: Date.now() });
      else if (sync.basket > 0 && sync.written + sync.matched === 0)
        setSyncToast({ tone: "warn", text: "❌ العميل في «هيتحذفوا» — اتحفظ عندنا بس، ومش بيتكتب في ERPNext لحد ما ترجّعه", at: Date.now() });
      else setSyncToast({ tone: "ok", text: `✓ اتسجل في السيستم${left}`, at: Date.now() });
    },
    []
  );
  // "✓ رجع لمنطقة X": عميل كان في السلة وبياناته كملت بعد تعديل من هنا - a basket customer completed by an edit here
  const lastBasketEdit = useRef(0);
  const prevBasket = useRef<Set<string> | null>(null);
  useEffect(() => {
    const prev = prevBasket.current;
    prevBasket.current = basketIds;
    if (!prev || Date.now() - lastBasketEdit.current > 60_000) return;
    const back = Array.from(prev).filter((id) => !basketIds.has(id) && marks.get(id) !== "keep" && rawById.get(id)?.repId);
    if (back.length === 0) return;
    const r = rawById.get(back[0])!;
    setSyncToast({ tone: "ok", text: back.length === 1 ? `✓ ${r.name} رجع لمنطقة ${r.area ?? "—"}` : `✓ ${formatNumber(back.length)} عميل رجعوا لمناطقهم`, at: Date.now() });
  }, [basketIds, marks, rawById]);
  type BasketOut = { error?: string; sync?: SyncSummary; removal?: { moved: number; pending: string[] }; stillMissing?: { id: string; name: string; text: string }[] } & Partial<BasketData>;
  const lastOut = useRef<BasketOut | null>(null); // آخر رد من السيرفر (عشان «↩ استرجاع») - the last server answer (for the restore)
  const applyOut = useCallback(
    (out: BasketOut) => {
      // كل اللي السيرفر رجّعه (السلة والقرارات كلها) - everything the server returned (basket and every decision)
      if (out.basket && out.reviewed) {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { error, sync, ...rest } = out;
        mutateBasket({ ...(rest as BasketData), enabled: true }, { revalidate: false });
      }
      else mutateBasket();
      // ERPNext اتغير: العملاء بيتحدثوا (السيرفر حدّث الكاش) - ERPNext changed: refresh the customers (the server patched its cache)
      if (out.sync && out.sync.written > 0) void mutate();
    },
    [mutateBasket, mutate]
  );
  const postBasket = useCallback(
    async (body: Record<string, unknown>): Promise<boolean> => {
      try {
        const res = await fetch("/api/customers/basket", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const out = (await res.json().catch(() => ({}))) as BasketOut;
        lastOut.current = out;
        if (!res.ok) {
          alert(out.error ?? `حصلت مشكلة (${res.status})`);
          return false;
        }
        applyOut(out);
        let sync = out.sync;
        if (body.action !== "push" || sync) showSync(sync, sync?.pending ?? 0);
        // كتير مرة واحدة (تعديل جماعي / نقل): الباقي بيكمل لوحده دفعة ورا دفعة - many at once: the rest continues batch by batch
        const ids = Array.isArray(body.ids) ? body.ids : typeof body.id === "string" ? [body.id] : undefined;
        for (let guard = 0; sync && sync.pending > 0 && sync.written + sync.matched + sync.failed > 0 && guard < 60; guard++) {
          const r2 = await fetch("/api/customers/basket", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "push", ...(ids ? { ids } : { route: body.route }), by: body.by ?? reviewerName() }),
          });
          const o2 = (await r2.json().catch(() => ({}))) as BasketOut;
          if (!r2.ok) break;
          applyOut(o2);
          sync = o2.sync;
          showSync(sync, sync?.pending ?? 0);
        }
        return true;
      } catch {
        alert("مفيش اتصال — جرّب تاني");
        return false;
      }
    },
    [applyOut, showSync]
  );
  // 🗑️ علامات السلة بالإيد (على طول قبل رد السيرفر) - the manual basket marks (at once, before the server answers)
  const setMark = useCallback(
    async (ids: string[], state: BasketMark | null, action: "keep" | "toDelete" | "unstate") => {
      if (ids.length === 0) return false;
      const by = reviewerName();
      const now = new Date().toISOString();
      mutateBasket(
        (was) =>
          was && {
            ...was,
            states: [...(state ? ids.map((id) => ({ id, state, by, at: now })) : []), ...(was.states ?? []).filter((x) => !ids.includes(x.id))],
          },
        { revalidate: false }
      );
      const ok = await postBasket({ action, ids, by });
      if (!ok) mutateBasket(); // رجّع الحقيقة - back to the truth
      else mutateBasket(); // sync with server response to ensure consistency
      return ok;
    },
    [postBasket, mutateBasket]
  );
  // «❌ للحذف»: لتاب "هيتحذفوا" (من أي حتة) + «↶ تراجع» - to the "to delete" tab (from anywhere) + undo
  const toBasket = useCallback(
    async (ids: string[]) => {
      if (await setMark(ids, "delete", "toDelete")) {
        setPicked(new Set());
        setSelectMode(false);
        setBasketToast({ ids, at: Date.now() });
      }
    },
    [setMark]
  );
  // «↩ استرجاع»: بيشتغل بس للي كامل؛ اللي لسه ناقصه حاجة بيرجع لتابه برسالة "لسه ناقصه: موبايل"
  // A restore works only for complete customers; one still missing something goes back to its tab with a toast
  const keepInRoute = useCallback(
    async (ids: string[]) => {
      const ok = await setMark(ids, "keep", "keep");
      const missing = ok ? lastOut.current?.stillMissing ?? [] : [];
      if (missing.length)
        setSyncToast({
          tone: "err",
          text: missing.length === 1 ? `«${missing[0].name}» لسه ناقصه: ${missing[0].text} — رجع لتابه` : `${formatNumber(missing.length)} عميل لسه ناقصهم بيانات (زي «${missing[0].name}»: ${missing[0].text}) — رجعوا لتاباتهم`,
          at: Date.now(),
        });
    },
    [setMark]
  );
  // 👥 «✓ محلات مختلفة» / «🔀 دمج» (بعد تأكيد) - different shops / merge (after a confirm)
  const dupOk = useCallback(
    async (groupKey: string) => {
      const ok = await postBasket({ action: "dupOk", groupKey, on: true, by: reviewerName() });
      if (ok) mutateBasket(); // sync basket state after confirming distinct shops
    },
    [postBasket, mutateBasket]
  );
  // عدد المستندات المربوطة بكل عميل (قراية بس، قبل الدمج / الحذف) - each customer's linked documents (read-only)
  const linkedOf = useCallback(async (ids: string[]): Promise<Record<string, Record<string, number>>> => {
    const res = await fetch("/api/customers/basket", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "linked", ids }) });
    const out = (await res.json().catch(() => ({}))) as { linked?: Record<string, Record<string, number>> };
    return out.linked ?? {};
  }, []);
  // 🔀 دمج كذا عميل في ⭐ (ورا بعض) - merge several customers into ⭐ (one after another)
  const mergeMany = useCallback(
    async (keep: CustomerRow, drops: CustomerRow[]) => {
      let ok = 0;
      for (const d of drops) if (await postBasket({ action: "merge", keep: keep.id, drop: d.id, by: reviewerName() })) ok += 1;
      setSyncToast({ tone: ok === drops.length ? "ok" : "err", text: `🔀 اتدمج ${formatNumber(ok)} من ${formatNumber(drops.length)} في «${keep.name}»`, at: Date.now() });
      void mutate();
      void mutateBasket(); // sync basket state after merge
    },
    [postBasket, mutate, mutateBasket]
  );
  // ❌ للحذف للمحددين: اللي مفيش عليه حركات = «هيتحذفوا»، اللي عليه = «مينفعش يتحذف — عليه X فاتورة» و«اقفله» بدل كده
  // To delete: no transactions = the "to delete" tab; with transactions = "can't be deleted — has X invoices" and «اقفله» instead
  const dupDelete = useCallback(
    async (list: CustomerRow[]) => {
      if (list.length === 0) return;
      const linked = await linkedOf(list.map((r) => r.id));
      const DOC: Record<string, string> = { "Sales Invoice": "فاتورة", "Payment Entry": "دفعة", "Journal Entry": "قيد", "Delivery Note": "إذن تسليم", "Sales Order": "أمر بيع" };
      const busy = list.filter((r) => Object.keys(linked[r.id] ?? {}).length);
      const free = list.filter((r) => !busy.includes(r));
      const desc = (r: CustomerRow) => Object.entries(linked[r.id] ?? {}).map(([d, n]) => `${n} ${DOC[d] ?? d}`).join("، ");
      if (free.length && window.confirm(`❌ للحذف (تاب «هيتحذفوا»):\n${free.map((r) => `• ${r.name} — ${r.area ?? "من غير منطقة"}`).join("\n")}`)) await toBasket(free.map((r) => r.id));
      if (busy.length) {
        const ask = `مينفعش يتحذفوا — عليهم حركات:\n${busy.map((r) => `• ${r.name}: عليه ${desc(r)}`).join("\n")}\n\nاقفلهم بدل كده؟ (Disabled: بيختفوا من البيع والداشبورد، والفواتير بتفضل)`;
        if (window.confirm(ask)) {
          let ok = 0;
          for (const r of busy) if (await postBasket({ action: "disable", id: r.id, by: reviewerName() })) ok += 1;
          setSyncToast({ tone: ok === busy.length ? "ok" : "err", text: `🔒 اتقفل ${formatNumber(ok)} عميل في ERPNext`, at: Date.now() });
          void mutate();
        }
      }
    },
    [linkedOf, toBasket, postBasket, mutate]
  );
  // 👥 قرار لصف (على طول + ↶ تراجع): محل مختلف / محتاج مراجعة / ⭐ الأساسي - a per-row decision (at once + undo)
  const [undoToast, setUndoToast] = useState<{ text: string; undo: () => void; at: number } | null>(null);
  useEffect(() => {
    if (!undoToast) return;
    const t = setTimeout(() => setUndoToast(null), 6000);
    return () => clearTimeout(t);
  }, [undoToast]);
  type DupDecision = "distinct" | "review" | "main" | "";
  const dupRow = useCallback(
    async (ids: string[], decision: DupDecision, group: string[], silent = false): Promise<void> => {
      const by = reviewerName();
      // اللي كان قبل كده (للتراجع) - what it was before (for the undo)
      const before = new Map((basketData?.dupRows ?? []).filter((d) => ids.includes(d.id) || group.includes(d.id)).map((d) => [d.id, d.decision]));
      mutateBasket(
        (was) => {
          if (!was) return was;
          let rows = (was.dupRows ?? []).filter((d) => !ids.includes(d.id));
          if (decision === "main") rows = rows.filter((d) => !(group.includes(d.id) && d.decision === "main"));
          return { ...was, dupRows: decision ? [...rows, ...ids.map((id) => ({ id, decision }))] : rows };
        },
        { revalidate: false }
      );
      const ok = await postBasket({ action: "dupRow", ids, decision, group, by });
      if (!ok) {
        mutateBasket();
        return;
      }
      mutateBasket(); // sync with server response to ensure consistency
      if (silent) return;
      const TEXT: Record<string, string> = { distinct: "✓ محل مختلف — طلع من المجموعة", review: "🛠️ محتاج مراجعة", main: "⭐ بقى الأساسي", "": "↩ اترجّع" };
      const prevMain = Array.from(before.entries()).find(([id, v]) => v === "main" && !ids.includes(id))?.[0];
      setUndoToast({
        text: TEXT[decision],
        at: Date.now(),
        undo: () => {
          if (decision === "main" && prevMain) void dupRow([prevMain], "main", group, true);
          else void dupRow(ids, (before.get(ids[0]) ?? "") as DupDecision, group, true);
        },
      });
    },
    [basketData, mutateBasket, postBasket]
  );
  const mergeDup = useCallback(
    async (keep: CustomerRow, drop: CustomerRow) => {
      const msg = `🔀 «${drop.name}» (${drop.area ?? "من غير منطقة"}) هيتدمج في «${keep.name}» (${keep.area ?? "من غير منطقة"}):\n• الخانات الناقصة عند الأساسي بتتاخد منه\n• فواتيره ودفعاته بتتنقل للأساسي\n• وهو بيتشال من ERPNext نهائي\nمتأكد؟`;
      if (!window.confirm(msg)) return;
      if (await postBasket({ action: "merge", keep: keep.id, drop: drop.id, by: reviewerName() })) {
        setSyncToast({ tone: "ok", text: `✓ «${drop.name}» اتدمج في «${keep.name}»`, at: Date.now() });
        void mutate();
      }
    },
    [postBasket, mutate]
  );
  // ===== التعديلات: بتتكتب في ERPNext على طول، واللي فشل بيفضل مستني - edits: written at once; a failure stays pending =====
  const [draftBusy, setDraftBusy] = useState(false);
  // ✏️ التعديلات اللي لسه متحفظتش (في المتصفح بس لحد «💾 حفظ») - edits not saved yet (browser only until «💾 حفظ»)
  const [staged, setStaged] = useState<Map<string, DraftFields>>(new Map());
  const stagedRef = useRef(staged);
  stagedRef.current = staged;
  // تحذير قبل ما تقفل الصفحة وفيه تعديلات متحفظتش - warn before leaving with unsaved edits
  useEffect(() => {
    if (staged.size === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [staged]);
  const [savingAll, setSavingAll] = useState(false);
  const draftApi: DraftApi = useMemo(() => {
    const areas = Array.from(new Set([...(data?.territories ?? []), ...(data?.customers ?? []).map((r) => r.area).filter((a): a is string => !!a)])).sort((a, b) =>
      a.localeCompare(b, "ar")
    );
    return {
      map: new Map((basketData?.drafts ?? []).map((d) => [d.id, d])),
      areas,
      enabled: !!basketData?.enabled,
      staged,
      stage: (id: string, fields: DraftFields) =>
        setStaged((was) => {
          const next = new Map(was);
          next.set(id, { ...(was.get(id) ?? {}), ...fields });
          return next;
        }),
      discard: (id: string, key?: keyof DraftFields) =>
        setStaged((was) => {
          const next = new Map(was);
          const f = { ...(was.get(id) ?? {}) };
          if (key) delete f[key];
          if (!key || Object.keys(f).length === 0) next.delete(id);
          else next.set(id, f);
          return next;
        }),
      // 💾 حفظ: تعديلات العميل ده بتتكتب في ERPNext (وتطلع "✓ اتسجل") - save: this customer's edits are written to ERPNext
      commit: async (id: string) => {
        const fields = stagedRef.current.get(id);
        if (!fields) return true;
        if (basketIds.has(id)) lastBasketEdit.current = Date.now();
        const ok = await postBasket({ action: "draft", id, fields, by: reviewerName() });
        if (ok)
          setStaged((was) => {
            const next = new Map(was);
            next.delete(id);
            return next;
          });
        return ok;
      },
      save: (id: string, fields: DraftFields) => {
        if (basketIds.has(id)) lastBasketEdit.current = Date.now();
        return postBasket({ action: "draft", id, fields, by: reviewerName() });
      },
      saveMany: (ids: string[], fields: DraftFields) => {
        if (ids.some((id) => basketIds.has(id))) lastBasketEdit.current = Date.now();
        return postBasket({ action: "draftMany", ids, fields, by: reviewerName() });
      },
      undo: (id: string) => void postBasket({ action: "undraft", ids: [id], by: reviewerName() }),
    };
  }, [data, basketData, postBasket, basketIds, staged]);
  // 📍 مناطق الخط (الأكتر عملاء الأول) - فوق في خانة المنطقة - a route's areas (most customers first), on top in the area field
  const routeAreas = useCallback(
    (key: string): string[] => {
      const list = key === MOVE_DIST ? distributors : key === MOVE_FACTORY ? all.filter((r) => !r.isDistributor && r.repId === null) : byRoute.get(key) ?? [];
      const n = new Map<string, number>();
      for (const r of list) if (r.area) n.set(r.area, (n.get(r.area) ?? 0) + 1);
      return Array.from(n).sort((a, b) => b[1] - a[1]).map(([a]) => a);
    },
    [distributors, all, byRoute]
  );
  // ===== 🔀 نقل عميل لخط تاني - moving a customer to another route =====
  // 🚫 من خط مندوب لعملاء المصنع: لازم سبب (الشباك بيرجّعه أو null) - off a rep's route to the factory: a reason first (the dialog returns it, or null)
  const [toFactory, setToFactory] = useState<{ rows: CustomerRow[]; done: (r: FactoryReason | null) => void } | null>(null);
  const askFactory = useCallback((rows: CustomerRow[]) => new Promise<FactoryReason | null>((resolve) => setToFactory({ rows, done: (r) => (setToFactory(null), resolve(r)) })), []);
  const moveApi: MoveApi = useMemo(() => {
    const label = (k: string) =>
      k === MOVE_FACTORY ? FACTORY_LABEL : k === MOVE_DIST ? "🚛 موزع" : k === MOVE_MULTI ? "🔀 أكتر من مندوب" : routeNames.get(k) ?? reps.get(k)?.name ?? k;
    return {
      enabled: !!basketData?.enabled,
      options: [
        ...(data?.routes ?? []).filter((rt) => reps.has(rt.repId)).map((rt) => ({ key: rt.repId, label: rt.name, color: reps.get(rt.repId)!.color, rep: reps.get(rt.repId) })),
        { key: MOVE_FACTORY, label: FACTORY_LABEL, color: "#9CA3AF" },
        { key: MOVE_DIST, label: "🚛 موزع", color: dashboardConfig.customers.distributorColor },
      ],
      label,
      keyOf: routeKeyOf,
      move: async (ids, to) => {
        // الرجوع لمكانه الأصلي = شيل النقل - going back to where he was = drop the move
        const groups = new Map<string, string[]>();
        for (const id of ids) {
          const base = baseById.get(id);
          const t = to && base && routeKeyOf(base) === to ? "" : to;
          groups.set(t, [...(groups.get(t) ?? []), id]);
        }
        let ok = true;
        for (const [t, group] of Array.from(groups.entries())) {
          const leaving = t === MOVE_FACTORY ? group.map((id) => rawById.get(id)).filter((r): r is CustomerRow => !!r && !!basketRouteOf(r)) : [];
          if (!leaving.length) {
            ok = (await postBasket({ action: "move", ids: group, to: t, by: reviewerName() })) && ok;
            continue;
          }
          const why = await askFactory(leaving);
          if (!why) return false;
          const waiting: string[] = [];
          for (let i = 0; i < group.length && ok; i += 8) {
            ok = (await postBasket({ action: "move", ids: group.slice(i, i + 8), to: t, ...why, by: reviewerName() })) && ok;
            waiting.push(...(lastOut.current?.removal?.pending ?? []));
          }
          if (waiting.length) setSyncToast({ tone: "warn", text: `⏳ ${waiting.length === 1 ? `طلب نقل «${waiting[0]}»` : `${formatNumber(waiting.length)} طلب نقل`} راح للأدمن (عليه مديونية) — فاضل على الخط لحد ما يوافق`, at: Date.now() });
        }
        return ok;
      },
    };
  }, [data, basketData, reps, routeNames, baseById, rawById, basketRouteOf, askFactory, postBasket]);
  // «🔁 جرّب تاني»: اللي لسه متسجلش في ERPNext (خط واحد، أو "" = كله) - retry what is not written yet (one route, or "" = all)
  const retryRoute = useCallback(
    async (route: string) => {
      setDraftBusy(true);
      try {
        await postBasket({ action: "push", ...(route ? { route } : {}), by: reviewerName() });
      } finally {
        setDraftBusy(false);
      }
    },
    [postBasket]
  );

  // 🔁 إعادة التسجيل لعملاء معينين (تاب "⚠ متسجلش في السيستم") - retry given customers (the "not written" tab)
  const retryIds = useCallback(async (ids: string[]) => void (await postBasket({ action: "push", ids, by: reviewerName() })), [postBasket]);
  // ⚠ متسجلش في السيستم: مسودات فشلت تتكتب، لخط واحد ("" = المصنع / من غير خط) أو كله (null)
  // Not written: drafts that failed, for one route ("" = factory / no route) or all (null)
  const unsyncedOf = useCallback(
    (route: string | null) =>
      (basketData?.drafts ?? [])
        .filter((d) => d.error && marks.get(d.id) !== "delete")
        .map((d) => ({ row: rawById.get(d.id), entry: d }))
        .filter((x): x is { row: CustomerRow; entry: DraftEntry } => !!x.row && (route === null || basketRouteOf(x.row) === route || (route === "" && !basketRouteOf(x.row)))),
    [basketData, marks, rawById, basketRouteOf]
  );
  // 🗑️ محذوف من المندوب لخط (أو كله) + رجّعه / للحذف - removed by the rep for a route (or all) + restore / to delete
  const repRemovedOf = useCallback(
    (route: string | null) =>
      (basketData?.repRemoved ?? [])
        .filter((x) => route === null || x.rep === route)
        .map((entry) => ({ row: rawById.get(entry.id), entry }))
        .filter((x): x is { row: CustomerRow; entry: (typeof x)["entry"] } => !!x.row),
    [basketData, rawById]
  );
  const repRestore = useCallback((ids: string[]) => void postBasket({ action: "repRestore", ids, by: reviewerName() }), [postBasket]);
  const repDelete = useCallback((ids: string[]) => void postBasket({ action: "repDelete", ids, by: reviewerName() }), [postBasket]);
  // ✏️ «💾 حفظ» من اللوحة: اللي اتغير بس بيتكتب في ERPNext، والخط بيتنقل؛ بيرجع الغلط بالعربي أو null
  // «💾 حفظ» from the panel: only what changed is written to ERPNext, the route is moved; returns the Arabic error or null
  const saveCustomer = useCallback(
    async (row: CustomerRow, was: EditValues, now: EditValues): Promise<string | null> => {
      const { fields, route } = changedFields(was, now);
      if (Object.keys(fields).length === 0 && route === null) return null;
      const by = reviewerName();
      if (Object.keys(fields).length) {
        const res = await fetch("/api/customers/basket", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "draft", id: row.id, fields, by }) }).catch(() => null);
        if (!res) return "مفيش اتصال — جرّب تاني";
        const out = (await res.json().catch(() => ({}))) as BasketOut;
        if (!res.ok) return out.error ?? `حصلت مشكلة (${res.status})`;
        applyOut(out);
        if (out.sync?.failed) {
          void mutate();
          return `${out.sync.errors[0]?.replace(/^[^:]+:\s*/, "") ?? "ERPNext رفض"} — اتحفظ عندنا وهيظهر في «⚠ متسجلش في السيستم»`;
        }
      }
      if (route !== null && !(await moveApi.move([row.id], route))) return "النقل للخط ما اتعملش";
      void mutate();
      setSyncToast({ tone: "ok", text: `✓ اتسجل «${fields.name ?? row.name}» في ERPNext`, at: Date.now() });
      return null;
    },
    [applyOut, moveApi, mutate]
  );
  // ➕ عميل جديد (خط / موزعين) - a new customer (a route / the distributors)
  const [newFor, setNewFor] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const createCustomer = useCallback(
    async (v: EditValues) => {
      setCreating(true);
      setCreateError(null);
      try {
        const res = await fetch("/api/customers/basket", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "create", fields: { name: v.name, mobile: v.mobile, area: v.area, governorate: v.governorate, address: v.address, segment: v.segment, rep: v.route }, by: reviewerName() }),
        }).catch(() => null);
        if (!res) return setCreateError("مفيش اتصال — جرّب تاني");
        const out = (await res.json().catch(() => ({}))) as BasketOut & { created?: { id: string; name: string; errors: string[]; notes: string[] } };
        if (!res.ok) return setCreateError(out.error ?? `حصلت مشكلة (${res.status})`);
        applyOut(out);
        void mutate();
        setNewFor(null);
        const c = out.created;
        setSyncToast(
          c?.errors.length
            ? { tone: "err", text: `➕ «${c.name}» اتعمل، بس: ${c.errors[0]} — في «⚠ متسجلش في السيستم»`, at: Date.now() }
            : { tone: "ok", text: `✓ «${c?.name ?? v.name}» اتعمل في ERPNext${c?.notes.length ? ` (${c.notes[0]})` : ""}`, at: Date.now() }
        );
      } finally {
        setCreating(false);
      }
    },
    [applyOut, mutate]
  );
  // من المراجعة: اللوحة بتفتح على التعديل على طول - from review: the panel opens straight in edit mode
  const [editOnOpen, setEditOnOpen] = useState(false);
  const openForEdit = useCallback(
    (id: string) => {
      setEditOnOpen(true);
      openCustomer(id);
    },
    [openCustomer]
  );
  useEffect(() => {
    if (!nav.customer) setEditOnOpen(false);
  }, [nav.customer]);

  // ✓ تمام جوه مجموعة = المشكلة دي بس - ✓ تمام inside a group = that problem only
  const markReviewed = useCallback((ids: string[], problem: string) => void postBasket({ action: "ack", ids, problem, by: reviewerName() }), [postBasket]);
  // ↩ رجّعه من "هيتحذفوا" (يرجع زي ما الداتا بتقول) - back from "to delete" (to what the data says)
  const restore = useCallback((ids: string[]) => setMark(ids, null, "unstate"), [setMark]);
  const disableInErp = useCallback(
    async (id: string, name: string) => {
      if (!window.confirm(`🗑️ "${name}" هيتمسح نهائي من السيستم (ERPNext) — ومعاه الـ Contact والعنوان اللي عليه هو بس.\nمفيش رجوع.\nمتأكد؟`)) return;
      const by = reviewerName();
      // «اقفله بدل كده»: Customer.disabled = 1 (بيختفي، والفواتير بتفضل) - disable instead (he disappears, invoices stay)
      const disable = async () => {
        if (await postBasket({ action: "disable", id, by })) {
          setSyncToast({ tone: "ok", text: `🔒 اتقفل "${name}" في ERPNext`, at: Date.now() });
          void mutate();
        }
      };
      try {
        const res = await fetch("/api/customers/basket", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "erpDelete", id, by }) });
        const out = (await res.json().catch(() => ({}))) as { error?: string; cannotDelete?: boolean; invoices?: number; payments?: number; detail?: string; noPermission?: boolean; leftover?: string[] };
        if (res.ok) {
          setSyncToast({ tone: "ok", text: `🗑️ اتمسح "${name}" من السيستم${out.leftover?.length ? ` (فاضل: ${out.leftover.join("، ")})` : ""}`, at: Date.now() });
          mutateBasket();
          void mutate();
          return;
        }
        if (out.cannotDelete) {
          const parts = [out.invoices ? `${formatNumber(out.invoices)} فاتورة` : "", out.payments ? `${formatNumber(out.payments)} دفعة` : ""].filter(Boolean);
          const why = parts.length ? parts.join(" و") : out.detail || "مستندات مربوطة بيه";
          if (window.confirm(`مينفعش يتمسح — عليه ${why}.\n\nاقفله بدل كده؟ (Disabled: بيختفي من البيع والداشبورد، والفواتير بتفضل)`)) await disable();
          return;
        }
        if (out.noPermission) {
          if (window.confirm(`${out.error}\n\nاقفله بدل كده؟ (Disabled)`)) await disable();
          return;
        }
        alert(out.error ?? `حصلت مشكلة (${res.status})`);
      } catch {
        alert("مفيش اتصال — جرّب تاني");
      }
    },
    [postBasket, mutate, mutateBasket]
  );
  const togglePick = useCallback(
    (id: string) =>
      setPicked((was) => {
        const n = new Set(was);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
    []
  );

  const onNoteSaved = useCallback((id: string, note: CustomerNote | null) => setLocalNotes((was) => ({ ...was, [id]: note })), []);
  const open = nav.customer ? rawById.get(nav.customer) : undefined;
  // مشاكل كل خط، والعدد اللي لسه متراجعش (للصندوق في الصفحة الرئيسية ولصفحة المراجعة) - every route's problems + unreviewed counts
  // count = القرارات اللي لسه مستنية (الشيت / أكتر من مندوب) - count = decisions still open (sheet / several reps)
  // Reviewed = ✓ تمام, edited or in the basket. count = what's left; total / done for the progress
  // + اللي ملهمش مندوب ومندوبهم من الشيت هو ده - + those with no rep whose sheet rep is this one
  const sheetRepOf = useMemo(() => new Map((basketData?.drafts ?? []).filter((d) => d.fields.rep && d.sheet?.includes("rep")).map((d) => [d.id, d.fields.rep!])), [basketData]);
  const routeIdsOf = useCallback(
    (route: string) =>
      new Set(
        rawAll
          .filter(
            (r) =>
              (r.repId === route && !r.isDistributor && !isMisfit(r)) ||
              (isMisfit(r) && r.reps.length > 1 && r.reps.includes(route)) ||
              (!r.repId && sheetRepOf.get(r.id) === route)
          )
          .map((r) => r.id)
      ),
    [rawAll, sheetRepOf]
  );
  // اللي لسه متسجلش في ERPNext (مش في "هيتحذفوا"، ومش بيانات شيت مستنية «✓ تمام») - not written yet (not "to delete", not unconfirmed sheet data)
  const pendingOf = useCallback(
    (ids: Set<string> | null): DraftEntry[] =>
      (basketData?.drafts ?? []).filter(
        (d) => (!ids || ids.has(d.id)) && marks.get(d.id) !== "delete" && Object.keys(d.fields).some((k) => !d.sheet?.includes(k) || reviewed.get(d.id)?.has("sheet"))
      ),
    [basketData, reviewed, marks]
  );
  // ===== شيتات المناديب (npm run customers:import-sheets) - the reps' sheets =====
  // route = خط واحد، "" = عملاء المصنع / من غير خط، null = كله - one route, "" = factory / no route, null = all
  const sheetFor = useCallback(
    (route: string | null): SheetApi | undefined => {
      const sh = basketData?.sheet;
      const sheetIds = new Set((basketData?.drafts ?? []).filter((d) => d.sheet?.length).map((d) => d.id));
      if (!sh && sheetIds.size === 0) return undefined;
      const ids = route ? routeIdsOf(route) : null;
      return {
        // + عملاء السلة (تأكيد الشيت بيكمّل بياناتهم) - + basket customers (confirming the sheet completes them)
        filled: rawAll.filter((r) => sheetIds.has(r.id) && marks.get(r.id) !== "delete" && (!ids || ids.has(r.id))),
        conflicts: (sh?.conflicts ?? []).filter((c) => route === null || c.route === route),
        missing: (sh?.missing ?? []).filter((m) => route === null || m.route === route),
        byId: rawById,
        onConflict: (keys, choice) => void postBasket({ action: "sheetConflict", keys, choice, by: reviewerName() }),
        onMissing: (key, status) => void postBasket({ action: "sheetMissing", key, status, by: reviewerName() }),
        onLink: async (sheetKey, customerId, sheetData, linkOthers) => {
          const res = await fetch("/api/customers/link-sheet", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-reviewer": reviewerName() },
            body: JSON.stringify({ sheetKey, customerId, sheetData, linkOthers }),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          if (data.success) {
            showSync(data.sync);
            if (data.sync?.written) void mutate();
            await mutateBasket();
            // Remove the missing item from the list
            await postBasket({ action: "sheetMissing", key: sheetKey, status: "dismissed", by: reviewerName() });
          }
        },
        onUnlink: async (sheetKey) => {
          const res = await fetch(`/api/customers/link-sheet?sheetKey=${encodeURIComponent(sheetKey)}`, {
            method: "DELETE",
            headers: { "x-reviewer": reviewerName() },
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          await mutateBasket();
        },
      };
    },
    [basketData, rawAll, rawById, marks, routeIdsOf, postBasket, mutateBasket, showSync, mutate]
  );
  const reviewOnly = (i: ReturnType<typeof routeIssues>) => ({ ...i, address: [], mobile: [], area: [], inactive: [] });
  const reviewAll = useMemo(() => {
    // اتراجع = مفيش ولا مشكلة مفتوحة (كل مشكلة بتتحل لوحدها: تعديل / نقل / ✓ تمام جوه مجموعتها) - reviewed = zero open problems
    const draftMap = new Map((basketData?.drafts ?? []).map((d) => [d.id, d]));
    const perRoute = (data?.routes ?? []).map((rt) => {
      // الناقصين / المشتروش في 🗑️ السلة؛ المراجعة = الشيت + أكتر من مندوب - missing / inactive live in the basket
      const issues = reviewOnly(routeIssues(byRoute.get(rt.repId) ?? [], all, rt.repId));
      const sh = sheetFor(rt.repId);
      const moved = (byRoute.get(rt.repId) ?? []).filter((r) => r.movedFrom !== undefined);
      const st = reviewState({ issues, sheetFilled: sh?.filled ?? [], conflicts: sh?.conflicts ?? [], byId: sh?.byId ?? new Map(), moved, drafts: draftMap, acks: reviewed });
      const problems = st.problems;
      const ids = new Set(st.open.map((r) => r.id));
      // "⚠ مختلف عن الشيت" لازم يتحسم (خد الشيت / سيب السيستم) - every conflict must be decided
      // "🔎 مش لاقيهم في السيستم" كمان لازم يتحسم (➕ عميل جديد / ✓ سيبه) - every missing one must be decided too
      const missing = sh?.missing ?? [];
      // العملاء المفتوحين (فيهم "مختلف عن الشيت" المستني) + "مش لاقيهم" المستنيين - open customers (incl. pending sheet conflicts) + pending not-found
      const open = missing.filter((m) => m.status === "").length;
      // التقدم = العملاء اللي مفيش ليهم ولا مشكلة مفتوحة (السلة = خلص). قرارات الشيت (مختلف / مش لاقيهم) في count بس
      // Progress = customers with zero open problems (basket = done). Sheet decisions (conflicts / not found) are in count only
      // نفس عدد "✅ اتراجعوا" (عملاء، كل واحد مرة) - the same count as "✅ اتراجعوا" (customers, each once)
      const total = st.rows.size;
      const done = st.done.length;
      return { ...rt, issues, problems, count: ids.size + open, ids, total, done, pct: total > 0 ? Math.round((done / total) * 100) : 100 };
    });
    const allIds = new Set(perRoute.flatMap((r) => Array.from(r.ids)));
    return { perRoute, count: allIds.size };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, byRoute, all, reviewed, basketData, sheetFor]);

  // ===== تفصيل المؤشرات بالخط - the KPI breakdown by route =====
  const defs = useMemo(() => kpiDefs(), []);
  // عملاء المصنع = من غير مندوب، و"أكتر من مندوب" = اشتروا من كذا عربية (مش جوه الخطوط) - factory = no rep; multi = several vans
  // + اللي اتنقلوا لعملاء المصنع - + those moved to the factory customers
  const factoryRows = useMemo(() => all.filter((r) => !r.isDistributor && r.repId === null), [all]);
  const multiRows = useMemo(() => all.filter((r) => isMisfit(r) && r.repId !== null), [all]);
  const boxRows = useCallback(
    (id: string): CustomerRow[] => (id === "factory" ? factoryRows : id === "dist" ? distributors : id === "multi" ? multiRows : byRoute.get(id) ?? []),
    [factoryRows, multiRows, distributors, byRoute]
  );
  // 📦 باكت الشهر: الصناديق بمصدر البيع (المناديب بعربياتهم، والمصنع متقسم)، وكل عميل باللي اشتراه من المصدر ده بس، حتى اللي في السلة
  // This month's packets: boxes by where the sale came from; each customer with what they bought from that source only, basket included
  const sourceRows = useCallback(
    (id: string): CustomerRow[] =>
      Object.entries(data?.monthSales.bySource[id]?.customers ?? {}).flatMap(([cid, month]) => {
        const r = rawById.get(cid);
        return r ? [{ ...r, month }] : [];
      }),
    [data, rawById]
  );
  const kpiDetail = useMemo(() => {
    if (!nav.kpi || !nav.box || nav.kpi === "review" || nav.kpi === "basket") return [];
    if (nav.kpi === "packets") return sourceRows(nav.box).filter(defs.packets.test);
    return boxRows(nav.box).filter(defs[nav.kpi].test);
  }, [nav.kpi, nav.box, boxRows, sourceRows, defs]);
  const kpiFiltered = useFiltered(kpiDetail, null, null, query, sort, inactiveDays);
  const boxLabel = (id: string) =>
    id === "factory" ? FACTORY_LABEL : id === "dist" || id === "distributors" ? "🚛 الموزعين" : id === "other" ? OTHER_LABEL : id === "multi" ? "🔀 أكتر من مندوب" : routeNames.get(id) ?? id;
  const boxColor = (id: string) =>
    id === "factory" ? "#9CA3AF" : id === "other" ? "#A78BFA" : id === "dist" || id === "distributors" ? dashboardConfig.customers.distributorColor : id === "multi" ? "#F59E0B" : reps.get(id)?.color ?? "#9CA3AF";
  const boxHead = (id: string, small: boolean): ReactNode => {
    const rep = reps.get(id);
    if (rep && !small) {
      return (
        <>
          <RouteSign name={routeNames.get(id) ?? ""} color={rep.color} small />
          <RepAvatar id={rep.id} name={rep.name} color={rep.color} size={40} />
          <span className="flex-1 min-w-0 text-[16px] max-[1599px]:text-[14px] font-extrabold text-white truncate">{rep.name}</span>
          <span className="max-[1599px]:hidden">
            <VanIllustration number={vanNumber(rep.van)} color={rep.color} title={rep.van} width={52} />
          </span>
        </>
      );
    }
    return <span className={`${small ? "text-[17px]" : "text-[24px] max-[1599px]:text-[19px] py-2"} font-extrabold text-white whitespace-nowrap`}>{boxLabel(id)}</span>;
  };
  const areaLabel = nav.area === null ? null : nav.area === "" ? "بدون منطقة" : all.find((r) => r.areaKey === nav.area)?.area ?? nav.area;
  const pillTitle = routeRep ? `العملاء · ${routeNames.get(routeRep.id) ?? routeRep.name}` : "العملاء";

  const filterChips = (
    <>
      {nav.area !== null && (
        <button type="button" className={`shrink-0 ${chip(true)}`} onClick={() => go({ ...nav, area: null, customer: null }, { replace: true })}>
          📍 {areaLabel} ✕
        </button>
      )}
      {nav.status !== null && (
        <button type="button" className={`shrink-0 ${chip(true)}`} onClick={() => go({ ...nav, status: null, customer: null }, { replace: true })}>
          {statusLabel(nav.status)} ✕
        </button>
      )}
    </>
  );

  // 🔎 بحث في كل العملاء: في سطر عنوان كل صفحة جنب «رجوع» (مش في الهيدر) - search every customer: in each page's title row next to "back"
  // «رجوع» لمبيعات المناديب لو مسموحة، وإلا صفحة البداية - "back" to reps sales when allowed, else the launcher
  const salesOn = !access || access.pages.includes("sales");
  const missingName = nav.customer && !open ? linkName : "";
  const globalSearch = data ? <GlobalSearch key={missingName} initial={missingName} rows={rawAll} reps={reps} routeName={(id) => routeNames.get(id)} inReview={(id) => basketIds.has(id)} onPick={jumpToCustomer} /> : null;
  let body: React.ReactNode = null;
  if (data && !nav.route && !nav.view && !nav.kpi) {
    // ===== الخطوط (الصفحة الرئيسية) - the routes landing =====
    const factoryList = misfits.filter((r) => r.repId === null);
    const factoryCard = {
      count: factoryList.length,
      bought: factoryList.filter((r) => r.activeMonth).length,
      packets: data.monthSales.factory.factory,
    };
    body = (
      <>
        <div className="shrink-0 flex items-center gap-3 max-[1023px]:flex-wrap max-[1023px]:gap-2">
          {/* رجوع جوه الأبلكيشن (من غير تحميل الصفحة من الأول، وملء الشاشة بيفضل) - in-app back (no reload, fullscreen stays) */}
          <Link
            href={shareHref(salesOn ? "/?page=sales" : "/?page=home")}
            prefetch
            className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-xl border border-cardBorder bg-card text-gray-300 hover:text-white hover:bg-cardBorder text-[14px] font-bold"
            title="رجوع لصفحة مبيعات المناديب"
          >
            <ArrowRight size={16} /> رجوع
          </Link>
          {globalSearch}
          <h1 className="text-[24px] font-extrabold text-white flex items-center gap-2">
            <Users className="text-brandOrange" size={24} /> العملاء
          </h1>
          {newCustomers.allowed && (
            <button type="button" onClick={() => go({ view: "newcustomers" })} className="flex shrink-0 items-center gap-1.5 rounded-xl border border-brandOrange/50 bg-card px-3 py-1 text-[14px] font-extrabold text-brandOrange hover:bg-brandOrange/10 max-[1023px]:min-h-[44px]">
              🆕 العملاء الجدد
              {newCustomers.pending > 0 && <span className="grid h-5 min-w-[20px] place-items-center rounded-full bg-statusRed px-1 font-numbers text-[12px] leading-none text-white">{newCustomers.pending}</span>}
            </button>
          )}
          {changes.allowed && (
            <button type="button" onClick={() => go({ view: "changes" })} className="flex shrink-0 items-center gap-1.5 rounded-xl border border-cardBorder bg-card px-3 py-1 text-[14px] font-extrabold text-gray-200 hover:bg-cardBorder max-[1023px]:min-h-[44px]">
              🔔 تغييرات العملاء
              {changes.pending + changes.unseen > 0 && <span className="grid h-5 min-w-[20px] place-items-center rounded-full bg-statusRed px-1 font-numbers text-[12px] leading-none text-white">{changes.pending + changes.unseen}</span>}
            </button>
          )}
          <p className="text-gray-500 text-[14px] max-[1023px]:basis-full">اختار خط عشان تشوف عملاؤه</p>
          {!mobile && (
            <span className="ms-auto">
              <UserChip bell={false} />
            </span>
          )}
        </div>
        {/* المؤشرات = إجمالي كل العملاء، والضغط بيفتح كل العملاء بالفلتر - KPIs = totals; a click opens all customers filtered */}
        <KpiRow rows={all} inactiveDays={inactiveDays} status={null} onStatus={() => {}} onKpi={(k) => go({ kpi: k })} split sales={data.monthSales} />
        <div className="flex-1 min-h-0 flex gap-4 max-[1023px]:flex-col max-[1023px]:gap-3">
          {/* الخطوط الأربعة: صف واحد على 1920 و2×2 تحت 1600، من غير سكرول. خط 1 على اليمين (ترتيب customers.routes)
              The 4 routes: one row at 1920 and 2×2 under 1600, no scrolling. خط 1 on the right (customers.routes order) */}
          <div className="flex-1 min-w-0 min-h-0">
            <div className="h-full grid gap-3 grid-cols-4 max-[1599px]:grid-cols-2 max-[1599px]:grid-rows-2 max-[639px]:!grid-cols-1 max-[1023px]:[&>*]:min-h-[300px]">
              {data.routes.map((route) => {
                const rep = reps.get(route.repId);
                if (!rep) return null;
                return (
                  <RouteCard
                    key={route.repId}
                    name={route.name}
                    rep={rep}
                    rows={byRoute.get(route.repId) ?? []}
                    month={data.monthSales.bySource[route.repId]?.packets ?? 0}
                    onOpen={() => go({ route: route.repId })}
                    presence={presence[route.repId]}
                    arrived={arrived.has(route.repId)}
                  />
                );
              })}
            </div>
          </div>
          {/* على الشمال: الموزعين كارت كبير فوق (برسمة العربية بتتحمل)، وتحته كارت عملاء المصنع؛ الاتنين بيملوا طول
              العمود لحد آخر كروت الخطوط. (🛠️ المراجعة جوه كل خط) - On the left: distributors as a big card on top (the
              loading-truck drawing), the factory customers card under it; together they fill the column down to the route
              cards' bottom. (🛠️ the review lives inside each route) */}
          <div className="shrink-0 w-[300px] max-[1599px]:w-[250px] min-h-0 flex flex-col gap-3 max-[1599px]:gap-2 max-[1023px]:w-full max-[1023px]:[&>button:first-child]:min-h-[260px]">
            <button
              type="button"
              onClick={() => go({ view: "distributors" })}
              className="flex-[3] min-h-0 rounded-2xl border-2 border-cyan-400/60 bg-cyan-400/10 hover:bg-cyan-400/20 px-4 py-3 max-[1599px]:px-3 max-[1599px]:py-2 flex flex-col gap-2 max-[1599px]:gap-1 text-start transition-colors overflow-hidden"
              style={{ boxShadow: "0 0 26px rgba(6,182,212,0.22)" }}
            >
              <span className="shrink-0 flex items-center gap-2">
                <span className="flex-1 text-[28px] max-[1599px]:text-[19px] font-extrabold text-white whitespace-nowrap">🚛 الموزعين</span>
                <span className="text-[14px] max-[1599px]:text-[12px] font-bold text-cyan-300 whitespace-nowrap">افتح ←</span>
              </span>
              <span className="flex-1 min-h-[60px] relative">
                <DistributorLoadingIllustration color={dashboardConfig.customers.distributorColor} className="absolute inset-0 w-full h-full" />
              </span>
              <span className="shrink-0 grid grid-cols-2 gap-2 leading-[1.15]">
                <span className="flex flex-col items-start">
                  <N value={distributors.length} className="text-[48px] max-[1599px]:text-[28px] font-extrabold text-white" />
                  <span className="text-[16px] max-[1599px]:text-[13px] text-gray-300 font-bold">موزع</span>
                </span>
                <span className="flex flex-col items-start">
                  <N value={data.monthSales.factory.distributors} className="text-[48px] max-[1599px]:text-[28px] font-extrabold text-brandYellow" />
                  <span className="text-[16px] max-[1599px]:text-[13px] text-gray-300 font-bold whitespace-nowrap">باكت الشهر</span>
                </span>
              </span>
            </button>
            {/* 🏭 عملاء المصنع (من غير مندوب) - the factory customers (no rep) */}
            <button
              type="button"
              onClick={() => go({ view: "misfits" })}
              className="flex-[2] min-h-0 rounded-2xl border-2 border-amber-400/60 bg-amber-400/10 hover:bg-amber-400/20 px-4 py-3 max-[1599px]:px-3 max-[1599px]:py-2 flex flex-col justify-center gap-2 max-[1599px]:gap-1 text-start transition-colors overflow-hidden"
              style={{ boxShadow: "0 0 26px rgba(245,158,11,0.18)" }}
            >
              <span className="shrink-0 flex items-center gap-2">
                <FactoryIllustration color="#F59E0B" className="shrink-0 w-[64px] h-[51px] max-[1599px]:w-[44px] max-[1599px]:h-[35px]" />
                <span className="flex-1 min-w-0 flex flex-col leading-[1.15]">
                  <span className="text-[22px] max-[1599px]:text-[16px] font-extrabold text-white whitespace-nowrap">عملاء المصنع</span>
                  <span className="whitespace-nowrap">
                    <N value={factoryCard.count} className="text-[40px] max-[1599px]:text-[24px] font-extrabold text-white" />{" "}
                    <span className="text-[15px] max-[1599px]:text-[12px] text-gray-300 font-bold">عميل</span>
                  </span>
                </span>
              </span>
              <span className="shrink-0 grid grid-cols-2 gap-2 leading-[1.15]">
                <span className="flex flex-col items-start">
                  <N value={factoryCard.bought} className="text-[28px] max-[1599px]:text-[20px] font-extrabold text-statusGreen" />
                  <span className="text-[14px] max-[1599px]:text-[12px] text-gray-300 font-bold whitespace-nowrap">اشتروا الشهر</span>
                </span>
                <span className="flex flex-col items-start">
                  <N value={factoryCard.packets} className="text-[28px] max-[1599px]:text-[20px] font-extrabold text-brandYellow" />
                  <span className="text-[14px] max-[1599px]:text-[12px] text-gray-300 font-bold whitespace-nowrap">باكت الشهر</span>
                </span>
              </span>
              <span className="shrink-0 text-[14px] max-[1599px]:text-[12px] font-bold text-amber-300">افتح ←</span>
            </button>
            {/* 📦 مبيعات مصنع أخرى: عملاء خطوط اشتروا من المصنع مش من عربية. الكروت التلاتة = رقم المصنع بالظبط
                Other factory sales: route customers who bought from the factory, not a van. The three cards = the factory number exactly */}
            <button
              type="button"
              onClick={() => go({ kpi: "packets", box: "other" })}
              title="عملاء خطوط اشتروا من المصنع مش من عربية المندوب"
              className="shrink-0 rounded-2xl border-2 border-violet-400/60 bg-violet-400/10 hover:bg-violet-400/20 px-4 py-3 max-[1599px]:px-3 max-[1599px]:py-1.5 flex flex-col gap-1 text-start transition-colors overflow-hidden"
              style={{ boxShadow: "0 0 26px rgba(167,139,250,0.18)" }}
            >
              <span className="flex items-center gap-2">
                <span className="flex-1 text-[20px] max-[1599px]:text-[15px] font-extrabold text-white whitespace-nowrap">{OTHER_LABEL}</span>
                <span className="text-[14px] max-[1599px]:text-[12px] font-bold text-violet-300 whitespace-nowrap">افتح ←</span>
              </span>
              <span className="grid grid-cols-2 gap-2 leading-[1.15]">
                <span className="whitespace-nowrap">
                  <N value={sourceRows("other").filter(defs.packets.test).length} className="text-[28px] max-[1599px]:text-[20px] font-extrabold text-white" />{" "}
                  <span className="text-[14px] max-[1599px]:text-[12px] text-gray-300 font-bold">عميل</span>
                </span>
                <span className="whitespace-nowrap">
                  <N value={data.monthSales.factory.other} className="text-[28px] max-[1599px]:text-[20px] font-extrabold text-brandYellow" />{" "}
                  <span className="text-[14px] max-[1599px]:text-[12px] text-gray-300 font-bold">باكت الشهر</span>
                </span>
              </span>
            </button>
          </div>
        </div>
      </>
    );
  } else if (data && nav.kpi) {
    // ===== تفصيل مؤشر: صناديق لكل خط، وبعدين جدول الخط اللي اتختار - a KPI breakdown: a box per route, then that route's table =====
    const kpi = nav.kpi;
    const numeric = kpi !== "review" && kpi !== "basket";
    const def = numeric ? defs[kpi] : null;
    const kLabel = kpi === "review" ? REVIEW_LABEL : kpi === "basket" ? BASKET_LABEL : def!.label;
    const box = nav.box;
    const crumbs = [
      { label: "👥 العملاء", onClick: () => go({}) },
      { label: kLabel, onClick: box ? () => go({ kpi }) : undefined },
      ...(box ? [{ label: boxLabel(box) }] : []),
    ];
    const basketOf = (id: string) => basketRows.filter((r) => basketRouteOf(r) === (id === "factory" ? "" : id));
    const reviewOf = (id: string) => reviewAll.perRoute.find((r) => r.repId === id);

    // الصناديق: الخطوط الأربعة + عملاء المصنع، وصناديق صغيرة للموزعين واللي اشتروا من أكتر من مندوب (لو فيهم حاجة)
    // The boxes: the 4 routes + the factory customers; small boxes for distributors and multi-rep customers (when non-empty)
    type Box = { id: string; value: number; secondary?: string; small?: boolean };
    let boxes: Box[] = [];
    if (def && kpi === "packets") {
      boxes = [...data.routes.map((r) => r.repId), "distributors", "factory", "other"].map((id) => ({
        id,
        value: data.monthSales.bySource[id]?.packets ?? 0,
        secondary: `${fmtN(sourceRows(id).filter(def.test).length)} عميل`,
        small: id === "distributors" || id === "factory" || id === "other",
      }));
    } else if (def) {
      boxes = [...data.routes.map((r) => r.repId), "factory", "dist", "multi"].map((id) => {
        const rows = boxRows(id);
        return { id, value: def.value(rows), secondary: def.secondary(rows), small: id === "dist" || id === "multi" };
      });
      boxes = boxes.filter((b) => !b.small || Math.round(b.value) !== 0);
    } else if (kpi === "review") {
      boxes = data.routes.map((rt) => {
        const r = reviewOf(rt.repId);
        const n = (k: keyof NonNullable<typeof r>["issues"]) => (r?.issues[k] ?? []).filter((x) => r?.problems.get(x.id)?.includes(k)).length;
        return {
          id: rt.repId,
          value: r?.count ?? 0,
          secondary: `أكتر من مندوب ${fmtN(n("conflict"))}`,
        };
      });
    } else {
      boxes = [...data.routes.map((r) => r.repId), "factory"].map((id) => {
        const rows = basketOf(id);
        const n = (k: BasketTab) => rows.filter((r) => basketTabs.get(r.id)?.includes(k)).length;
        return { id, value: rows.length, secondary: rows.length ? BASKET_TABS.map((t) => `${t.icon} ${fmtN(n(t.key))}`).join(" · ") : "فاضية" };
      });
    }
    const totalValue = boxes.reduce((t, b) => t + Math.max(0, b.value), 0);
    const boxEl = (b: Box) => (
      <BreakdownBox
        key={b.id}
        head={boxHead(b.id, !!b.small)}
        color={boxColor(b.id)}
        value={b.value}
        money={!!def?.money}
        valueClass={def?.color ?? (kpi === "review" ? "text-statusAmber" : "text-white")}
        secondary={b.secondary}
        share={totalValue > 0 ? (Math.max(0, b.value) / totalValue) * 100 : null}
        small={b.small}
        onClick={() => go({ kpi, box: b.id })}
      />
    );
    const mainBoxes = boxes.filter((b) => !b.small);
    const smallBoxes = boxes.filter((b) => b.small);
    body = (
      <>
        <div className="shrink-0 flex flex-wrap items-center gap-3">
          <BackButton onClick={() => (box ? go({ kpi }) : go({}))} label="رجوع" />
          {globalSearch}
          <Breadcrumb items={crumbs} />
          {box && numeric && (
            <>
              <SearchSort query={query} setQuery={setQuery} sort={sort} setSort={setSort} />
              <p className="ms-auto text-gray-400 text-[13px] whitespace-nowrap">
                ظاهر <N value={kpiFiltered.length} className="text-white font-bold" /> من <N value={kpiDetail.length} /> عميل
              </p>
            </>
          )}
          {!box && (
            <p className="ms-auto text-gray-400 text-[14px] whitespace-nowrap">
              الإجمالي{" "}
              {def?.money ? <Money value={totalValue} className="text-white font-extrabold" /> : <N value={totalValue} className="text-white font-extrabold" />} · اختار خط
            </p>
          )}
        </div>
        {!box ? (
          <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto">
            <div className="shrink-0 grid gap-3" style={{ gridTemplateColumns: mobile ? undefined : `repeat(${mainBoxes.length}, minmax(0, 1fr))` }} data-m-cols={mobile ? "" : undefined}>
              {mainBoxes.map(boxEl)}
            </div>
            {smallBoxes.length > 0 && <div className="shrink-0 grid grid-cols-4 gap-3">{smallBoxes.map(boxEl)}</div>}
          </div>
        ) : numeric ? (
          <div className="flex-1 min-h-0">
            <TableView rows={kpiFiltered} reps={reps} inactiveDays={inactiveDays} onOpen={openCustomer} moves={moveApi} />
          </div>
        ) : kpi === "review" ? (
          <div className="flex-1 min-h-0">
            <ReviewView
              issues={reviewOf(box)?.issues ?? { address: [], mobile: [], area: [], inactive: [], conflict: [] }}
              reviewed={reviewed}
              reps={reps}
              repId={box}
              erpBase={data.erpCustomerBase}
              enabled={!!basketData?.enabled}
              onOpen={openCustomer}
              onBasket={toBasket}
              onReview={markReviewed}
              drafts={draftApi}
              moves={moveApi}
              moved={(byRoute.get(box) ?? []).filter((r) => r.movedFrom !== undefined)}
              printHead={{ routeName: routeNames.get(box) ?? box, repName: reps.get(box)?.name, today: data.today }}
            />
          </div>
        ) : (
          <div className="flex-1 min-h-0">
<RouteBasket repRemoved={repRemovedOf(box === "factory" ? "" : box)} onRepRestore={repRestore} onRepDelete={repDelete} unsynced={unsyncedOf(box === "factory" ? "" : box)} onRetry={retryIds} erpBase={data.erpCustomerBase} rows={basketOf(box)} tabsOf={basketTabs} enabled={!!basketData?.enabled} drafts={draftApi} moves={moveApi} onOpen={openForEdit} onKeep={keepInRoute} onToDelete={(ids) => void toBasket(ids)} onUnstate={(ids) => void restore(ids)} onDisable={disableInErp} dups={dupsOf(box === "factory" ? null : box)} routeName={(r) => routeNames.get(r.repId ?? "") ?? ""} onDupOk={dupOk} onMerge={(k, d) => void mergeDup(k, d)} dupDecisions={dupDecisions} onDupRow={(ids, d, g) => void dupRow(ids, d, g)} reps={reps} onDupDelete={(l) => void dupDelete(l)} onMergeMany={mergeMany} linkedOf={linkedOf} />
          </div>
        )}
      </>
    );
  } else if (data && nav.route) {
    // ===== صفحة خط - a route page =====
    if (!routeRep) {
      body = (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-gray-400 text-lg">
          <p>الخط ده مش موجود</p>
          <BackButton onClick={() => go({})} />
        </div>
      );
    } else {
      const routeName = routeNames.get(routeRep.id) ?? "";
      const toggleView = (v: RouteView) => go({ route: routeRep.id, view: nav.view === v ? null : v });
      const issues = routeIssues(routeRows, all, routeRep.id);
      const routeBasket = basketRows.filter((r) => basketRouteOf(r) === routeRep.id);
      const badge = (
        <>
          <RouteSign name={routeName} color={routeRep.color} small />
          <RepAvatar id={routeRep.id} name={routeRep.name} color={routeRep.color} size={44} />
          <VanIllustration number={vanNumber(routeRep.van)} color={routeRep.color} title={routeRep.van} width={64} />
        </>
      );
      body = (
        <>
          <div className="shrink-0 flex flex-wrap items-center gap-3">
            {/* "رجوع للخطوط" ظاهر في كل صفحات الخط، و"رجوع للخط" جوه الصفحات الفرعية - "back to routes" on every route page */}
            <BackButton onClick={() => go({})} label="رجوع للخطوط" />
            {nav.view && <BackButton onClick={() => go({ route: routeRep.id })} label="رجوع للخط" />}
            {globalSearch}
            {/* نفس لافتة الخط والعربية بتوع كروت الخطوط، والمندوب بصورته جنبهم - the same route sign and van as the cards */}
            <h1 className="sr-only">{routeName}</h1>
            <RouteSign name={routeName} color={routeRep.color} small />
            <div className="flex items-center gap-2 min-w-0">
              <RepAvatar id={routeRep.id} name={routeRep.name} color={routeRep.color} size={44} />
              <div className="min-w-0">
                <p className="text-[12px] text-gray-500 leading-[1.3]">المندوب</p>
                <p className="text-[18px] font-extrabold text-white leading-[1.35] whitespace-nowrap">{routeRep.name}</p>
              </div>
            </div>
            <VanIllustration
              number={vanNumber(routeRep.van)}
              color={routeRep.color}
              title={routeRep.van}
              width={72}
              driving={!!presence[routeRep.id]?.present && !arrived.has(routeRep.id)}
              flash={arrived.has(routeRep.id)}
            />
            {/* 🛠️ المراجعة والتحليل في هيدر الخط - the route's review basket and analysis */}
            <div className="ms-auto flex flex-wrap items-center gap-2">
              {/* ➕ عميل جديد على الخط ده - a new customer on this route */}
              {basketData?.enabled && (
                <button
                  type="button"
                  onClick={() => {
                    setCreateError(null);
                    setNewFor(routeRep.id);
                  }}
                  className="px-3 py-1.5 rounded-xl text-[15px] font-extrabold border border-statusGreen/50 bg-card text-statusGreen hover:bg-statusGreen/10"
                >
                  ➕ عميل جديد
                </button>
              )}
              {/* 🛠️ المراجعة: ناقصين بيانات / هيتحذفوا - the review basket */}
              <button
                type="button"
                onClick={() => toggleView("basket")}
                aria-pressed={nav.view === "basket"}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[15px] font-extrabold border transition-colors ${
                  nav.view === "basket" ? "bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white border-transparent" : "border-cardBorder bg-card text-gray-200 hover:bg-white/5"
                }`}
                title="عملاء الخط اللي ناقصهم موبايل / منطقة / عنوان، أو هيتحذفوا"
              >
                🛠️ المراجعة
                <span className="min-w-[28px] rounded-full bg-brandOrange px-1.5 text-[13px] font-black text-white font-numbers text-center">{formatNumber(routeBasket.length + repRemovedOf(routeRep.id).length)}</span>
              </button>
              <button
                type="button"
                onClick={() => toggleView("insights")}
                aria-pressed={nav.view === "insights"}
                className={`px-3 py-1.5 rounded-xl text-[15px] font-extrabold border transition-colors ${
                  nav.view === "insights" ? "bg-sky-500/40 text-white border-sky-300" : "border-sky-400/50 bg-sky-400/10 text-sky-200 hover:bg-sky-400/20"
                }`}
              >
                🧠 تحليل واقتراحات
              </button>
              {SHOW_PRINT && (
                <button
                  type="button"
                  onClick={() => go({ route: routeRep.id, view: "print" })}
                  className="px-3 py-1.5 rounded-xl text-[15px] font-extrabold border border-cardBorder bg-card text-gray-300 hover:bg-white/5"
                >
                  🖨️ طباعة تقرير الخط
                </button>
              )}
            </div>
          </div>
          {/* الكل / جملة / قطاعي: 3 شرايح صغيرة بالعدد (الضغط بيفلتر)، و"▾ التفاصيل" بتفتح الكروت الكاملة (مقفولة أول مرة)
              الكل / جملة / قطاعي: 3 small chips with counts (a click filters); "▾ التفاصيل" opens the full cards (closed by default) */}
          {!nav.view && (
            <div className="shrink-0 flex flex-wrap items-center gap-2">
              {[
                { key: null, label: "الكل", color: routeRep.color, rows: routeRows },
                { key: "wholesale" as SegKey, label: "🏪 جملة", color: SEG_COLOR["جملة"], rows: routeRows.filter((r) => r.segment === "جملة") },
                { key: "retail" as SegKey, label: "🛒 قطاعي", color: SEG_COLOR["قطاعي"], rows: routeRows.filter((r) => r.segment === "قطاعي") },
              ].map((x) => {
                const on = nav.seg === x.key;
                return (
                  <button
                    key={x.label}
                    type="button"
                    aria-pressed={on}
                    onClick={() => go({ route: routeRep.id, seg: x.key }, { replace: true })}
                    className="px-3 py-1 rounded-full border text-[15px] font-extrabold transition-colors"
                    style={on ? { borderColor: x.color, background: `${x.color}33`, color: "#fff" } : { borderColor: `${x.color}55`, color: "#D1D5DB" }}
                  >
                    {x.label} <span className="font-numbers">{formatNumber(x.rows.length)}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={toggleSegDetails}
                aria-expanded={segDetails}
                className="px-2.5 py-1 rounded-xl border border-cardBorder text-[13px] font-bold text-gray-400 hover:text-white hover:bg-white/5"
              >
                {segDetails ? "▴ اخفي التفاصيل" : "▾ التفاصيل"}
              </button>
              {/* بحث في كل عملاء الخط (بيعرض النتايج مكان العجلة) - search the whole route (results replace the wheel) */}
              {nav.area === null && (
                <div className="ms-auto flex items-center gap-2">
                  <SearchSort query={query} setQuery={setQuery} sort={sort} setSort={setSort} />
                  {nav.status !== null && (
                    <button type="button" className={`shrink-0 ${chip(true)}`} onClick={() => go({ route: routeRep.id, seg: nav.seg }, { replace: true })}>
                      {statusLabel(nav.status)} ✕
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {!nav.view && segDetails && (
            <div className="shrink-0 grid gap-3 grid-cols-3">
              <SegCard title="الكل" color={routeRep.color} rows={routeRows} selected={nav.seg === null} inactiveDays={inactiveDays}
                onClick={() => go({ route: routeRep.id }, { replace: true })} />
              <SegCard title="🏪 جملة" color={SEG_COLOR["جملة"]} rows={routeRows.filter((r) => r.segment === "جملة")} selected={nav.seg === "wholesale"} inactiveDays={inactiveDays}
                onClick={() => go({ route: routeRep.id, seg: "wholesale" }, { replace: true })} />
              <SegCard title="🛒 قطاعي" color={SEG_COLOR["قطاعي"]} rows={routeRows.filter((r) => r.segment === "قطاعي")} selected={nav.seg === "retail"} inactiveDays={inactiveDays}
                onClick={() => go({ route: routeRep.id, seg: "retail" }, { replace: true })} />
            </div>
          )}
          {nav.view !== "review" && nav.view !== "basket" && nav.area === null && (
            <KpiRow
              rows={segRows}
              inactiveDays={inactiveDays}
              status={nav.status}
              onStatus={(s) => go({ route: routeRep.id, seg: nav.seg, area: nav.area, status: s }, { replace: true })}
              // الضغط على كارت بيفتح قايمة عملاؤه (ونفس الكارت تاني بيرجع للعجلة) - a card opens its customers' list (again = back to the wheel)
              activeKpi={nav.list}
              onKpi={(k) => go({ route: routeRep.id, seg: nav.seg, list: nav.list === k || !LIST_KPIS.has(k) ? null : (k as ListKpi) }, { replace: true })}
            />
          )}
          {nav.view === "print" && (
            <RouteReport
              routeName={routeName}
              rep={routeRep}
              reps={reps}
              badge={badge}
              rows={routeRows}
              issues={issues}
              inactiveDays={inactiveDays}
              today={data.today}
              onBack={() => go({ route: routeRep.id })}
              onBackRoutes={() => go({})}
            />
          )}
          {nav.view === "areas" ? (
            <div className="flex-1 min-h-0">
              <AreasView rows={routeRows} reps={reps} onPick={(key) => go({ route: routeRep.id, area: key })} />
            </div>
          ) : nav.view === "review" ? (
            <div className="flex-1 min-h-0">
              <ReviewView
                issues={reviewOnly(issues)}
                reviewed={reviewed}
                reps={reps}
                repId={routeRep.id}
                erpBase={data.erpCustomerBase}
                enabled={!!basketData?.enabled}
                onOpen={openCustomer}
                onBasket={toBasket}
                onReview={markReviewed}
                drafts={draftApi}
              moves={moveApi}
              moved={routeRows.filter((r) => r.movedFrom !== undefined)}
              printHead={{ routeName, repName: routeRep.name, badge, today: data.today }}
                sheet={sheetFor(routeRep.id)}
                header={(() => {
                  // كل تعديل بيتكتب في ERPNext على طول؛ هنا اللي لسه متسجلش (فشل) وزرار «🔁 جرّب تاني» - what is not written yet + retry
                  const pending = pendingOf(routeIdsOf(routeRep.id));
                  const failed = pending.filter((d) => d.error);
                  return (
                    <div className="shrink-0 flex flex-wrap items-center gap-3 rounded-2xl border border-cardBorder bg-card/80 px-3 py-2">
                      <span className="text-[12px] text-gray-500">كل تعديل / نقل / «خد الشيت» / «✓ تمام» بيتكتب في ERPNext على طول · الناقصين في «🛠️ المراجعة»</span>
                      <span className="ms-auto flex flex-wrap items-center gap-2">
                        {pending.length > 0 ? (
                          <>
                            <span className={`text-[13px] font-bold ${failed.length ? "text-statusRed" : "text-statusAmber"}`} title={failed.slice(0, 8).map((d) => `${rawById.get(d.id)?.name ?? d.id}: ${d.error}`).join("\n")}>
                              {failed.length ? "⚠" : "⏳"} <N value={pending.length} className="font-extrabold" /> عميل لسه متسجلش في ERPNext
                            </span>
                            <button
                              type="button"
                              disabled={draftBusy}
                              onClick={() => retryRoute(routeRep.id)}
                              className="px-3 py-1.5 rounded-xl border border-statusAmber/60 text-statusAmber text-[14px] font-extrabold hover:bg-statusAmber/10 disabled:opacity-40"
                            >
                              {draftBusy ? "جاري التسجيل..." : "🔁 جرّب تاني"}
                            </button>
                          </>
                        ) : (
                          <span className="text-[13px] font-bold text-statusGreen">✓ كله متسجل في ERPNext</span>
                        )}
                      </span>
                    </div>
                  );
                })()}
              />
            </div>
          ) : nav.view === "basket" ? (
            <div className="flex-1 min-h-0">
<RouteBasket repRemoved={repRemovedOf(routeRep.id)} onRepRestore={repRestore} onRepDelete={repDelete} unsynced={unsyncedOf(routeRep.id)} onRetry={retryIds} erpBase={data.erpCustomerBase} rows={routeBasket} tabsOf={basketTabs} enabled={!!basketData?.enabled} drafts={draftApi} moves={moveApi} onOpen={openForEdit} onKeep={keepInRoute} onToDelete={(ids) => void toBasket(ids)} onUnstate={(ids) => void restore(ids)} onDisable={disableInErp} dups={dupsOf(routeRep.id)} routeName={(r) => routeNames.get(r.repId ?? "") ?? ""} onDupOk={dupOk} onMerge={(k, d) => void mergeDup(k, d)} dupDecisions={dupDecisions} onDupRow={(ids, d, g) => void dupRow(ids, d, g)} reps={reps} onDupDelete={(l) => void dupDelete(l)} onMergeMany={mergeMany} linkedOf={linkedOf} />
            </div>
          ) : nav.view === "insights" && insights ? (
            <div className="flex-1 min-h-0">
              <InsightsPanel inline insights={insights} scope={`${routeName} · ${routeRep.name}`} repId={routeRep.id} reps={reps} inactiveDays={inactiveDays} onPick={applyLink} onClose={() => go({ route: routeRep.id })} />
            </div>
          ) : (
            <>
              {nav.area === null && !query.trim() && nav.list ? (
                // ===== قايمة عملاء كارت المؤشر - the KPI card's customer list =====
                <KpiList
                  key={nav.list}
                  title={kpiDefs()[nav.list].label}
                  color={kpiDefs()[nav.list].color}
                  rows={listRows}
                  defaultSort={LIST_SORT[nav.list]}
                  onOpen={openCustomer}
                  onClose={() => go({ route: routeRep.id, seg: nav.seg }, { replace: true })}
                  print={{ ...LIST_PRINT[nav.list], route: routeName, rep: routeRep.name, extra: nav.seg === "wholesale" ? "🏪 جملة" : nav.seg === "retail" ? "🛒 قطاعي" : undefined }}
                />
              ) : nav.area === null && !query.trim() ? (
                // ===== عجلة المناطق - the areas wheel =====
                <AreasWheel
                  glow={routeRep.color}
                  slices={areaSlices(segRows)}
                  center={
                    <>
                      <RouteSign name={routeName} color={routeRep.color} />
                      <RepAvatar id={routeRep.id} name={routeRep.name} color={routeRep.color} size={52} />
                    </>
                  }
                  onPick={(key) => go({ route: routeRep.id, seg: nav.seg, area: key, status: nav.status })}
                />
              ) : (
                <>
                  {/* صفحة المنطقة (أو نتايج البحث في الخط كله) - the area page (or the search results over the whole route) */}
                  {nav.area !== null && (() => {
                    const k = kpisOf(segRows.filter((r) => r.areaKey === nav.area));
                    const areaName = nav.area === "" ? "بدون منطقة" : all.find((r) => r.areaKey === nav.area)?.area ?? nav.area;
                    const setStatus = (st: Status | null) => go({ route: routeRep.id, seg: nav.seg, area: nav.area, status: nav.status === st ? null : st }, { replace: true });
                    return (
                      <>
                        <div className="shrink-0 flex flex-wrap items-center gap-3">
                          <Breadcrumb
                            items={[
                              { label: "👥 العملاء", onClick: () => go({}) },
                              { label: routeName, onClick: () => go({ route: routeRep.id, seg: nav.seg }) },
                              { label: `📍 ${areaName}` },
                            ]}
                          />
                        </div>
                        <div className="shrink-0 grid gap-3 max-[1599px]:gap-2 grid-cols-6">
                          <Kpi label="👥 العملاء" value={k.total} rep={null} selected={nav.status === null} onClick={() => setStatus(null)} />
                          <Kpi label="🟢 نشط" value={k.total - k.notActive - k.inactive} color="text-statusGreen" rep={null} selected={nav.status === "active"} onClick={() => setStatus("active")} />
                          <Kpi label="🟡 مش نشط" value={k.notActive} color="text-statusAmber" rep={null} selected={nav.status === "notActive"} onClick={() => setStatus("notActive")} />
                          <Kpi label="🔴 متوقف" value={k.inactive} color="text-statusRed" rep={null} selected={nav.status === "inactive"} onClick={() => setStatus("inactive")} />
                          <Kpi label="📦 باكت الشهر" value={k.packets} color="text-brandYellow" rep={null} selected={false} onClick={() => setStatus(null)} />
                          <Kpi label="💰 المديونية" value={k.debt} color="text-brandOrange" money rep={null} selected={nav.status === "debt"} onClick={() => setStatus("debt")} />
                        </div>
                        <div className="shrink-0 flex flex-wrap items-center gap-2">
                          {(["active", "notActive", "inactive", "new"] as Status[]).map((st) => (
                            <button key={st} type="button" className={chip(nav.status === st)} onClick={() => setStatus(st)}>
                              {statusLabel(st)}
                            </button>
                          ))}
                          <SearchSort query={query} setQuery={setQuery} sort={sort} setSort={setSort} />
                          <p className="shrink-0 text-gray-400 text-[13px] whitespace-nowrap">
                            ظاهر <N value={routeFiltered.length} className="text-white font-bold" /> من <N value={k.total} />
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectMode((v) => !v);
                              setPicked(new Set());
                            }}
                            aria-pressed={selectMode}
                            className={`ms-auto shrink-0 px-2.5 py-1 rounded-xl border text-[13px] font-bold ${selectMode ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder bg-card text-gray-300 hover:bg-white/5"}`}
                          >
                            ☑️ تحديد
                          </button>
                        </div>
                      </>
                    );
                  })()}
                  {selectMode && (
                    <div className="shrink-0 flex items-center gap-2 rounded-2xl border border-brandOrange/50 bg-brandOrange/10 px-3 py-1.5">
                      <span className="font-bold text-white">تم تحديد {formatNumber(picked.size)} عميل</span>
                      <button type="button" onClick={() => setPicked(new Set(routeFiltered.map((r) => r.id)))} className="px-3 py-0.5 rounded-xl border border-cardBorder text-gray-200 text-[13px]">
                        تحديد كل الظاهرين ({formatNumber(routeFiltered.length)})
                      </button>
                      <button
                        type="button"
                        disabled={picked.size === 0 || !basketData?.enabled}
                        onClick={() => void toBasket(Array.from(picked))}
                        className="px-3 py-0.5 rounded-xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white font-extrabold disabled:opacity-40"
                      >
                        ❌ للحذف
                      </button>
                      <MoveButton
                        ids={Array.from(picked)}
                        api={moveApi}
                        current={routeRep.id}
                        onDone={() => { setPicked(new Set()); setSelectMode(false); }}
                        className="px-3 py-0.5 rounded-xl border border-statusAmber/60 text-statusAmber font-extrabold disabled:opacity-40"
                        title="انقل العملاء المحددين لخط تاني"
                      >
                        🔀 نقل المحددين لـ…
                      </MoveButton>
                      {!basketData?.enabled && <span className="text-[12px] text-statusRed">{canEdit ? "DATABASE_URL مش متظبط" : "🔒 مشاهدة بس"}</span>}
                      <button type="button" onClick={() => { setSelectMode(false); setPicked(new Set()); }} className="ms-auto px-3 py-0.5 rounded-xl border border-cardBorder text-gray-300 text-[13px]">
                        إلغاء
                      </button>
                    </div>
                  )}
                  <div className="flex-1 min-h-[300px]">
                    <AreaGroups
                      rows={routeFiltered}
                      notes={notes}
                      inactiveDays={inactiveDays}
                      color={routeRep.color}
                      onOpen={selectMode ? togglePick : openCustomer}
                      selected={selectMode ? picked : undefined}
                      moveLabel={moveApi.label}
                    />
                  </div>
                </>
              )}
            </>
          )}
        </>
      );
    }
  } else if (data && nav.view) {
    // ===== صفحات كل العملاء: الكل / المناطق / جودة البيانات / التحليل / المش متظبطين - the all-customers pages =====
    const view = nav.view as GlobalView;
    const listed = view === "all" || view === "misfits";
    // فلتر الخط في المراجعة والسلة (rf) - the route filter on review / basket (rf)
    const rf = nav.rf && data.routes.some((r) => r.repId === nav.rf) ? nav.rf : null;
    const routeFilter = (view === "review" || view === "basket") && (
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className={chip(rf === null)} onClick={() => go({ view, rf: null }, { replace: true })}>
          كل الخطوط
        </button>
        {data.routes.map((rt) => {
          const rep = reps.get(rt.repId);
          const count = view === "review" ? reviewAll.perRoute.find((x) => x.repId === rt.repId)?.count ?? 0 : (basketData?.basket ?? []).filter((b) => b.route === rt.repId).length;
          return (
            <button
              key={rt.repId}
              type="button"
              onClick={() => go({ view, rf: rt.repId }, { replace: true })}
              className={chip(rf === rt.repId)}
              style={rf === rt.repId ? { borderColor: rep?.color, background: `${rep?.color}33` } : undefined}
            >
              {rt.name} · {rep?.name} <span className="font-numbers text-gray-400">{formatNumber(count)}</span>
            </button>
          );
        })}
      </div>
    );
    // مشاكل الخطوط المختارة، والعميل مرة واحدة بس في كل نوع - the chosen routes' problems, each customer once per type
    const reviewIssues = (() => {
      const routes = reviewAll.perRoute.filter((r) => rf === null || r.repId === rf);
      const merged = {} as ReturnType<typeof routeIssues>;
      for (const r of routes) {
        for (const [k, list] of Object.entries(r.issues) as [keyof typeof merged, CustomerRow[]][]) {
          const seen = new Set((merged[k] ?? []).map((x) => x.id));
          merged[k] = [...(merged[k] ?? []), ...list.filter((x) => !seen.has(x.id))];
        }
      }
      return merged;
    })();
    const basketList = basketRows.filter((r) => rf === null || basketRouteOf(r) === rf);
    const distTotal = view === "distributors" ? kpisOf(distributors) : null;
    body = (
      <>
        <div className="shrink-0 flex flex-wrap items-center gap-3">
          <BackButton onClick={() => go({})} label="رجوع للخطوط" />
          {globalSearch}
          <h1 className="text-[24px] font-extrabold text-white">{GLOBAL_TITLES[view]}</h1>
          {listed && <SearchSort query={query} setQuery={setQuery} sort={sort} setSort={setSort} />}
          {listed && filterChips}
          {routeFilter}
          {distTotal && basketData?.enabled && (
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setNewFor(MOVE_DIST);
              }}
              className="px-3 py-1 rounded-xl text-[14px] font-extrabold border border-statusGreen/50 bg-card text-statusGreen hover:bg-statusGreen/10"
            >
              ➕ موزع جديد
            </button>
          )}
          {distTotal && (
            <p className="ms-auto text-gray-400 text-[14px] whitespace-nowrap">
              <N value={distTotal.total} className="text-white font-bold" /> موزع · باكت الشهر{" "}
              <N value={distributors.reduce((t, r) => t + r.month.packets, 0)} className="text-brandYellow font-bold" /> · مديونية{" "}
              <N value={distTotal.debt} className="text-brandOrange font-bold" />
            </p>
          )}
          {listed && (
            <p className="ms-auto text-gray-400 text-[13px] whitespace-nowrap">
              ظاهر <N value={globalFiltered.length} className="text-white font-bold" /> من <N value={globalBase.length} /> عميل
            </p>
          )}
        </div>
        {view === "all" && <KpiRow rows={all} inactiveDays={inactiveDays} status={nav.status} onStatus={(s) => go({ view: "all", area: nav.area, status: s }, { replace: true })} split />}
        <div className="flex-1 min-h-0">
          {view === "all" && <TableView rows={globalFiltered} reps={reps} inactiveDays={inactiveDays} onOpen={openCustomer} moves={moveApi} />}
          {view === "newcustomers" && <NewCustomersView onOpen={openCustomer} known={rawById} />}
          {view === "changes" && changes.allowed && <CustomerChangesView onOpen={openCustomer} known={rawById} onDecided={() => void mutate()} />}
          {view === "distributors" && <DistributorsView rows={distributors} products={data.products} inactiveDays={inactiveDays} onOpen={openCustomer} />}
          {view === "review" && (
            <ReviewView
              issues={reviewIssues}
              reviewed={reviewed}
              reps={reps}
              repId={rf ?? ""}
              erpBase={data.erpCustomerBase}
              enabled={!!basketData?.enabled}
              onOpen={openCustomer}
              onBasket={toBasket}
              onReview={markReviewed}
              drafts={draftApi}
              moves={moveApi}
              moved={all.filter((r) => r.movedFrom !== undefined && (rf === null || r.repId === rf))}
              printHead={{ routeName: rf ? routeNames.get(rf) ?? rf : "كل الخطوط", repName: rf ? reps.get(rf)?.name : undefined, today: data.today }}
              sheet={sheetFor(rf)}
              routeOf={rf ? undefined : (r) => (r.repId ? routeNames.get(r.repId) ?? "" : sheetRepOf.has(r.id) ? `📄 ${routeNames.get(sheetRepOf.get(r.id)!) ?? ""}` : "")}
              header={
                // اللي لسه متسجلش في ERPNext في كل الخطوط + «🔁 جرّب تاني» - not written yet across all routes + retry
                <div className="shrink-0 flex flex-wrap items-center gap-3 rounded-2xl border border-cardBorder bg-card/80 px-3 py-2">
                  <span className="text-[13px] text-gray-400">كل تعديل بيتكتب في ERPNext على طول · «هيتحذفوا» مش بيتكتبوا</span>
                  {pendingOf(null).length > 0 ? (
                    <>
                      <span className="ms-auto text-[13px] font-bold text-statusAmber">
                        ⏳ <N value={pendingOf(null).length} className="font-extrabold" /> عميل لسه متسجلش
                      </span>
                      <button
                        type="button"
                        disabled={draftBusy}
                        onClick={() => retryRoute("")}
                        className="px-3 py-1.5 rounded-xl border border-statusAmber/60 text-statusAmber text-[14px] font-extrabold hover:bg-statusAmber/10 disabled:opacity-40"
                      >
                        {draftBusy ? "جاري التسجيل..." : "🔁 جرّب تاني"}
                      </button>
                    </>
                  ) : (
                    <span className="ms-auto text-[13px] font-bold text-statusGreen">✓ كله متسجل في ERPNext</span>
                  )}
                </div>
              }
            />
          )}
          {view === "basket" && (
            <RouteBasket repRemoved={repRemovedOf(rf)} onRepRestore={repRestore} onRepDelete={repDelete} unsynced={unsyncedOf(rf)} onRetry={retryIds} erpBase={data.erpCustomerBase} rows={basketList} tabsOf={basketTabs} enabled={!!basketData?.enabled} drafts={draftApi} moves={moveApi} onOpen={openForEdit} onKeep={keepInRoute} onToDelete={(ids) => void toBasket(ids)} onUnstate={(ids) => void restore(ids)} onDisable={disableInErp} routeName={(r) => routeNames.get(basketRouteOf(r)) ?? ""} dups={dupsOf(rf)} onDupOk={dupOk} onMerge={(k, d) => void mergeDup(k, d)} dupDecisions={dupDecisions} onDupRow={(ids, d, g) => void dupRow(ids, d, g)} reps={reps} onDupDelete={(l) => void dupDelete(l)} onMergeMany={mergeMany} linkedOf={linkedOf} />
          )}
          {view === "misfits" && <MisfitsView rows={globalFiltered} reps={reps} routes={routeNames} onOpen={openCustomer} moves={moveApi} />}
          {view === "areas" && <AreasView rows={all} reps={reps} onPick={(key) => go({ view: "all", area: key })} />}
          {view === "quality" && <QualityView rows={all} reps={reps} onOpen={openCustomer} />}
          {view === "insights" && insights && (
            <InsightsPanel inline insights={insights} scope="كل المناديب" repId="all" reps={reps} inactiveDays={inactiveDays} onPick={applyLink} onClose={() => go({})} />
          )}
        </div>
      </>
    );
  }

  return (
    <div data-canvas style={canvasStyle(fit)} className={mobile ? "m-root relative min-h-[100dvh] flex flex-col bg-background" : `${fit.scale ? "" : "relative h-screen "}flex flex-col overflow-hidden bg-background`}>
      {mobile && <MobileTabBar items={mobileNav} active="customers" />}
      {/* نفس خلفية وإضاءة الداشبورد - the dashboard's background and ambient light */}
      {ambient.enabled && (
        <div className="ambient-light" aria-hidden style={{ opacity: ambient.opacity }}>
          <span className="ambient-blob ambient-blob-1" />
          <span className="ambient-blob ambient-blob-2" />
          <span className="ambient-blob ambient-blob-3" />
        </div>
      )}

      {/* نفس هيدر الداشبورد (اللوجو والساعة وملء الشاشة و F) - the dashboard header */}
      <Header
        onNewCustomers={() => go({ view: "newcustomers" })}
        onCustomerChanges={() => go({ view: "changes" })}
        isConnected={!error}
        page={{ id: "customers", title: pillTitle }}
        besidePill={data ? <MonthPicker variant="header" value={selectedMonth} onChange={setSelectedMonth} loading={monthLoading} /> : undefined}
        actions={
          <>
            {/* "آخر تحديث" (بيستخبى لو المكان ضيق) ← التحديث؛ منتقي الشهر جنب حبة الصفحة (زي صفحة المناديب)
                Last updated (hidden when tight), then refresh; the month picker sits beside the page pill (like the reps page) */}
            {data && (
              <div className="flex items-center gap-3 max-[1599px]:gap-2">
                <span className="hdr-long text-gray-400 text-[13px] whitespace-nowrap">آخر تحديث {formatTime12(data.updatedAt)}</span>
                <button
                  type="button"
                  onClick={() => mutate()}
                  className="p-2 bg-background border border-cardBorder rounded-xl hover:bg-cardBorder transition-colors"
                  title="تحديث"
                  aria-label="تحديث"
                >
                  <RefreshCw className={`w-5 h-5 text-gray-300 ${isLoading || isValidating ? "animate-spin" : ""}`} />
                </button>
              </div>
            )}
          </>
        }
      />

      {!data ? (
        <div className="relative flex-1 flex flex-col items-center justify-center gap-3 text-gray-400 text-xl">
          {error ? (
            <>
              <p>⚠️ ERPNext مش بيرد دلوقتي</p>
              <button type="button" onClick={() => mutate()} className={chip(false)}>
                جرّب تاني
              </button>
            </>
          ) : (
            <CustomersSkeleton />
          )}
        </div>
      ) : (
        <main className={mobile ? "m-main relative flex-1 flex flex-col gap-3 px-3 pt-3" : "relative flex-1 min-h-0 flex flex-col gap-3 p-4 overflow-y-auto"}>
          {/* شيمر رفيع فوق وهو بيجيب الشهر الجديد (الأرقام القديمة باهتة شوية) - a thin shimmer while the new month loads (old numbers dimmed) */}
          {monthLoading && <div aria-hidden className="month-shimmer pointer-events-none sticky top-0 z-20 -mx-4 -mt-4 mb-[-4px] h-1 shrink-0" />}
          <div className={`contents ${monthLoading ? "[&>*]:opacity-60 [&>*]:transition-opacity" : ""}`}>{body}</div>
        </main>
      )}

      {syncToast && (
        <div
          role="status"
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-[80] max-w-[calc(92*var(--vw,1vw))] rounded-2xl border bg-card px-4 py-1.5 text-[14px] font-extrabold shadow-2xl ${
            syncToast.tone === "err" ? "border-statusRed/60 text-statusRed" : syncToast.tone === "warn" ? "border-statusAmber/60 text-statusAmber pointer-events-none" : "border-statusGreen/50 text-statusGreen pointer-events-none"
          }`}
        >
          {syncToast.text}
          {syncToast.tone === "err" && (
            <button type="button" onClick={() => setSyncToast(null)} className="ms-3 text-gray-400 hover:text-white" aria-label="اقفل">
              ✕
            </button>
          )}
        </div>
      )}
      {/* ✏️ شريط التعديلات اللي متحفظتش - the unsaved edits bar */}
      {staged.size > 0 && (
        <div role="status" className="fixed bottom-28 left-1/2 -translate-x-1/2 z-[86] flex items-center gap-3 rounded-2xl border border-statusAmber/70 bg-card px-4 py-2 shadow-2xl">
          <span className="text-[15px] font-extrabold text-statusAmber">✏️ {formatNumber(staged.size)} عميل متعدّل ومتحفظش</span>
          <button
            type="button"
            disabled={savingAll}
            onClick={async () => {
              setSavingAll(true);
              try {
                for (const id of Array.from(stagedRef.current.keys())) await draftApi.commit(id);
              } finally {
                setSavingAll(false);
              }
            }}
            className="px-3 py-1 rounded-xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white text-[14px] font-extrabold disabled:opacity-50"
          >
            {savingAll ? "جاري الحفظ..." : staged.size > 1 ? "💾 حفظ الكل" : "💾 حفظ"}
          </button>
          <button
            type="button"
            disabled={savingAll}
            onClick={() => window.confirm(`هتلغي تعديلات ${formatNumber(staged.size)} عميل؟`) && setStaged(new Map())}
            className="px-3 py-1 rounded-xl border border-cardBorder text-gray-300 text-[14px] font-bold hover:bg-white/5"
          >
            إلغاء الكل
          </button>
        </div>
      )}
      {undoToast && (
        <div role="status" className="fixed bottom-16 left-1/2 -translate-x-1/2 z-[85] flex items-center gap-3 rounded-2xl border border-sky-400/60 bg-card px-4 py-2 shadow-2xl">
          <span className="text-[15px] font-extrabold text-white">{undoToast.text}</span>
          <button
            type="button"
            onClick={() => {
              const u = undoToast.undo;
              setUndoToast(null);
              u();
            }}
            className="px-2.5 py-0.5 rounded-xl border border-statusAmber/60 text-statusAmber text-[14px] font-extrabold hover:bg-statusAmber/10"
          >
            ↶ تراجع
          </button>
        </div>
      )}
      {basketToast && (
        <div role="status" className="fixed bottom-16 left-1/2 -translate-x-1/2 z-[85] flex items-center gap-3 rounded-2xl border border-brandOrange/60 bg-card px-4 py-2 shadow-2xl">
          <span className="text-[15px] font-extrabold text-white">
            ❌ اتنقل لـ «هيتحذفوا»{basketToast.ids.length > 1 ? ` (${formatNumber(basketToast.ids.length)})` : ""}
          </span>
          <button
            type="button"
            onClick={() => {
              const ids = basketToast.ids;
              setBasketToast(null);
              void restore(ids);
            }}
            className="px-2.5 py-0.5 rounded-xl border border-statusAmber/60 text-statusAmber text-[14px] font-extrabold hover:bg-statusAmber/10"
          >
            ↶ تراجع
          </button>
        </div>
      )}
      {open && data && (
        <CustomerPanel
          key={open.id}
          row={open}
          reps={reps}
          inactiveDays={inactiveDays}
          tags={data.tags}
          note={notes[open.id] ?? null}
          notesEnabled={data.notesEnabled}
          onNoteSaved={onNoteSaved}
          onClose={closeCustomer}
          startEditing={editOnOpen}
          edit={basketData?.enabled ? { areas: draftApi.areas, routeAreas, moves: moveApi, routeKey: moveApi.keyOf(open), onSave: saveCustomer } : undefined}
        />
      )}
      {toFactory && <ToFactoryDialog rows={toFactory.rows} admin={changes.allowed} onDone={toFactory.done} />}
      {/* ➕ عميل جديد - a new customer */}
      {newFor !== null && data && (
        <div className="fixed inset-0 below-hdr z-[60] flex items-center justify-center bg-black/70 p-3" onClick={() => !creating && setNewFor(null)} role="dialog" aria-modal="true" aria-label="عميل جديد">
          <div className="w-[min(760px,calc(96*var(--vw,1vw)))] max-h-full overflow-y-auto rounded-2xl border border-cardBorder bg-card p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="mb-4 text-[22px] font-extrabold text-white">
              ➕ عميل جديد — <span className="text-brandOrange">{moveApi.label(newFor)}</span>
            </h2>
            <CustomerEditForm
              initial={{ name: "", mobile: "", area: "", governorate: "", address: "", segment: newFor === MOVE_DIST ? "جملة" : "قطاعي", route: newFor }}
              areas={draftApi.areas}
              routeAreas={routeAreas}
              moves={moveApi}
              mode="create"
              busy={creating}
              error={createError}
              onSave={(v) => void createCustomer(v)}
              onCancel={() => {
                setNewFor(null);
                setCreateError(null);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
