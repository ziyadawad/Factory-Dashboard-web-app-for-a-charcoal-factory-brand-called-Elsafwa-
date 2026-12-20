"use client";

// 🛎️ "طلبات العملاء" من صفحة الأسعار (/prices): تاب لكل خط + "مناطق أخرى"، وكل تاب بعدد الجديد بتاعه واسم المندوب.
// صندوق وارد بس (Neon): مفيش حاجة بتتعمل في ERPNext، ومفيش مسح. لينك المبيعات بيعلّم "اتنفذ" بس، والإلغاء من الداشبورد
// Customer orders from the prices page: a tab per line + "other areas", each with its count of new ones and its rep.
// An inbox only (Neon): nothing is created in ERPNext and nothing is deleted. The sales share link may only mark
// "handled"; cancelling is for the main dashboard
import { useCallback, useEffect, useRef, useState } from "react";
import { MapPin, Phone, RefreshCw, X } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import { toEnglishDigits } from "@/lib/format";
import { badgeText, ORDERS_REFRESH_MS, ORDERS_URL, ordersFetcher } from "@/lib/order-alerts";
import type { OrderRequest, OrderSummary } from "@/lib/order-requests";
import { usePolling } from "@/lib/usePolling";

const OTHER_LINE = dashboardConfig.prices.orders.otherLine;
const TABS = [
  ...dashboardConfig.customers.routes.map((r) => ({ line: r.name, rep: dashboardConfig.sales.reps.find((x) => x.id === r.repId)?.name ?? "" })),
  { line: OTHER_LINE, rep: "" },
];
const FILTERS = [
  { id: "new", label: "جديد" },
  { id: "handled", label: "اتنفذ" },
  { id: "all", label: "الكل" },
] as const;
type Filter = (typeof FILTERS)[number]["id"];

const n0 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const stamp = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Cairo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
function ago(iso: string, now: number): string {
  const min = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (min < 1) return "دلوقتي";
  if (min < 60) return `من ${min} دقيقة`;
  const h = Math.floor(min / 60);
  if (h < 24) return h === 1 ? "من ساعة" : h === 2 ? "من ساعتين" : `من ${h} ${h <= 10 ? "ساعات" : "ساعة"}`;
  const d = Math.floor(h / 24);
  return d === 1 ? "من يوم" : d === 2 ? "من يومين" : `من ${d} ${d <= 10 ? "أيام" : "يوم"}`;
}
// المصدر المسجل ← كلام مفهوم - the stored source in words
const byText = (by: string | null) => (by === "share:sales" ? "لينك المبيعات" : by ?? "");

export default function OrderRequestsPanel({ summary, canCancel, onClose, onChanged }: { summary: OrderSummary | undefined; canCancel: boolean; onClose: () => void; onChanged: () => void }) {
  const counts = summary?.byLine ?? {};
  // بيفتح على أول خط عنده طلب جديد - opens on the first line with a new request
  const [tab, setTab] = useState(() => (TABS.find((t) => counts[t.line]) ?? TABS[0]).line);
  const [filter, setFilter] = useState<Filter>("new");
  const [busy, setBusy] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const list = usePolling<{ requests: OrderRequest[]; more: boolean }>(`${ORDERS_URL}?status=${filter}`, ordersFetcher, ORDERS_REFRESH_MS, true);
  const shown = list.data?.requests.filter((r) => r.line === tab);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  // الشارة اتغيرت (طلب جديد أو اتنفذ من مكان تاني): القايمة تتحدث معاها - the badge changed: the list refreshes with it
  const ids = (summary?.ids ?? []).join(",");
  const { mutate } = list;
  const lastIds = useRef(ids);
  useEffect(() => {
    if (lastIds.current === ids) return;
    lastIds.current = ids;
    mutate();
  }, [ids, mutate]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const decide = useCallback(
    async (r: OrderRequest, action: "handled" | "cancelled") => {
      setBusy(r.id);
      setMsg(null);
      try {
        const res = await fetch(ORDERS_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, id: r.id }) });
        const out = await res.json().catch(() => ({}));
        setMsg(res.ok ? { text: action === "handled" ? `✅ طلب رقم ${r.id} اتعلّم "اتنفذ"` : `❌ طلب رقم ${r.id} اتلغى`, ok: true } : { text: String(out.error ?? `HTTP ${res.status}`), ok: false });
        if (res.ok) setCancelling(null);
      } catch {
        setMsg({ text: "مفيش نت — جرب تاني", ok: false });
      } finally {
        setBusy(null);
        mutate();
        onChanged();
      }
    },
    [mutate, onChanged]
  );

  const btn = "rounded-xl border px-3 py-1.5 text-[15px] font-extrabold whitespace-nowrap disabled:opacity-40";

  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/70 p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="طلبات العملاء">
      <div className="relative w-full max-w-[1200px] h-full flex flex-col rounded-2xl border border-cardBorder bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-cardBorder px-5 py-3 flex-wrap">
          <h2 className="text-[24px] font-extrabold text-white">🛎️ طلبات العملاء</h2>
          <span className="text-[14px] text-gray-400">من صفحة الأسعار</span>
          <span className="flex-1" />
          <div className="flex gap-1 rounded-xl border border-cardBorder bg-background p-1" role="group" aria-label="الحالة">
            {FILTERS.map((f) => (
              <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => (setFilter(f.id), setCancelling(null))} className={`rounded-lg px-4 py-1 text-[15px] font-bold ${filter === f.id ? "bg-brandOrange text-white" : "text-gray-300 hover:text-white"}`}>
                {f.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => (mutate(), onChanged())} aria-label="تحديث" className="p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white">
            <RefreshCw className={`w-5 h-5 ${list.isValidating ? "animate-spin" : ""}`} />
          </button>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-5 gap-2 px-5 pt-3" role="tablist" aria-label="الخطوط">
          {TABS.map((t) => (
            <button
              key={t.line}
              type="button"
              role="tab"
              aria-selected={tab === t.line}
              onClick={() => (setTab(t.line), setCancelling(null))}
              className={`relative rounded-xl border px-2 py-1.5 text-center ${tab === t.line ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background text-gray-300 hover:text-white"}`}
            >
              <span className="block text-[17px] font-extrabold leading-relaxed">{t.line}</span>
              <span className="block truncate text-[13px] leading-relaxed text-gray-400">{t.rep ? toEnglishDigits(t.rep) : "من غير مندوب"}</span>
              {counts[t.line] > 0 && <span className="absolute -top-2 -start-1 min-w-[24px] h-[24px] px-1.5 rounded-full bg-statusRed text-white text-[14px] font-extrabold font-numbers grid place-items-center">{badgeText(counts[t.line])}</span>}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-3" role="tabpanel" aria-label={tab}>
          {msg && (
            <p role="status" className={`rounded-xl border px-4 py-2 text-[16px] font-bold ${msg.ok ? "border-statusGreen/60 bg-statusGreen/10 text-statusGreen" : "border-statusRed/60 bg-statusRed/10 text-statusRed"}`}>
              {msg.text}
            </p>
          )}
          {list.error && <p className="text-center text-statusRed text-lg py-4">{String(list.error.message ?? list.error)}</p>}
          {!list.data && !list.error && <p className="text-center text-gray-400 text-lg py-10">جاري التحميل…</p>}
          {shown?.length === 0 && <p className="text-center text-gray-400 text-lg py-10">مفيش طلبات {filter === "new" ? "جديدة " : filter === "handled" ? "اتنفذت " : ""}في {tab}</p>}
          {shown?.map((r) => (
            <article key={r.id} className={`rounded-2xl border bg-background/50 p-4 flex flex-col gap-3 ${r.status === "new" ? "border-brandOrange/60" : "border-cardBorder"}`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span dir="ltr" className="font-numbers text-[15px] text-gray-400">#{r.id}</span>
                <h3 className="text-[20px] font-extrabold text-white break-words min-w-0">{r.name}</h3>
                <span className="text-[14px] text-gray-400" title={stamp(r.createdAt)}>
                  {ago(r.createdAt, now)}
                </span>
                {r.status !== "new" && (
                  <span className={`rounded-full border px-3 text-[14px] font-bold ${r.status === "handled" ? "border-statusGreen/60 text-statusGreen" : "border-statusRed/60 text-statusRed"}`}>
                    {r.status === "handled" ? "✅ اتنفذ" : "❌ ملغي"}
                    {r.handledAt && (
                      <>
                        {" "}
                        — {byText(r.handledBy)} <span className="font-numbers">{stamp(r.handledAt)}</span>
                      </>
                    )}
                  </span>
                )}
                <span className="flex-1" />
                <span dir="ltr" className="font-numbers text-[18px] font-bold text-white">
                  {r.phone}
                </span>
                <a href={`tel:+2${r.phone}`} className={`${btn} border-brandOrange/70 bg-brandOrange/10 text-brandOrange`} aria-label={`اتصل ${r.phone}`}>
                  <Phone className="inline w-4 h-4 -mt-0.5" /> اتصل
                </a>
                <a href={`https://wa.me/2${r.phone}`} target="_blank" rel="noopener noreferrer" className={`${btn} border-statusGreen/70 bg-statusGreen/10 text-statusGreen`} aria-label={`واتساب ${r.phone}`}>
                  واتساب
                </a>
              </div>
              <p className="text-[16px] text-gray-200 break-words">
                <MapPin className="inline w-4 h-4 -mt-1 text-brandOrange" /> <b>{r.area}</b> — {r.address}
              </p>
              <ul className="flex flex-wrap gap-2">
                {r.items.map((i) => (
                  <li key={i.id} className="rounded-xl border border-cardBorder bg-card px-3 py-1 text-[16px] text-gray-200">
                    {i.name} × <b className="font-numbers text-white">{n0(i.qty)}</b>
                  </li>
                ))}
              </ul>
              {r.notes && <p className="rounded-xl bg-card px-3 py-2 text-[15px] text-statusAmber break-words">📝 {r.notes}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[20px] font-extrabold text-brandOrange">
                  <span className="font-numbers">{n0(r.total)}</span> ج.م
                </span>
                <span className="flex-1" />
                {cancelling === r.id ? (
                  <>
                    <span className="text-[15px] font-bold text-statusRed">تلغي الطلب ده؟</span>
                    <button type="button" disabled={busy !== null} onClick={() => decide(r, "cancelled")} className={`${btn} border-statusRed/70 bg-statusRed/15 text-statusRed`}>
                      {busy === r.id ? "…" : "❌ تأكيد الإلغاء"}
                    </button>
                    <button type="button" disabled={busy !== null} onClick={() => setCancelling(null)} className={`${btn} border-cardBorder text-gray-300`}>
                      رجوع
                    </button>
                  </>
                ) : (
                  <>
                    {r.status === "new" && (
                      <button type="button" disabled={busy !== null} onClick={() => decide(r, "handled")} className={`${btn} border-statusGreen/70 bg-statusGreen/15 text-statusGreen`}>
                        {busy === r.id ? "…" : "✅ تم التواصل / اتنفذ"}
                      </button>
                    )}
                    {canCancel && r.status !== "cancelled" && (
                      <button type="button" disabled={busy !== null} onClick={() => setCancelling(r.id)} className={`${btn} border-statusRed/60 text-statusRed`}>
                        ❌ إلغاء
                      </button>
                    )}
                  </>
                )}
              </div>
            </article>
          ))}
          {list.data?.more && <p className="text-center text-[14px] text-gray-400">ظاهر آخر {list.data.requests.length} طلب بس</p>}
        </div>
      </div>
    </div>
  );
}
