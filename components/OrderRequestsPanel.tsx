"use client";

// 🛎️ "طلبات العملاء" من صفحة الأسعار (/prices): تاب لكل خط + "مناطق أخرى"، وكل تاب بعدد الجديد بتاعه واسم المندوب.
// صندوق وارد بس (Neon): مفيش حاجة بتتعمل في ERPNext، ومفيش مسح. الحالة: اتبعت ← اتأكد ← في الطريق (مع مندوب) ← اتسلّم، أو اتلغى،
// والعميل بيشوفها على /prices. لينك المبيعات بيغيّر الحالة بس من غير إلغاء
// Customer orders from the prices page: a tab per line + "other areas", each with its count of new ones and its rep.
// An inbox only (Neon): nothing is created in ERPNext and nothing is deleted. Status: sent → confirmed → on the way (with a
// rep) → delivered, or cancelled; the customer sees it on /prices. The sales share link changes status but can't cancel
import { useAllowed } from "@/lib/share-context";
import { useCallback, useEffect, useRef, useState } from "react";
import { MapPin, Phone, RefreshCw } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import { toEnglishDigits } from "@/lib/format";
import { badgeText, ORDERS_REFRESH_MS, ORDERS_URL, ordersFetcher } from "@/lib/order-alerts";
import type { OrderAction, OrderRequest, OrderStatus, OrderSummary } from "@/lib/order-requests";
import { usePolling } from "@/lib/usePolling";
import { inPreview } from "@/lib/view-as-client";

const OTHER_LINE = dashboardConfig.prices.orders.otherLine;
const REPS = dashboardConfig.sales.reps.map((r) => ({ id: r.id, name: r.name }));
const TABS = [
  ...dashboardConfig.customers.routes.map((r) => ({ line: r.name, repId: r.repId, rep: REPS.find((x) => x.id === r.repId)?.name ?? "" })),
  { line: OTHER_LINE, repId: "", rep: "" },
];
const FILTERS = [
  { id: "new", label: "📝 جديد" },
  { id: "confirmed", label: "✅ اتأكد" },
  { id: "shipping", label: "🚚 في الطريق" },
  { id: "delivered", label: "📦 اتسلّم" },
  { id: "cancelled", label: "❌ ملغي" },
  { id: "all", label: "الكل" },
] as const;
const STATUS: Record<OrderStatus, { label: string; cls: string }> = {
  new: { label: "📝 اتبعت", cls: "border-brandOrange/60 text-brandOrange" },
  confirmed: { label: "✅ اتأكد", cls: "border-sky-400/60 text-sky-300" },
  shipping: { label: "🚚 في الطريق", cls: "border-statusAmber/60 text-statusAmber" },
  delivered: { label: "📦 اتسلّم", cls: "border-statusGreen/60 text-statusGreen" },
  cancelled: { label: "❌ اتلغى", cls: "border-statusRed/60 text-statusRed" },
};
const DONE: Record<OrderAction, string> = { confirmed: "اتأكد", shipping: "في الطريق", delivered: "اتسلّم", cancelled: "اتلغى" };
// اتوجّه للخط ده إزاي - how it got to this line
const ROUTED: Record<NonNullable<OrderRequest["routed"]>, string> = { area: "اتوجّه بالمنطقة", governorate: "اتوجّه بالمحافظة", other: "منطقة من غير خط" };
const repName = (id: string | null) => REPS.find((r) => r.id === id)?.name ?? "";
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

export default function OrderRequestsPanel({ active, summary, canCancel: cancelOn, onChanged, focus }: { active: boolean; summary: OrderSummary | undefined; canCancel: boolean; onChanged: () => void; focus: number }) {
  const allowed = useAllowed("orders");
  const canCancel = cancelOn && allowed;
  const counts = summary?.byLine ?? {};
  // بيفتح على أول خط عنده طلب جديد - opens on the first line with a new request
  const [tab, setTab] = useState(() => (TABS.find((t) => counts[t.line]) ?? TABS[0]).line);
  const [filter, setFilter] = useState<Filter>("new");
  // الملخص وصل بعد ما الصفحة اتفتحت / الجرس اتضغط: أول خط عنده جديد - the summary came after the page opened, or the bell was tapped: the first line with a new one
  const placed = useRef(-1);
  useEffect(() => {
    if (!active || !summary || placed.current === focus) return;
    if (focus) setFilter("new");
    placed.current = focus;
    const line = summary.unopenedLine ?? TABS.find((t) => summary.byLine[t.line])?.line;
    if (line) setTab(line);
  }, [active, summary, focus]);
  const [busy, setBusy] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState<number | null>(null);
  const [shipping, setShipping] = useState<number | null>(null); // بيختار المندوب - picking the rep
  const [repPick, setRepPick] = useState("");
  const [moving, setMoving] = useState<number | null>(null); // بيختار خط تاني - picking another line
  const [linePick, setLinePick] = useState("");
  const [reason, setReason] = useState("");
  const closeForms = () => (setCancelling(null), setShipping(null), setMoving(null));
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const list = usePolling<{ requests: OrderRequest[]; more: boolean }>(`${ORDERS_URL}?status=${filter}`, ordersFetcher, ORDERS_REFRESH_MS, active);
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
  // 🔴 الجديد اللي بان قدامه = اتفتح (الرقم الأحمر بيقل عنده هو بس) - new ones shown to him = opened (the red badge drops, for him only)
  const opened = useRef(new Set<number>());
  const fresh = active ? (shown ?? []).filter((r) => r.status === "new" && !opened.current.has(r.id)).map((r) => r.id).join(",") : "";
  useEffect(() => {
    if (!fresh || inPreview()) return;
    const t = window.setTimeout(() => {
      if (document.visibilityState !== "visible") return;
      const list = fresh.split(",").map(Number);
      list.forEach((id) => opened.current.add(id));
      fetch(ORDERS_URL, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ opened: list }) })
        .then((r) => {
          if (!r.ok) throw new Error();
          onChanged();
        })
        .catch(() => list.forEach((id) => opened.current.delete(id)));
    }, 1500);
    return () => window.clearTimeout(t);
  }, [fresh, onChanged]);

  const decide = useCallback(
    async (r: OrderRequest, action: OrderAction | "move", extra: { rep?: string; reason?: string; line?: string } = {}) => {
      setBusy(r.id);
      setMsg(null);
      try {
        const res = await fetch(ORDERS_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, id: r.id, ...extra }) });
        const out = await res.json().catch(() => ({}));
        setMsg(res.ok ? { text: `طلب ${r.code ?? `#${r.id}`}: ${action === "move" ? `اتنقل لـ ${extra.line}` : DONE[action]}`, ok: true } : { text: String(out.error ?? `HTTP ${res.status}`), ok: false });
        if (res.ok) {
          setCancelling(null);
          setShipping(null);
          setMoving(null);
          setReason("");
        }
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
      <section aria-label="طلبات العملاء" data-orders className="flex h-full min-h-0 w-full flex-col rounded-2xl border border-cardBorder bg-card max-[1023px]:h-auto">
        <div className="flex items-center gap-3 border-b border-cardBorder px-5 py-3 flex-wrap">
          <h2 className="text-[24px] font-extrabold text-white">🛎️ طلبات العملاء</h2>
          <span className="text-[14px] text-gray-400">من صفحة الأسعار</span>
          <span className="flex-1" />
          <div className="flex gap-1 rounded-xl border border-cardBorder bg-background p-1 max-[639px]:flex-wrap" role="group" aria-label="الحالة">
            {FILTERS.map((f) => (
              <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => (setFilter(f.id), closeForms())} className={`rounded-lg px-3 py-1 text-[15px] font-bold whitespace-nowrap ${filter === f.id ? "bg-brandOrange text-white" : "text-gray-300 hover:text-white"}`}>
                {f.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => (mutate(), onChanged())} aria-label="تحديث" className="p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white">
            <RefreshCw className={`w-5 h-5 ${list.isValidating ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="grid grid-cols-5 gap-2 px-5 pt-3 max-[639px]:grid-cols-2 max-[639px]:gap-y-3 max-[639px]:px-3" role="tablist" aria-label="الخطوط">
          {TABS.map((t) => (
            <button
              key={t.line}
              type="button"
              role="tab"
              aria-selected={tab === t.line}
              onClick={() => (setTab(t.line), closeForms())}
              className={`relative rounded-xl border px-2 py-1.5 text-center ${tab === t.line ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background text-gray-300 hover:text-white"}`}
            >
              <span className="block text-[17px] font-extrabold leading-relaxed">{t.line}</span>
              <span className="block truncate text-[13px] leading-relaxed text-gray-400">{t.rep ? toEnglishDigits(t.rep) : "من غير مندوب"}</span>
              {counts[t.line] > 0 && <span className="absolute -top-2 -start-1 min-w-[24px] h-[24px] px-1.5 rounded-full bg-statusRed text-white text-[14px] font-extrabold font-numbers grid place-items-center">{badgeText(counts[t.line])}</span>}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-3 max-[1023px]:overflow-visible max-[639px]:p-3" role="tabpanel" aria-label={tab}>
          {msg && (
            <p role="status" className={`rounded-xl border px-4 py-2 text-[16px] font-bold ${msg.ok ? "border-statusGreen/60 bg-statusGreen/10 text-statusGreen" : "border-statusRed/60 bg-statusRed/10 text-statusRed"}`}>
              {msg.text}
            </p>
          )}
          {list.error && <p className="text-center text-statusRed text-lg py-4">{String(list.error.message ?? list.error)}</p>}
          {!list.data && !list.error && <p className="text-center text-gray-400 text-lg py-10">جاري التحميل…</p>}
          {shown?.length === 0 && <p className="text-center text-gray-400 text-lg py-10">مفيش طلبات {filter === "all" ? "" : `(${FILTERS.find((f) => f.id === filter)?.label}) `}في {tab}</p>}
          {shown?.map((r) => (
            <article key={r.id} className={`rounded-2xl border bg-background/50 p-4 flex flex-col gap-3 ${r.status === "new" ? "border-brandOrange/60" : "border-cardBorder"}`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span dir="ltr" className="font-numbers text-[15px] text-gray-400" title={`#${r.id}`}>{r.code ?? `#${r.id}`}</span>
                <h3 className="text-[20px] font-extrabold text-white break-words min-w-0">{r.name}</h3>
                <span className="text-[14px] text-gray-400" title={stamp(r.createdAt)}>
                  {ago(r.createdAt, now)}
                </span>
                {r.status !== "new" && (
                  <span className={`rounded-full border px-3 text-[14px] font-bold ${STATUS[r.status].cls}`}>
                    {r.status === "cancelled" && r.cancelledBy === "customer" ? "❌ العميل لغى" : STATUS[r.status].label}
                    {(r.status === "shipping" || r.status === "delivered") && r.rep && <> مع {toEnglishDigits(repName(r.rep))}</>}
                    {r.handledAt && r.cancelledBy !== "customer" && (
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
                <MapPin className="inline w-4 h-4 -mt-1 text-brandOrange" /> {r.governorate && <b className="text-brandOrange">{r.governorate} · </b>}
                <b>{r.area}</b> — {r.address}
              </p>
              {(r.routed || r.moved) && (
                <p className="-mt-2 text-[14px] text-gray-400">
                  {r.routed && ROUTED[r.routed]}
                  {r.moved && (
                    <span className="text-sky-300">
                      {r.routed && " · "}اتنقل من {r.moved.from} — {byText(r.moved.by)} <span className="font-numbers">{stamp(r.moved.at)}</span>
                    </span>
                  )}
                </p>
              )}
              <ul className="flex flex-wrap gap-2">
                {r.items.map((i) => (
                  <li key={i.id} className="rounded-xl border border-cardBorder bg-card px-3 py-1 text-[16px] text-gray-200">
                    {i.name} × <b className="font-numbers text-white">{n0(i.qty)}</b>
                    <span className="ms-2 text-[15px] text-gray-400">
                      بـ <b className="font-numbers text-brandOrange">{n0(i.price)}</b> ج.م
                      {!!i.saved && !!i.base && <del className="ms-1.5 font-numbers text-gray-500">{n0(i.base)}</del>}
                      {i.tier && (
                        <>
                          {" · "}شريحة <span className="font-numbers" dir="ltr">{i.tier}</span>
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              {r.notes && <p className="rounded-xl bg-card px-3 py-2 text-[15px] text-statusAmber break-words">📝 {r.notes}</p>}
              {r.status === "cancelled" && r.reason && <p className="text-[15px] text-statusRed break-words">السبب: {r.reason}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[20px] font-extrabold text-brandOrange">
                  <span className="font-numbers">{n0(r.total)}</span> ج.م
                </span>
                {r.items.some((i) => i.saved) && (
                  <span className="text-[15px] font-bold text-statusGreen">
                    التوفير <span className="font-numbers">{n0(r.items.reduce((s, i) => s + (i.saved ?? 0), 0))}</span> ج.م
                  </span>
                )}
                <span className="flex-1" />
                {cancelling === r.id ? (
                  <>
                    <input
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      maxLength={200}
                      placeholder="السبب (اختياري) — العميل هيشوفه"
                      aria-label="سبب الإلغاء"
                      className="min-w-[240px] flex-1 rounded-xl border border-cardBorder bg-card px-3 py-1.5 text-[15px] text-white"
                    />
                    <button type="button" disabled={busy !== null} onClick={() => decide(r, "cancelled", { reason })} className={`${btn} border-statusRed/70 bg-statusRed/15 text-statusRed`}>
                      {busy === r.id ? "…" : "❌ تأكيد الإلغاء"}
                    </button>
                    <button type="button" disabled={busy !== null} onClick={() => setCancelling(null)} className={`${btn} border-cardBorder text-gray-300`}>
                      رجوع
                    </button>
                  </>
                ) : moving === r.id ? (
                  <>
                    <label className="flex items-center gap-2 text-[15px] font-bold text-gray-300">
                      🔀 لـ
                      <select value={linePick} onChange={(e) => setLinePick(e.target.value)} className="rounded-xl border border-cardBorder bg-card px-3 py-1.5 text-[15px] text-white">
                        <option value="">اختار الخط</option>
                        {TABS.filter((x) => x.line !== r.line).map((x) => (
                          <option key={x.line} value={x.line}>
                            {x.line}
                            {x.rep && ` — ${toEnglishDigits(x.rep)}`}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="button" disabled={busy !== null || !linePick} onClick={() => decide(r, "move", { line: linePick })} className={`${btn} border-sky-400/70 bg-sky-400/10 text-sky-300`}>
                      {busy === r.id ? "…" : "تأكيد النقل"}
                    </button>
                    <button type="button" disabled={busy !== null} onClick={() => setMoving(null)} className={`${btn} border-cardBorder text-gray-300`}>
                      رجوع
                    </button>
                  </>
                ) : shipping === r.id ? (
                  <>
                    <label className="flex items-center gap-2 text-[15px] font-bold text-gray-300">
                      🚚 مع
                      <select value={repPick} onChange={(e) => setRepPick(e.target.value)} className="rounded-xl border border-cardBorder bg-card px-3 py-1.5 text-[15px] text-white">
                        {REPS.map((x) => (
                          <option key={x.id} value={x.id}>
                            {toEnglishDigits(x.name)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="button" disabled={busy !== null || !repPick} onClick={() => decide(r, "shipping", { rep: repPick })} className={`${btn} border-statusAmber/70 bg-statusAmber/15 text-statusAmber`}>
                      {busy === r.id ? "…" : "تأكيد"}
                    </button>
                    <button type="button" disabled={busy !== null} onClick={() => setShipping(null)} className={`${btn} border-cardBorder text-gray-300`}>
                      رجوع
                    </button>
                  </>
                ) : (
                  <>
                    {allowed && r.status === "new" && (
                      <button type="button" disabled={busy !== null} onClick={() => decide(r, "confirmed")} className={`${btn} border-sky-400/70 bg-sky-400/10 text-sky-300`}>
                        {busy === r.id ? "…" : "✅ اتأكد"}
                      </button>
                    )}
                    {allowed && (r.status === "new" || r.status === "confirmed") && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => {
                          // المندوب الافتراضي = مندوب خط الطلب - the default rep = the request's line rep
                          setRepPick(TABS.find((x) => x.line === r.line)?.repId || REPS[0]?.id || "");
                          closeForms();
                          setShipping(r.id);
                        }}
                        className={`${btn} border-statusAmber/70 bg-statusAmber/10 text-statusAmber`}
                      >
                        🚚 في الطريق
                      </button>
                    )}
                    {allowed && (r.status === "new" || r.status === "confirmed" || r.status === "shipping") && (
                      <button type="button" disabled={busy !== null} onClick={() => decide(r, "delivered")} className={`${btn} border-statusGreen/70 bg-statusGreen/15 text-statusGreen`}>
                        {busy === r.id ? "…" : "📦 اتسلّم"}
                      </button>
                    )}
                    {canCancel && r.status !== "cancelled" && r.status !== "delivered" && (
                      <button type="button" disabled={busy !== null} onClick={() => (closeForms(), setLinePick(""), setMoving(r.id))} className={`${btn} border-cardBorder text-gray-200`}>
                        🔀 نقل لخط
                      </button>
                    )}
                    {canCancel && r.status !== "cancelled" && r.status !== "delivered" && (
                      <button type="button" disabled={busy !== null} onClick={() => (closeForms(), setReason(""), setCancelling(r.id))} className={`${btn} border-statusRed/60 text-statusRed`}>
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
      </section>
  );
}
