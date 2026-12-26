"use client";

// 🆕 العملاء الجدد (من تطبيق المناديب): كروت التأكيد (الخريطة، التحذيرات، أول فاتورة) بفلاتر المندوب / الشهر / الحالة، وتاب
// «💰 عمولة العملاء الجدد» لكل مندوب في الشهر + PDF / Excel. القرار للأدمن بس، والعمولة تقرير من غير أي قيد
// New customers (from the reps' app): approval cards (map, flags, first invoice) filtered by rep / month / status, and the
// "new-customer commission" tab per rep per month + PDF / Excel. Only the admin decides; the commission is a report, no entries
import { useEffect, useMemo, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import { cairoDateOf, cairoTimeOf, cairoToday, lastMonths } from "@/lib/cairo-day";
import { commissionOfFirst, earnsCommission, mapEmbed, mapsLink, NEW_CUSTOMERS, STATUS_TEXT, type NewCustomerRow, type NewCustomersPayload, type NewCustomerStatus } from "@/lib/new-customers-types";
import { usePolling } from "@/lib/usePolling";
import CommissionReport from "./NewCustomersCommission";

const API = "/api/customers/new";
async function call<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" }).catch(() => null);
  if (!res) throw new Error("مفيش اتصال — جرب تاني");
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "حصلت مشكلة — جرب تاني");
  return data;
}
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
export const monthText = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
export const dmy = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}/${d.slice(0, 4)}`;
export const num = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const REPS = dashboardConfig.sales.reps;
export const repColor = (id: string) => (dashboardConfig.customers.repColors as Record<string, string>)[id] ?? "#FF7A00";
export const selectCls = "h-11 rounded-xl border border-cardBorder bg-background px-3 text-[16px] font-bold text-white outline-none focus:border-brandOrange";
const TABS: { id: NewCustomerStatus | "all"; label: string; on: string }[] = [
  { id: "pending", label: "⏳ مستني", on: "border-statusAmber bg-statusAmber/15 text-statusAmber" },
  { id: "approved", label: "✅ تمام", on: "border-statusGreen bg-statusGreen/15 text-statusGreen" },
  { id: "rejected", label: "❌ مرفوض", on: "border-statusRed bg-statusRed/15 text-statusRed" },
  { id: "all", label: "الكل", on: "border-brandOrange bg-brandOrange/15 text-brandOrange" },
];

export default function NewCustomersView({ onOpen, known }: { onOpen: (id: string) => void; known: { has(id: string): boolean } }) {
  const { data, error, mutate } = usePolling<NewCustomersPayload>(API, (u) => call(u), 60_000, true);
  const [tab, setTab] = useState<"list" | "commission">("list");
  const [status, setStatus] = useState<NewCustomerStatus | "all">("pending");
  const [rep, setRep] = useState("");
  const [month, setMonth] = useState("");
  const [toast, setToast] = useState<{ text: string; bad: boolean } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const base = useMemo(() => rows.filter((r) => (!rep || r.repId === rep) && (!month || r.day.startsWith(month))), [rows, rep, month]);
  const shown = base.filter((r) => status === "all" || r.status === status);
  const months = useMemo(() => Array.from(new Set([cairoToday().slice(0, 7), ...rows.map((r) => r.day.slice(0, 7))])).sort().reverse(), [rows]);

  const decide = async (r: NewCustomerRow, action: "approve" | "reject", reason: string): Promise<boolean> => {
    try {
      const res = await call<{ warning: string | null }>(API, { id: r.id, from: r.status, action, reason });
      setToast(res.warning ? { text: `⚠️ ${res.warning}`, bad: true } : { text: action === "approve" ? `✅ «${r.name}» اتأكد` : `❌ «${r.name}» اترفض كعميل جديد`, bad: false });
      return true;
    } catch (e) {
      setToast({ text: `⚠️ ${e instanceof Error ? e.message : "حصلت مشكلة"}`, bad: true });
      return false;
    } finally {
      void mutate();
    }
  };
  const top = (on: boolean) => `h-11 rounded-xl border px-4 text-[16px] font-extrabold whitespace-nowrap ${on ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-card text-gray-300"}`;
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <button type="button" aria-pressed={tab === "list"} onClick={() => setTab("list")} className={top(tab === "list")}>🆕 طلبات التأكيد</button>
        <button type="button" aria-pressed={tab === "commission"} onClick={() => setTab("commission")} className={top(tab === "commission")}>💰 عمولة العملاء الجدد</button>
        {data && !data.salesOk && <span className="text-[14px] font-bold text-statusAmber">⚠️ ERPNext مش بيرد — الفواتير والعمولة مش ظاهرين دلوقتي</span>}
      </div>
      {!data ? (
        <p className="py-10 text-center text-[17px] text-gray-400">{error ? `⚠️ ${error instanceof Error ? error.message : "حصلت مشكلة"}` : "جاري التحميل…"}</p>
      ) : tab === "commission" ? (
        <CommissionReport rows={rows} salesOk={data.salesOk} />
      ) : (
        <>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {TABS.map((t) => (
              <button key={t.id} type="button" aria-pressed={status === t.id} onClick={() => setStatus(t.id)} className={`h-11 rounded-full border px-3.5 text-[15px] font-bold whitespace-nowrap ${status === t.id ? t.on : "border-cardBorder bg-card text-gray-300"}`}>
                {t.label} <span className="font-numbers">{t.id === "all" ? base.length : base.filter((r) => r.status === t.id).length}</span>
              </button>
            ))}
            <select aria-label="المندوب" value={rep} onChange={(e) => setRep(e.target.value)} className={selectCls}>
              <option value="">كل المناديب</option>
              {REPS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <select aria-label="الشهر" value={month} onChange={(e) => setMonth(e.target.value)} className={selectCls}>
              <option value="">كل الشهور</option>
              {months.map((m) => <option key={m} value={m}>{monthText(m)}</option>)}
            </select>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pb-4">
            {shown.length === 0 ? (
              <p className="py-10 text-center text-[17px] text-gray-400">{status === "pending" ? "✓ مفيش عملاء جداد مستنيين" : "مفيش عملاء هنا"}</p>
            ) : (
              <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
                {shown.map((r) => <Card key={r.id} r={r} canDecide={data.canDecide} salesOk={data.salesOk} onDecide={decide} onOpen={known.has(r.customerId) ? () => onOpen(r.customerId) : undefined} />)}
              </div>
            )}
          </div>
        </>
      )}
      {toast && (
        <div role="status" className={`fixed bottom-24 left-1/2 z-[120] w-max max-w-[92vw] -translate-x-1/2 rounded-2xl border px-4 py-3 text-[16px] font-bold shadow-2xl lg:bottom-8 ${toast.bad ? "border-statusRed bg-[#2a1216] text-white" : "border-statusGreen bg-[#0f2419] text-white"}`}>{toast.text}</div>
      )}
    </div>
  );
}

function Card({ r, canDecide, salesOk, onDecide, onOpen }: { r: NewCustomerRow; canDecide: boolean; salesOk: boolean; onDecide: (r: NewCustomerRow, a: "approve" | "reject", reason: string) => Promise<boolean>; onOpen?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [change, setChange] = useState(false);
  const [reason, setReason] = useState("");
  const [map, setMap] = useState(r.status === "pending");
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const run = async (a: "approve" | "reject") => {
    if (busy) return;
    setBusy(true);
    const ok = await onDecide(r, a, a === "reject" ? reason.trim() : "");
    if (!alive.current) return;
    setBusy(false);
    if (!ok) return;
    setRejecting(false);
    setChange(false);
    setReason("");
  };
  const tone = r.status === "approved" ? "border-statusGreen/50" : r.status === "rejected" ? "border-statusRed/50" : "border-statusAmber/60";
  const text = r.status === "approved" ? "text-statusGreen" : r.status === "rejected" ? "text-statusRed" : "text-statusAmber";
  const deciding = canDecide && (r.status === "pending" || change);
  return (
    <article className={`flex flex-col gap-2.5 rounded-2xl border bg-card p-3.5 ${tone}`}>
      <p className={`text-[14px] font-extrabold ${text}`}>{STATUS_TEXT[r.status]}</p>
      <div>
        {onOpen ? (
          <button type="button" onClick={onOpen} className="min-h-[32px] text-start text-[20px] font-extrabold leading-tight text-white hover:underline">{r.name}</button>
        ) : (
          <p className="text-[20px] font-extrabold leading-tight text-white">{r.name}</p>
        )}
        <p className="mt-0.5 text-[15px] text-gray-300">
          <span className="font-numbers" dir="ltr">{r.phone ?? "من غير موبايل"}</span> · {r.type}
        </p>
        <p className="text-[15px] text-gray-300">📍 {r.area} — {r.address}</p>
        <p className="text-[14px] text-gray-400">
          المندوب <b style={{ color: repColor(r.repId) }}>{r.repName}</b> · <span className="font-numbers">{dmy(cairoDateOf(r.createdAt))} {cairoTimeOf(r.createdAt)}</span>
        </p>
      </div>
      {r.near.map((n) => (
        <p key={n.id} className="rounded-xl border border-statusAmber/60 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">
          ⚠️ في عميل متسجل قريب جداً: {n.name} (<span className="font-numbers">{n.meters}</span> م)
        </p>
      ))}
      <div className="overflow-hidden rounded-xl border border-cardBorder">
        {map && <iframe title={`خريطة ${r.name}`} src={mapEmbed(r.gps)} loading="lazy" className="block h-44 w-full" />}
        <div className="flex flex-wrap items-center gap-2 bg-background/70 px-3 py-2">
          <span className="me-auto text-[14px] text-gray-300">الدقة ± <span className="font-numbers">{r.gps.accuracy}</span> م</span>
          {!map && <button type="button" onClick={() => setMap(true)} className="min-h-[44px] rounded-lg border border-cardBorder px-3 text-[14px] font-bold text-gray-200">🗺️ الخريطة</button>}
          <a href={mapsLink(r.gps)} target="_blank" rel="noreferrer" className="flex min-h-[44px] items-center gap-1 rounded-lg border border-sky-400/50 px-3 text-[14px] font-bold text-sky-300">
            <MapPin size={16} /> افتح على الخرائط
          </a>
        </div>
      </div>
      <p className="text-[15px] text-gray-200">
        🧾 أول فاتورة:{" "}
        {r.first ? (
          <>
            <b className="font-numbers">{dmy(r.first.date)}</b> · <b className="font-numbers text-brandYellow">{num(r.first.packets)}</b> باكت{r.first.returned > 0 && <span className="text-gray-400"> (بعد مرتجع {num(r.first.returned)})</span>} · <b className="font-numbers">{num(r.first.amount)}</b> ج.م
            <span className="block font-numbers text-[13px] text-gray-400" dir="ltr">{r.first.invoice}</span>
          </>
        ) : (
          <span className="text-gray-400">{salesOk ? "لسه مفيش" : "—"}</span>
        )}
      </p>
      {r.status !== "rejected" && (
        <p className="text-[14px] text-gray-400">
          {!earnsCommission(r) ? `متسجل قبل ${dmy(NEW_CUSTOMERS.commissionFrom)} — من غير عمولة` : r.first ? <>💰 عمولة المندوب: <b className="font-numbers text-statusGreen">{num(commissionOfFirst(r))}</b> ج.م{r.status === "pending" && " (بعد التأكيد)"}</> : "💰 العمولة على أول فاتورة"}
        </p>
      )}
      {r.decidedAt && (
        <p className="text-[14px] text-gray-400">
          {r.decidedBy} · <span className="font-numbers">{dmy(cairoDateOf(r.decidedAt))} {cairoTimeOf(r.decidedAt)}</span>
          {r.reason && <span className="block text-gray-200">السبب: {r.reason}</span>}
        </p>
      )}
      {deciding && !rejecting && (
        <div className="grid grid-cols-2 gap-2">
          {r.status !== "approved" && <button type="button" disabled={busy} onClick={() => run("approve")} className="h-12 rounded-xl bg-statusGreen text-[17px] font-extrabold text-black disabled:opacity-50">{busy ? "…" : "✅ تمام"}</button>}
          {r.status !== "rejected" && <button type="button" disabled={busy} onClick={() => setRejecting(true)} className="h-12 rounded-xl border border-statusRed bg-statusRed/10 text-[17px] font-extrabold text-statusRed disabled:opacity-50">❌ مش تمام</button>}
        </div>
      )}
      {deciding && rejecting && (
        <div className="flex flex-col gap-2">
          <input autoFocus value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="سبب الرفض" aria-label="سبب الرفض" className="h-12 rounded-xl border border-cardBorder bg-background px-3 text-[16px] text-white outline-none focus:border-statusRed" />
          <p className="text-[13px] text-gray-400">مفيش عمولة عميل جديد. العميل ومبيعاته بيفضلوا زي ما هما.</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy || !reason.trim()} onClick={() => run("reject")} className="h-12 rounded-xl bg-statusRed text-[16px] font-extrabold text-white disabled:opacity-45">{busy ? "…" : "❌ أكّد الرفض"}</button>
            <button type="button" disabled={busy} onClick={() => setRejecting(false)} className="h-12 rounded-xl border border-cardBorder text-[16px] font-bold text-gray-300">رجوع</button>
          </div>
        </div>
      )}
      {canDecide && r.status !== "pending" && !rejecting && (
        <button type="button" onClick={() => setChange((c) => !c)} className="min-h-[44px] self-start text-[14px] font-bold text-gray-400 underline">{change ? "سيبه زي ما هو" : "غيّر القرار"}</button>
      )}
    </article>
  );
}

// شهور العمولة: من شهر البداية لحد الشهر الحالي - the commission's months: from the start up to the current month
export const commissionMonths = () => {
  const start = NEW_CUSTOMERS.commissionFrom.slice(0, 7);
  const list = lastMonths(36).filter((m) => m >= start);
  return list.length ? list : [start];
};
