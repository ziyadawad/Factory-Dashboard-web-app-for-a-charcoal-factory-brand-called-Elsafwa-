"use client";

// 🚚 تحميل: المندوب بيكتب اللي حمّله (نفس كروت الأصناف وأزرار الكمية) + ملاحظة ← "إرسال للمراجعة". ده طلب بس (Neon):
// ERPNext مبيتلمسش ورصيد العربية مبيتغيرش لحد ما الإدارة تعتمد. يقدر يعدّل / يلغي طلبه وهو مستني بس
// 🌙 من 4 العصر لـ 12 بالليل: «تسجيل» على طول من غير موافقة (السيرفر هو اللي بيحدد) - from 4 PM until midnight it posts at once (the server decides)
// Load: the rep enters what he loaded (same item cards and qty buttons) + a note → "send for review". Only a request
// (Neon): ERPNext is untouched and the van stock changes only once the office approves. Edit / cancel while pending only
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import type { RepOptions, RepProduct } from "@/lib/rep-types";
import type { VanLoad, VanLoadItem, VanNow } from "@/lib/van-loads";
import type { VanMoves } from "@/lib/van-moves";
import VanNowBox from "../VanNowBox";
import VanMovesLog, { latestNow } from "../VanMovesLog";
import { codeOfKey, itemKey } from "@/lib/rep-item-key";
import { repFetch, RepFetchError } from "./api";

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const fetchMoves = (url: string) => repFetch<VanMoves>(url);
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);
const cairoTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
const STATUS: Record<VanLoad["status"], { label: string; cls: string }> = {
  pending: { label: "⏳ مستني المراجعة", cls: "border-statusAmber/60 bg-statusAmber/10 text-statusAmber" },
  approving: { label: "⏳ بيتراجع دلوقتي", cls: "border-sky-400/60 bg-sky-400/10 text-sky-300" },
  approved: { label: "✅ اتعتمد", cls: "border-statusGreen/60 bg-statusGreen/10 text-statusGreen" },
  rejected: { label: "❌ اترفض", cls: "border-statusRed/60 bg-statusRed/10 text-statusRed" },
  cancelled: { label: "↩️ لغيته", cls: "border-white/10 bg-white/5 text-gray-400" },
  failed: { label: "⚠️ ما اتسجلش", cls: "border-statusRed/60 bg-statusRed/10 text-statusRed" },
};

function LoadProductCard({ p, qty, onQty, quick, inVan }: { p: RepProduct; qty: number; onQty: (q: number) => void; quick: number[]; inVan: number }) {
  const set = (q: number) => onQty(Math.max(0, Math.min(100_000, q)));
  const pics = p.image ? Array.from(new Set([p.image, p.image.replace(/\.png$/i, ".jpg")])) : [];
  const [pic, setPic] = useState(0);
  return (
    <div className={`rounded-2xl border p-3 flex flex-col gap-2 ${qty > 0 ? "border-brandOrange bg-brandOrange/10" : "border-cardBorder bg-card/80"}`}>
      <div className="flex items-center gap-3">
        <div className="h-[72px] w-[72px] shrink-0 rounded-2xl bg-white/[0.06] p-1 flex items-center justify-center overflow-hidden">
          {pic < pics.length ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={pics[pic]} src={pics[pic]} alt="" className="h-full w-full object-contain" onError={() => setPic((n) => n + 1)} />
          ) : (
            <span className="text-[32px]">{p.icon ?? "📦"}</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[18px] font-extrabold text-white leading-tight">{p.name}</p>
          <p className="text-[15px] text-gray-400">
            في العربية <b className="font-numbers text-gray-100">{fmt(inVan)}</b>
            {qty > 0 && (
              <span className="text-statusGreen">
                {" "}· بعد التحميل <b className="font-numbers">{fmt(inVan + qty)}</b>
              </span>
            )}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" disabled={qty <= 0} onClick={() => set(qty - 1)} className="h-12 w-12 max-[380px]:w-11 shrink-0 rounded-xl border border-cardBorder bg-background/60 flex items-center justify-center text-white disabled:opacity-40" aria-label="ناقص">
          <Minus size={22} />
        </button>
        <span className="min-w-[56px] max-[380px]:min-w-0 max-[380px]:flex-1 text-center font-numbers text-[26px] font-extrabold text-white">{qty}</span>
        <button type="button" onClick={() => set(qty + 1)} className="h-12 w-12 max-[380px]:w-11 shrink-0 rounded-xl bg-brandOrange text-white flex items-center justify-center" aria-label="زيادة">
          <Plus size={22} />
        </button>
        <div className="ms-auto flex shrink-0 gap-1.5">
          {quick.map((n) => (
            <button key={n} type="button" onClick={() => set(qty + n)} className="h-12 min-w-[46px] max-[380px]:min-w-[44px] max-[380px]:px-1 rounded-xl border border-cardBorder bg-background/60 px-2 font-numbers text-[16px] font-bold text-gray-100">
              +{n}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function MyLoads({ options, onPendingChange, refreshKey = 0, onVanChanged }: { options: RepOptions | null; onPendingChange?: (n: number) => void; refreshKey?: number; onVanChanged?: () => void }) {
  const [loads, setLoads] = useState<VanLoad[] | null>(null);
  // 🚚 حمولة العربية دلوقتي (من ERPNext، قراية بس) - the current van load (ERPNext, read-only)
  const [van, setVan] = useState<VanNow | null>(null);
  const [logNow, setLogNow] = useState<VanNow | null>(null); // من السجل - from the history
  const [auto, setAuto] = useState(false); // 🌙 دلوقتي بيتسجل على طول؟ - does it post at once now?
  const [listError, setListError] = useState<string | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState<VanLoad | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [key, setKey] = useState(newKey);
  const [confirmCancel, setConfirmCancel] = useState<number | null>(null);
  const onVanChangedRef = useRef(onVanChanged);
  onVanChangedRef.current = onVanChanged;

  const load = useCallback(async () => {
    try {
      const { loads, van, auto } = await repFetch<{ loads: VanLoad[]; van: VanNow | null; auto?: boolean }>("/api/rep/loads");
      setAuto(!!auto);
      // طلب اتعتمد من آخر مرة: الرصيد اتغير، فبيانات الفاتورة كمان تتحدث - a request got approved since last time: refresh the invoice data too
      setLoads((old) => {
        if (old && loads.some((l) => l.status === "approved" && old.some((o) => o.id === l.id && o.status !== "approved"))) onVanChangedRef.current?.();
        return loads;
      });
      if (van) setVan(van);
      setListError(null);
      onPendingChange?.(loads.filter((l) => l.status === "pending" || l.status === "approving").length);
    } catch (e) {
      setListError(e instanceof Error ? e.message : String(e));
      setLoads((l) => l ?? []);
    }
  }, [onPendingChange]);
  // أول مرة، وزرار 🔄، وكل دقيقة، ولما التطبيق يرجع قدامه - first time, the 🔄 button, every minute, and on app focus
  useEffect(() => {
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    const onShow = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", onShow);
    };
  }, [load, refreshKey]);

  const names = useMemo(() => new Map((options?.products ?? []).map((p) => [codeOfKey(p.code), p.name])), [options]);
  const items = Object.entries(cart).filter(([, q]) => q > 0).map(([k, q]) => ({ code: codeOfKey(k), qty: q }));
  const total = items.reduce((s, i) => s + i.qty, 0);
  // معاينة "بعد التحميل" في الصندوق - the "after the load" preview in the box
  const afterMap = useMemo(() => {
    if (!van || !items.length) return null;
    return new Map(items.map((i) => [i.code, (van.items.find((v) => v.code === i.code)?.qty ?? 0) + i.qty]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [van, cart]);

  const send = async () => {
    if (!items.length || busy) return;
    setBusy("send");
    setMsg(null);
    try {
      if (editing) await repFetch("/api/rep/loads", { method: "PUT", json: { id: editing.id, items, note } });
      const sent = editing ? null : (await repFetch<{ load: VanLoad }>("/api/rep/loads", { json: { items, note, key } })).load;
      const posted = sent?.status === "approved";
      if (posted) onVanChangedRef.current?.();
      setMsg({ text: posted ? "✅ التحميل اتسجل ورصيد العربية اتحدث" : editing ? "✅ الطلب اتعدل — مستني المراجعة" : "✅ الطلب اتبعت — مستني المراجعة. العربية هتتحدث بعد ما الإدارة تعتمد", ok: true });
      setCart({});
      setNote("");
      setEditing(null);
      setKey(newKey());
      await load();
    } catch (e) {
      // مفيش نت: نفس المفتاح للإعادة (مش هيتكرر) - no network: same key on retry (no duplicate)
      setMsg({ text: e instanceof RepFetchError && e.status === 0 ? "مفيش نت — اضغط تاني لما النت يرجع (مش هيتكرر)" : e instanceof Error ? e.message : String(e), ok: false });
      if (e instanceof RepFetchError && e.status !== 0 && e.status !== 504) setKey(newKey());
    } finally {
      setBusy(null);
    }
  };
  const cancel = async (l: VanLoad) => {
    setBusy(`c${l.id}`);
    setMsg(null);
    try {
      await repFetch("/api/rep/loads", { method: "DELETE", json: { id: l.id } });
      setConfirmCancel(null);
      if (editing?.id === l.id) {
        setEditing(null);
        setCart({});
        setNote("");
      }
      setMsg({ text: "↩️ الطلب اتلغى", ok: true });
      await load();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : String(e), ok: false });
    } finally {
      setBusy(null);
    }
  };
  const edit = (l: VanLoad) => {
    setEditing(l);
    setCart(Object.fromEntries(l.items.map((i) => [itemKey(i.code), i.qty])));
    setNote(l.note);
    setMsg(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (!options) return <p className="py-16 text-center text-gray-400">جاري التحميل…</p>;
  const sectionTitles = options.sections ?? [];
  const sections = (sectionTitles.length ? sectionTitles : [""]).map((title, k) => ({
    title,
    items: options.products.filter((p) => p.registered !== false && (sectionTitles.length ? (p.section ?? 0) === k : true)),
  }));
  const vanQty = (key: string, fallback: number) => (van ? (van.items.find((i) => i.code === codeOfKey(key))?.qty ?? 0) : fallback);
  const line = (list: VanLoadItem[]) => list.map((i) => `${names.get(i.code) ?? i.code} ${i.qty}`).join(" · ");

  return (
    <div className="flex flex-col gap-4 pb-28">
      {van && <VanNowBox van={latestNow(van, logNow)} after={afterMap} afterLabel="بعد التحميل" />}

      <div className="rounded-2xl border border-cardBorder bg-card/80 p-4">
        <h2 className="text-[22px] font-extrabold text-white">{editing ? `✏️ بتعدّل طلب #${editing.id}` : "🚚 حمّلت إيه؟"}</h2>
        {!editing && (
          <p data-load-rule className={`my-1.5 rounded-xl border px-3 py-1.5 text-[16px] font-extrabold ${auto ? "border-statusGreen/60 bg-statusGreen/10 text-statusGreen" : "border-statusAmber/60 bg-statusAmber/10 text-statusAmber"}`}>
            {auto ? "🌙 بعد 4 العصر التحميل بيتسجل على طول" : "⏳ مستني التأكيد (بعد 4 العصر بيتسجل على طول)"}
          </p>
        )}
        <p className="text-[14px] text-gray-400">{auto && !editing ? "اكتب الكميات اللي حمّلتها في العربية واضغط تسجيل. رصيد العربية بيتحدث على طول، والتحميل محسوب لشغل بكرة." : "اكتب الكميات اللي حمّلتها في العربية وابعتها للمراجعة. رصيد العربية بيتغير بعد ما الإدارة تعتمد بس."}</p>
      </div>

      {msg && <p className={`rounded-2xl border px-4 py-3 text-[16px] font-bold ${msg.ok ? "border-statusGreen/60 bg-statusGreen/10 text-statusGreen" : "border-statusRed/60 bg-statusRed/10 text-statusRed"}`}>{msg.text}</p>}

      {sections.map((sec) => (
        <div key={sec.title} className="flex flex-col gap-2">
          {sec.title && <h3 className="text-[16px] font-bold text-gray-400">{sec.title}</h3>}
          {sec.items.map((p) => (
            <LoadProductCard key={p.code} p={p} qty={cart[p.code] ?? 0} quick={options.quickQty} inVan={vanQty(p.code, p.stock)} onQty={(q) => setCart((c) => ({ ...c, [p.code]: q }))} />
          ))}
        </div>
      ))}

      <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة (اختياري)" maxLength={300} rows={2} className="rounded-2xl border border-cardBorder bg-card px-4 py-3 text-[17px] text-white outline-none focus:border-brandOrange" />

      {/* ===== طلباتي - my requests ===== */}
      <div className="flex flex-col gap-2">
        <h3 className="text-[18px] font-extrabold text-white">طلباتي</h3>
        {listError && <p className="text-[14px] text-statusAmber">{listError}</p>}
        {loads === null && <p className="text-center text-gray-400 py-4">جاري التحميل…</p>}
        {loads?.length === 0 && <p className="text-center text-gray-400 py-4">مفيش طلبات تحميل لسه</p>}
        {loads?.map((l) => {
          const st = STATUS[l.status];
          const edited = l.approvedItems && JSON.stringify(l.approvedItems) !== JSON.stringify(l.items);
          return (
            <div key={l.id} className="rounded-2xl border border-cardBorder bg-card/80 p-3 flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full border px-2.5 text-[14px] font-bold leading-[1.9] ${st.cls}`}>{l.status === "cancelled" && l.stockEntry ? "🗑️ الإدارة لغته" : l.auto && l.status === "approved" ? "🌙 اتسجل على طول" : st.label}</span>
                <span className="text-[13px] text-gray-400">
                  #{l.id} · {cairoTime(l.createdAt)}
                </span>
              </div>
              <p className={`text-[16px] text-gray-100 ${edited ? "line-through opacity-60" : ""}`}>{line(l.items)}</p>
              {edited && <p className="text-[16px] font-bold text-statusGreen">اتعتمد بالتعديل: {line(l.approvedItems!)}</p>}
              {l.note && <p className="text-[14px] text-gray-400">📝 {l.note}</p>}
              {l.status === "rejected" && <p className="text-[15px] text-statusRed">{l.rejectReason ? `السبب: ${l.rejectReason}` : "من غير سبب"}</p>}
              {l.status === "failed" && l.error && <p className="text-[15px] text-statusRed">{l.error}</p>}
              {l.status === "approved" && <p className="text-[13px] text-gray-400">رصيد العربية اتحدث ✓</p>}
              {l.status === "pending" &&
                (confirmCancel === l.id ? (
                  <div className="flex gap-2">
                    <button type="button" disabled={!!busy} onClick={() => cancel(l)} className="h-11 flex-1 rounded-xl border border-statusRed/70 bg-statusRed/15 text-[16px] font-extrabold text-statusRed disabled:opacity-40">
                      {busy === `c${l.id}` ? "…" : "أيوه، الغي الطلب"}
                    </button>
                    <button type="button" onClick={() => setConfirmCancel(null)} className="h-11 rounded-xl border border-cardBorder px-4 text-[16px] font-bold text-gray-300">
                      لأ
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => edit(l)} className="h-11 flex-1 rounded-xl border border-sky-400/60 bg-sky-400/10 text-[16px] font-extrabold text-sky-300">
                      ✏️ تعديل
                    </button>
                    <button type="button" onClick={() => setConfirmCancel(l.id)} className="h-11 flex-1 rounded-xl border border-statusRed/60 text-[16px] font-extrabold text-statusRed">
                      🗑️ إلغاء الطلب
                    </button>
                  </div>
                ))}
            </div>
          );
        })}
      </div>

      {/* 🧾 كل حركات العربية (قراية بس) - every movement of the van (read-only) */}
      <VanMovesLog base="/api/rep/loads?moves=1" fetcher={fetchMoves} now={van} onNow={setLogNow} links={false} />

      {/* شريط الإرسال تحت (فوق التابات) - the send bar at the bottom (above the tabs) */}
      <div className="fixed inset-x-0 bottom-[calc(68px+env(safe-area-inset-bottom))] z-30 border-t border-white/10 bg-background/90 px-4 py-3 backdrop-blur-md md:bottom-0">
        <div className="mx-auto flex max-w-[560px] gap-2">
          {editing && (
            <button type="button" onClick={() => (setEditing(null), setCart({}), setNote(""))} className="h-14 rounded-2xl border border-cardBorder px-4 text-[16px] font-bold text-gray-300">
              إلغاء التعديل
            </button>
          )}
          <button type="button" disabled={!items.length || !!busy} onClick={send} className="h-14 flex-1 rounded-2xl bg-brandOrange text-[19px] font-extrabold text-white disabled:opacity-40">
            {busy === "send" ? "جاري الإرسال…" : editing ? `حفظ التعديل (${total})` : auto ? `تسجيل التحميل (${total})` : `إرسال للمراجعة (${total})`}
          </button>
        </div>
      </div>
    </div>
  );
}
