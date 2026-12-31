"use client";

// 🚚 تحميل العربية (صفحة مبيعات المناديب): الطلبات المستنية فوق، والأدمن بس بيوافق (✅ بالتاريخ والوقت والكميات اللي يختارها) أو
// يرفض بسبب. وتحتها تحميل / تفريغ بنفس أصناف تطبيق المناديب: الأدمن بيتسجل على طول، وغيره بيتبعت طلب مستني. الموافقة = Stock
// Entry جديد (Material Transfer) + submit في ERPNext مرة واحدة بس للطلب. ومن السجل الأدمن بس يعدّل / يلغي تحميل متسجل (VanLoadFix)
// Van loading (reps sales page): waiting requests on top; only an admin approves (choosing date, time and quantities) or rejects with
// a reason. Below, a load / unload with the rep app's items: an admin's is posted at once, anyone else's becomes a waiting request.
// Approval = ONE new submitted Stock Entry per request. Only an admin edits / cancels a posted load (VanLoadFix)
import { useItemPhotos } from "@/lib/item-photos";
import { useAllowed, useViewer } from "@/lib/share-context";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus, RefreshCw, X } from "lucide-react";
import { toEnglishDigits } from "@/lib/format";
import { usePolling } from "@/lib/usePolling";
import type { VanLoad, VanLoadItem, VanLoadKind, VanNow } from "@/lib/van-loads";
import VanNowBox from "./VanNowBox";
import { LoadMoveButton, OpenLoadMoves } from "./BatchMove";
import VanLoadFix from "./VanLoadFix";
import LoadWhen, { isFuture, whenFrom, type When } from "./LoadWhen";
import VanMovesLog, { latestNow } from "./VanMovesLog";

type Product = { code: string; name: string; section?: number; image: string | null; icon?: string; van: number; source: number };
type Sheet = {
  rep: { id: string; name: string; van: string; warehouse: string };
  source: string;
  sources: string[];
  sections: string[];
  products: Product[];
  requests: VanLoad[];
  vanNow: VanNow;
};

const jsonFetcher = async (url: string) => {
  const res = await fetch(url, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(String(body.error ?? `HTTP ${res.status}`));
  return body;
};
const n0 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const cairoTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);
const QUICK = [5, 10, 20];
const STATUS: Record<VanLoad["status"], { label: string; cls: string }> = {
  pending: { label: "⏳ مستني موافقة الأدمن", cls: "text-statusAmber border-statusAmber/60 bg-statusAmber/10" },
  approving: { label: "⏳ بيتسجل في ERPNext", cls: "text-sky-300 border-sky-400/60 bg-sky-400/10" },
  approved: { label: "✅ اتوافق عليه", cls: "text-statusGreen border-statusGreen/60 bg-statusGreen/10" },
  rejected: { label: "❌ اترفض", cls: "text-statusRed border-statusRed/60 bg-statusRed/10" },
  cancelled: { label: "↩️ المندوب لغاه", cls: "text-gray-400 border-cardBorder bg-white/5" },
  failed: { label: "⚠️ ما اتسجلش", cls: "text-statusRed border-statusRed/60 bg-statusRed/10" },
};

function ItemsLine({ items, names }: { items: VanLoadItem[]; names: Map<string, string> }) {
  const total = items.reduce((s, i) => s + i.qty, 0);
  return (
    <p className="text-[15px] text-gray-200 leading-relaxed">
      {items.map((i, k) => (
        <span key={i.code}>
          {k > 0 && <span className="text-gray-600"> · </span>}
          {toEnglishDigits(names.get(i.code) ?? i.code)} <b className="font-numbers text-white">{n0(i.qty)}</b>
        </span>
      ))}
      <span className="text-gray-500"> — الإجمالي </span>
      <b className="font-numbers text-brandOrange">{n0(total)}</b>
    </p>
  );
}

// كارت طلب في السجل - a request card in the history
function LoadCard({ l, names, focus = false, children }: { l: VanLoad; names: Map<string, string>; focus?: boolean; children?: React.ReactNode }) {
  // 🔔 اتفتح من الجرس: السجل بينزل عليه - opened from the bell: the history scrolls to it
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (focus) ref.current?.scrollIntoView({ block: "center" });
  }, [focus]);
  const st = STATUS[l.status];
  const edited = l.approvedItems && JSON.stringify(l.approvedItems) !== JSON.stringify(l.items);
  return (
    <li ref={ref} data-load={l.id} data-focus={focus || undefined} className={`rounded-xl border bg-background/50 p-3 flex flex-col gap-1.5 ${focus ? "border-brandOrange ring-2 ring-brandOrange/60" : "border-cardBorder"}`}>
      <div className="flex flex-wrap items-center gap-2 text-[14px]">
        <span className={`rounded-full border px-2.5 font-bold leading-[1.8] ${st.cls}`}>{l.status === "cancelled" && l.stockEntry ? "🗑️ اتلغى بعد التسجيل" : l.auto && l.status === "approved" ? "✅ اتحمّلت" : st.label}</span>
        <span className="font-bold text-white">{l.kind === "load" ? "🚚 تحميل" : "↩️ تفريغ"}</span>
        <span className="text-gray-400">#{l.id} · {l.origin === "factory" ? `طلب ${l.createdBy}` : l.origin !== "rep" ? "من لوحة المتابعة" : l.auto ? "من تطبيق المندوب" : "طلب المندوب"} · {cairoTime(l.createdAt)}</span>
        {l.stockEntry && (
          <a href={l.stockEntryUrl ?? undefined} target="_blank" rel="noopener noreferrer" className="font-numbers font-bold text-sky-300 hover:underline" dir="ltr">
            {l.stockEntry}
          </a>
        )}
        {l.decidedBy && l.status !== "pending" && !(l.auto && l.status === "approved") && (
          <span className="text-gray-500">
            {l.decidedBy} · {cairoTime(l.decidedAt)}
          </span>
        )}
      </div>
      {edited ? (
        <>
          <div className="flex gap-2 items-baseline">
            <span className="text-[13px] text-gray-500 shrink-0">اتطلب:</span>
            <div className="line-through opacity-60">
              <ItemsLine items={l.items} names={names} />
            </div>
          </div>
          <div className="flex gap-2 items-baseline">
            <span className="text-[13px] text-statusGreen shrink-0">اتعتمد:</span>
            <ItemsLine items={l.approvedItems!} names={names} />
          </div>
        </>
      ) : (
        <ItemsLine items={l.approvedItems ?? l.items} names={names} />
      )}
      <p className="text-[13px] text-gray-500">
        {toEnglishDigits(l.fromWarehouse)} ← {toEnglishDigits(l.toWarehouse)}
      </p>
      {l.note && <p className="text-[14px] text-gray-300">📝 {l.note}</p>}
      {l.rejectReason && <p className="text-[14px] text-statusRed">السبب: {l.rejectReason}</p>}
      {l.error && l.status !== "approved" && <p className="text-[14px] text-statusAmber">⚠️ {l.error}</p>}
      {children}
    </li>
  );
}

export default function VanLoadPanel({ repId, focusLoad, onClose, onChanged }: { repId: string; focusLoad?: number; onClose: () => void; onChanged: () => void }) {
  const photos = useItemPhotos();
  const allowed = useAllowed("van_loads");
  const { admin } = useViewer();
  const [source, setSource] = useState<string | null>(null);
  const url = `/api/sales/van-loads?rep=${encodeURIComponent(repId)}${source ? `&source=${encodeURIComponent(source)}` : ""}`;
  const sheet = usePolling<Sheet>(url, jsonFetcher, 60_000, true, { revalidateOnFocus: true, keepPreviousData: true });
  const data = sheet.data;
  // آخر رصيد من السجل (نفس قراية الحركات) - the latest balance from the history (read with the movements)
  const [logNow, setLogNow] = useState<VanNow | null>(null);
  const [kind, setKind] = useState<VanLoadKind>("load");
  const [qty, setQty] = useState<Record<string, number>>({});
  const [note, setNote] = useState("");
  // ✏️ بتعدّل طلب مندوب (الكميات في الفورم تحت) - editing a rep request (its quantities in the form below)
  const [editing, setEditing] = useState<VanLoad | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [rejecting, setRejecting] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  // ✅ موافقة على طلب: التاريخ والوقت (بيبدأ بوقت الطلب) - approving a request: its date and time (starts at the request's own)
  const [approving, setApproving] = useState<number | null>(null);
  const [at, setAt] = useState<When>(() => whenFrom(Date.now()));
  // 🚚 تحميل الأدمن المباشر: null = دلوقتي - the admin's direct load: null = now
  const [directAt, setDirectAt] = useState<When | null>(null);
  // مفتاح الحفظ المباشر: نفس المفتاح لو اتعاد (مفيش تكرار)، جديد بعد النجاح - the direct-save key: kept on retry, new after success
  const [key, setKey] = useState(newKey);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const names = useMemo(() => new Map((data?.products ?? []).map((p) => [p.code, p.name])), [data]);
  const pending = (data?.requests ?? []).filter((l) => l.origin !== "dashboard" && (l.status === "pending" || l.status === "approving"));
  const history = (data?.requests ?? []).filter((l) => !(l.origin !== "dashboard" && (l.status === "pending" || l.status === "approving")));
  const curKind: VanLoadKind = editing ? editing.kind : kind;
  // المتاح = رصيد المخزن اللي الحركة طالعة منه - available = the balance of the warehouse the move leaves from
  const availableOf = (p: Product) => Math.max(0, Math.floor(curKind === "load" ? p.source : p.van));
  const chosen = Object.entries(qty).filter(([, q]) => q > 0).map(([code, q]) => ({ code, qty: q }));
  const total = chosen.reduce((s, i) => s + i.qty, 0);
  const over = (data?.products ?? []).filter((p) => (qty[p.code] ?? 0) > availableOf(p));
  // بعد التحميل / التفريغ: الحالي ± الكمية - after the load / unload: current ± quantity
  const vanAfter = (p: Product) => p.van + (curKind === "load" ? 1 : -1) * (qty[p.code] ?? 0);
  const after = useMemo(() => {
    if (!data || !chosen.length) return null;
    return new Map(data.products.filter((p) => (qty[p.code] ?? 0) > 0).map((p) => [p.code, p.van + (curKind === "load" ? 1 : -1) * (qty[p.code] ?? 0)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, qty, curKind]);
  const afterLabel = curKind === "load" ? "بعد التحميل" : "بعد التفريغ";

  const post = useCallback(
    async (body: Record<string, unknown>, label: string) => {
      setBusy(label);
      setMsg(null);
      try {
        const res = await fetch("/api/sales/van-loads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) {
          // 504 = مش متأكدين: نفس المفتاح للإعادة. غير كده رفض أكيد: مفتاح جديد للمحاولة الجاية
          // 504 = unsure: keep the key for the retry; otherwise a definite refusal: a new key for the next try
          if (res.status !== 504 && body.action === "direct") setKey(newKey());
          setMsg({ text: String(out.error ?? `HTTP ${res.status}`), ok: false });
          return null;
        }
        return out.load as VanLoad;
      } catch {
        setMsg({ text: "مفيش نت — جرب تاني (مش هيتكرر)", ok: false });
        return null;
      } finally {
        setBusy(null);
        sheet.mutate();
        onChanged();
      }
    },
    [sheet, onChanged]
  );

  const save = async () => {
    if (!chosen.length || busy) return;
    if (editing) {
      const done = await post({ action: "approve", id: editing.id, items: chosen, source: data?.source, when: at }, "save");
      if (done) {
        setMsg({ text: `✅ اتوافق على طلب #${done.id} — ${done.stockEntry}`, ok: true });
        setEditing(null);
        setQty({});
      }
      return;
    }
    const done = await post({ action: "direct", rep: repId, kind, source: data?.source, items: chosen, note, key, ...(admin && directAt ? { when: directAt } : {}) }, "save");
    if (done) {
      setMsg({ text: done.status === "pending" ? `⏳ الطلب #${done.id} اتبعت — مستني موافقة الأدمن` : `✅ ${kind === "load" ? "اتحمّلت" : "اتفرّغت"} — ${done.stockEntry}`, ok: true });
      setQty({});
      setNote("");
      setDirectAt(null);
      setKey(newKey());
    }
  };
  const approve = async (l: VanLoad) => {
    const done = await post({ action: "approve", id: l.id, when: at }, `a${l.id}`);
    if (done) {
      setMsg({ text: `✅ اتوافق على طلب #${done.id} — ${done.stockEntry}`, ok: true });
      setApproving(null);
    }
  };
  const reject = async (l: VanLoad) => {
    const done = await post({ action: "reject", id: l.id, reason }, `r${l.id}`);
    if (done) {
      setMsg({ text: `❌ اترفض طلب #${done.id}`, ok: true });
      setRejecting(null);
      setReason("");
    }
  };
  const startEdit = (l: VanLoad) => {
    setEditing(l);
    setApproving(null);
    setAt(whenFrom(l.createdAt));
    setQty(Object.fromEntries((l.approvedItems ?? l.items).map((i) => [i.code, i.qty])));
    setMsg(null);
  };

  const sections = data ? (data.sections.length ? data.sections : [""]).map((title, k) => ({ title, items: data.products.filter((p) => (data.sections.length ? (p.section ?? 0) === k : true)) })) : [];
  // 📱 زرار الحفظ: على الديسكتوب آخر الفورم، وعلى الموبايل / التابلت شريط ثابت تحت - the save button: at the form's end on desktop, a fixed bottom bar on phones / tablets
  const saveButton = (cls: string) => (
    <button
      type="button"
      disabled={!chosen.length || over.length > 0 || !!busy || isFuture(editing ? at : directAt ?? { date: "", time: "" })}
      onClick={save}
      className={`rounded-xl text-[18px] font-extrabold text-white disabled:opacity-40 ${cls} ${curKind === "load" ? "bg-brandOrange" : "bg-sky-500"}`}
    >
      {busy === "save" ? "جاري التسجيل في ERPNext…" : editing ? `✅ موافقة بالتعديل (${n0(total)})` : !admin ? `📨 ابعت طلب ${curKind === "load" ? "تحميل" : "تفريغ"} (${n0(total)})` : curKind === "load" ? `🚚 حمّل ${n0(total)} في العربية` : `↩️ فرّغ ${n0(total)} من العربية`}
    </button>
  );
  const btn = "rounded-xl border px-3 py-1.5 text-[15px] font-extrabold disabled:opacity-40";

  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/70 p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="تحميل العربية">
      <div className="m-bar-head relative w-full max-w-[1100px] max-h-full flex flex-col rounded-2xl border border-cardBorder bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-cardBorder px-5 py-4 flex-wrap">
          <h2 className="max-[1023px]:text-[19px] text-[24px] font-extrabold text-white">🚚 تحميل العربية{data ? ` — ${toEnglishDigits(data.rep.name)}` : ""}</h2>
          {data && <span className="rounded-full border border-brandOrange/50 bg-brandOrange/10 px-3 text-[15px] font-bold text-brandOrange">{toEnglishDigits(data.rep.warehouse)}</span>}
          {pending.length > 0 && <span className="rounded-full bg-statusRed px-3 text-[15px] font-extrabold text-white font-numbers">{pending.length} طلب مستني</span>}
          <span className="flex-1" />
          <button type="button" onClick={() => sheet.mutate()} aria-label="تحديث" title="تحديث الأرصدة" className="max-[1023px]:grid max-[1023px]:shrink-0 max-[1023px]:place-items-center p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white">
            <RefreshCw className={`w-5 h-5 ${sheet.isValidating ? "animate-spin" : ""}`} />
          </button>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 max-[639px]:p-3 flex flex-col gap-4">
          {sheet.error && !data && <p className="text-center text-statusRed text-lg py-6">{String(sheet.error.message ?? sheet.error)}</p>}
          {!data && !sheet.error && <p className="text-center text-gray-400 text-lg py-6">جاري التحميل…</p>}
          {msg && <p className={`rounded-xl border px-4 py-2 text-[16px] font-bold ${msg.ok ? "border-statusGreen/60 bg-statusGreen/10 text-statusGreen" : "border-statusRed/60 bg-statusRed/10 text-statusRed"}`}>{msg.text}</p>}

          {data?.vanNow && <VanNowBox van={latestNow(data.vanNow, logNow)} after={after} afterLabel={afterLabel} />}

          {/* ===== طلبات المندوب المستنية - the rep's pending requests ===== */}
          {pending.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-[18px] font-extrabold text-statusAmber">⏳ طلبات مستنية موافقة الأدمن</h3>
              <ul className="flex flex-col gap-2">
                {pending.map((l) => (
                  <LoadCard key={l.id} l={l} names={names} focus={l.id === focusLoad}>
                    {rejecting === l.id ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب الرفض (المندوب هيشوفه)" data-reject-reason className="flex-1 min-w-[220px] rounded-xl border border-cardBorder bg-background px-3 py-1.5 text-[15px] text-white outline-none focus:border-statusRed" autoFocus />
                        <button type="button" disabled={!!busy || !reason.trim()} onClick={() => reject(l)} className={`${btn} border-statusRed/70 bg-statusRed/15 text-statusRed`}>
                          {busy === `r${l.id}` ? "…" : "❌ تأكيد الرفض"}
                        </button>
                        <button type="button" onClick={() => setRejecting(null)} className={`${btn} border-cardBorder text-gray-300`}>
                          رجوع
                        </button>
                      </div>
                    ) : approving === l.id ? (
                      <div data-approve-box className="flex flex-col gap-2 rounded-xl border border-statusGreen/50 bg-statusGreen/5 p-3">
                        <p className="text-[15px] font-bold text-gray-200">يتسجل في ERPNext بتاريخ ووقت:</p>
                        <LoadWhen value={at} onChange={setAt} asked={l.createdAt} />
                        <div className="flex flex-wrap gap-2">
                          <button type="button" data-approve-yes disabled={!!busy || isFuture(at)} onClick={() => approve(l)} className={`${btn} min-h-[44px] flex-1 border-statusGreen/70 bg-statusGreen/20 text-statusGreen`}>
                            {busy === `a${l.id}` ? "جاري التسجيل…" : "✅ وافق وسجّل"}
                          </button>
                          <button type="button" onClick={() => setApproving(null)} className={`${btn} min-h-[44px] border-cardBorder text-gray-300`}>
                            رجوع
                          </button>
                        </div>
                      </div>
                    ) : !admin ? null : (
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={!!busy || (l.status === "approving" && Date.now() - Date.parse(l.updatedAt) < 60_000)} data-approve onClick={() => (setApproving(l.id), setRejecting(null), setAt(whenFrom(l.createdAt)))} className={`${btn} min-h-[44px] border-statusGreen/70 bg-statusGreen/15 text-statusGreen`}>
                          ✅ موافقة
                        </button>
                        <button type="button" disabled={!!busy || l.status === "approving"} onClick={() => startEdit(l)} className={`${btn} border-sky-400/70 bg-sky-400/10 text-sky-300`}>
                          ✏️ تعديل
                        </button>
                        <button type="button" disabled={!!busy || l.status === "approving"} onClick={() => (setRejecting(l.id), setReason(""))} className={`${btn} border-statusRed/60 text-statusRed`}>
                          ❌ رفض
                        </button>
                      </div>
                    )}
                  </LoadCard>
                ))}
              </ul>
            </section>
          )}

          {/* ===== الفورم: تحميل / تفريغ مباشر أو تعديل طلب - the form: a direct load / unload, or editing a request ===== */}
          {data && allowed && (
            <section className="flex flex-col gap-3 rounded-2xl border border-cardBorder bg-background/40 p-4 max-[639px]:p-2.5">
              <div className="flex flex-wrap items-center gap-3">
                {editing ? (
                  <p className="flex-1 text-[17px] font-extrabold text-sky-300">
                    ✏️ بتعدّل الطلب #{editing.id} — عدّل الكميات واضغط «موافقة بالتعديل»
                    <button type="button" onClick={() => (setEditing(null), setQty({}))} className="ms-3 rounded-lg border border-cardBorder px-2 text-[14px] text-gray-300">
                      إلغاء التعديل
                    </button>
                  </p>
                ) : (
                  <div className="flex max-[1023px]:w-full rounded-xl border border-cardBorder overflow-hidden">
                    {(["load", "unload"] as const).map((k) => (
                      <button key={k} type="button" onClick={() => setKind(k)} className={`max-[1023px]:flex-1 max-[639px]:px-1 max-[639px]:text-[14px] px-4 py-1.5 text-[16px] font-extrabold ${kind === k ? (k === "load" ? "bg-brandOrange text-white" : "bg-sky-500 text-white") : "text-gray-300"}`}>
                        {k === "load" ? "🚚 تحميل (مخزن ← عربية)" : "↩️ تفريغ (عربية ← مخزن)"}
                      </button>
                    ))}
                  </div>
                )}
                <label className="flex max-[1023px]:w-full max-[639px]:flex-col max-[639px]:items-stretch max-[639px]:gap-1 items-center gap-2 text-[15px] text-gray-300">
                  <span className="shrink-0">{curKind === "load" ? "من مخزن" : "لمخزن"}</span>
                  <select value={data.source} onChange={(e) => setSource(e.target.value)} className="max-[1023px]:min-h-[44px] max-[1023px]:min-w-0 max-[1023px]:flex-1 max-[1023px]:text-[16px] rounded-lg border border-cardBorder bg-background px-2 py-1 text-[15px] font-bold text-white outline-none focus:border-brandOrange">
                    {data.sources.map((s) => (
                      <option key={s} value={s}>
                        {toEnglishDigits(s)}
                      </option>
                    ))}
                  </select>
                </label>
                <span className="text-[14px] text-gray-500">
                  {curKind === "load" ? `← ${toEnglishDigits(data.rep.warehouse)}` : `من ${toEnglishDigits(data.rep.warehouse)}`}
                </span>
              </div>

              {sections.map((sec) => (
                <div key={sec.title} className="flex flex-col gap-2">
                  {sec.title && <h4 className="text-[15px] font-bold text-gray-400">{sec.title}</h4>}
                  {/* 📱 تحت 1024: كارت في الصف، واتنين بس لو كل كارت ≥ 320px - below 1024: one card per row, two only when each gets ≥ 320px */}
                  <div className="grid grid-cols-2 max-[1023px]:grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-2">
                    {sec.items.map((p) => {
                      const q = qty[p.code] ?? 0;
                      const max = availableOf(p);
                      const set = (v: number) => setQty((s) => ({ ...s, [p.code]: Math.max(0, Math.min(100_000, Math.round(v) || 0)) }));
                      return (
                        <div key={p.code} data-product-card className={`flex max-[1023px]:min-w-0 max-[1023px]:flex-wrap items-center gap-2 rounded-xl border p-2 ${q > max ? "border-statusRed bg-statusRed/10" : q > 0 ? "border-brandOrange bg-brandOrange/10" : "border-cardBorder bg-card/60"}`}>
                          <div className="h-12 w-12 max-[1023px]:h-14 max-[1023px]:w-14 shrink-0 rounded-lg bg-white/[0.06] flex items-center justify-center overflow-hidden">
                            {p.image ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={photos.swap(p.image)} alt="" className="h-full w-full object-contain" />
                            ) : (
                              <span className="text-[24px]">{p.icon ?? "📦"}</span>
                            )}
                          </div>
                          {/* 64px = الصورة + المسافة: الاسم بياخد باقي الصف الأول، والأزرار في الصف التاني - 64px = image + gap: the name fills row one, the buttons go to row two */}
                          <div className="min-w-0 flex-1 max-[1023px]:basis-[calc(100%-64px)]">
                            <p className="truncate max-[1023px]:whitespace-normal max-[1023px]:leading-snug text-[16px] font-extrabold text-white">{toEnglishDigits(p.name)}</p>
                            <p className="text-[13px] max-[1023px]:text-[14px] text-gray-400 truncate">
                              <span className="lg:hidden">
                                في العربية <b className="font-numbers text-gray-100">{n0(p.van)}</b> ·{" "}
                              </span>
                              في المخزن <b className="font-numbers text-gray-100">{n0(p.source)}</b>
                            </p>
                            {q > 0 && (
                              <p className={`whitespace-nowrap text-[13px] font-bold ${q > max ? "text-statusRed" : "text-statusGreen"}`}>
                                {afterLabel} <b className="font-numbers">{n0(vanAfter(p))}</b>
                              </p>
                            )}
                          </div>
                          <button type="button" disabled={q <= 0} onClick={() => set(q - 1)} className="h-9 w-9 max-[1023px]:h-11 max-[1023px]:w-11 max-[1023px]:shrink-0 rounded-lg border border-cardBorder flex items-center justify-center text-white disabled:opacity-30" aria-label="ناقص">
                            <Minus size={16} />
                          </button>
                          <div className="flex flex-col items-center max-[1023px]:min-w-0 max-[1023px]:flex-1">
                          <input
                            value={q || ""}
                            onChange={(e) => set(Number(e.target.value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "")))}
                            inputMode="numeric"
                            placeholder="0"
                            className="w-16 max-[1023px]:h-11 max-[1023px]:w-full rounded-lg border border-cardBorder bg-background py-1 text-center font-numbers text-[18px] font-extrabold text-white outline-none focus:border-brandOrange"
                          />
                          <span className="max-[1023px]:hidden mt-0.5 whitespace-nowrap text-[11px] text-gray-400">
                            في العربية <b className="font-numbers text-gray-100">{n0(p.van)}</b>
                          </span>
                          </div>
                          <button type="button" onClick={() => set(q + 1)} className="h-9 w-9 max-[1023px]:h-11 max-[1023px]:w-11 max-[1023px]:shrink-0 rounded-lg bg-brandOrange text-white flex items-center justify-center" aria-label="زيادة">
                            <Plus size={16} />
                          </button>
                          <div className="flex shrink-0 gap-1 max-[1023px]:gap-2">
                            {QUICK.map((n) => (
                              <button key={n} type="button" onClick={() => set(q + n)} className={`${n > 10 ? "max-[1023px]:hidden" : ""} h-9 min-w-[38px] max-[1023px]:h-11 max-[1023px]:text-[15px] rounded-lg border border-cardBorder px-1 font-numbers text-[13px] font-bold text-gray-200 hover:bg-white/5`}>
                                {n}+
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}

              {!editing && (
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة (اختياري)" maxLength={300} className="rounded-xl border border-cardBorder bg-background px-3 py-2 text-[15px] text-white outline-none focus:border-brandOrange" />
              )}
              {editing && <LoadWhen value={at} onChange={setAt} asked={editing.createdAt} />}
              {!editing && admin && (directAt ? <LoadWhen value={directAt} onChange={setDirectAt} /> : (
                <button type="button" onClick={() => setDirectAt(whenFrom(Date.now()))} className="min-h-[36px] self-start rounded-lg border border-cardBorder px-3 text-[14px] font-bold text-gray-300 hover:bg-white/5">
                  📅 بتاريخ ووقت تاني؟
                </button>
              ))}
              {over.length > 0 && (
                <p className="text-[15px] font-bold text-statusRed">
                  الرصيد مش كفاية: {over.map((p) => `${toEnglishDigits(p.name)} (موجود ${n0(availableOf(p))})`).join("، ")}
                </p>
              )}
              <div className="flex items-center gap-3">
                {allowed && saveButton("max-[1023px]:hidden px-6 py-2.5")}
                <p className="text-[13px] text-gray-500">{admin ? "بيعمل Stock Entry (Material Transfer) جديد ويعمله submit." : "بيتبعت طلب للأدمن، ومفيش حاجة بتتسجل في ERPNext قبل الموافقة."}</p>
              </div>
            </section>
          )}

          {/* ===== السجل - the history ===== */}
          {admin && <OpenLoadMoves rep={repId} onDone={() => (sheet.mutate(), onChanged())} />}
          {data && (
            <VanMovesLog
              base={`/api/sales/van-loads?rep=${encodeURIComponent(repId)}&moves=1`}
              fetcher={jsonFetcher}
              now={data.vanNow}
              onNow={setLogNow}
              renderAction={admin ? (m, reload) => <div><LoadMoveButton rep={repId} doc={m.docs[0].no} onDone={() => (reload(), sheet.mutate(), onChanged())} /></div> : undefined}
              renderLoad={(l, extra) => (
                <LoadCard l={l} names={names} focus={l.id === focusLoad}>
                  {extra}
                  {admin && l.status === "approved" && l.stockEntry && (
                    <VanLoadFix
                      l={l}
                      names={names}
                      onDone={(text) => {
                        setMsg({ text, ok: true });
                        sheet.mutate();
                        onChanged();
                      }}
                    />
                  )}
                </LoadCard>
              )}
              fallback={
                <ul className="flex flex-col gap-2">
                  {history.map((l) => (
                    <LoadCard key={l.id} l={l} names={names} />
                  ))}
                </ul>
              }
            />
          )}
        </div>
        {/* 📱 الشريط الثابت تحت: الإجمالي + التأكيد - the fixed bottom bar: the total + confirm */}
        {data && (
          <div data-save-bar className="lg:hidden shrink-0 flex items-center gap-3 border-t border-cardBorder bg-card px-3 py-2.5">
            <span className="shrink-0 text-[14px] leading-tight text-gray-300">
              الإجمالي
              <b className={`block font-numbers text-[20px] ${over.length ? "text-statusRed" : "text-brandOrange"}`}>{n0(total)} باكت</b>
            </span>
            {allowed && saveButton("min-w-0 flex-1 px-3 h-12 max-[639px]:text-[16px]")}
          </div>
        )}
      </div>
    </div>
  );
}
