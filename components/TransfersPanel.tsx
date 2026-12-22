"use client";

// 💸 "تحويل آجل" مستني تأكيد (صفحة مبيعات المناديب): المندوب كتب اللي وصل (المبلغ، المحفظة، المرجع، الوقت، الصورة).
// ✅ وصل = Payment Entry جديدة على الفاتورة في ERPNext (مرة واحدة بس للتحويل)، ❌ موصلش = يرجع للمندوب بالسبب
// Later transfers awaiting confirmation (reps sales page): the rep reported what arrived. ✅ = a NEW Payment Entry
// against the invoice in ERPNext (once per transfer), ❌ = back to the rep with the reason
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { toEnglishDigits } from "@/lib/format";
import { useShareScope } from "@/lib/share-context";
import type { RepTransfer } from "@/lib/rep-transfers";

export type TransferRow = Omit<RepTransfer, "payments"> & { erpUrl: string | null; payments: (RepTransfer["payments"][number] & { url: string | null })[] };
export type TransfersData = { available: boolean; transfers: TransferRow[] };

const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const cairoTime = (iso: string) =>
  new Date(iso).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
// المتأكد / المرفوض / "الفاتورة اتلغت" = مفيش حاجة مستنية - approved / rejected / void = nothing awaited
const left = (t: Pick<RepTransfer, "status" | "expected" | "received">) =>
  t.status === "approved" || t.status === "rejected" || t.status === "void" ? 0 : Math.max(0, Math.round((t.expected - t.received) * 100) / 100);
// 🗑️ يتمسح (من Neon بس): مش متأكد ومفيش عليه دفعة ومش بيتسجل دلوقتي - deletable (Neon only): not approved, no payment, not mid-approval
const deletable = (t: TransferRow) => ["pending", "submitted_by_rep", "rejected", "void"].includes(t.status) && t.payments.length === 0 && !(t.received > 0);
export const awaitingConfirm = (t: Pick<RepTransfer, "status">) => t.status === "submitted_by_rep" || t.status === "approving";
// اللي لسه موصلش (المستني من المندوب + المستني تأكيد) - what hasn't arrived yet (pending + awaiting confirmation)
export const pendingTransferTotal = (list: Pick<RepTransfer, "status" | "expected" | "received" | "repId">[] | undefined, repId?: string) =>
  Math.round((list ?? []).filter((t) => repId === undefined || t.repId === repId).reduce((s, t) => s + left(t), 0) * 100) / 100;

// الشارة "💸 X تحويلات مستنية تأكيد" - the badge
// short = الأيقونة والعدد بس لو المكان ضيق - short = icon + count only when space is tight
export function TransfersBadge({ count, onClick, size = 15, short }: { count: number; onClick: () => void; size?: number; short?: boolean }) {
  if (count <= 0) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="shrink-0 flex items-center gap-1.5 rounded-full border border-sky-400/70 bg-sky-400/15 px-3 font-extrabold text-sky-300 leading-[1.75] whitespace-nowrap shadow-[0_0_14px_rgba(56,189,248,0.35)] hover:bg-sky-400/25 transition-colors"
      style={{ fontSize: size }}
      title="تحويلات آجلة المندوب قال إنها وصلت — مستنية تأكيد"
    >
      💸 <span className="font-numbers">{count}</span> <span className={short ? "sr-only" : ""}>{count === 1 ? "تحويل مستني تأكيد" : "تحويلات مستنية تأكيد"}</span>
    </button>
  );
}

function Row({ t, onDone, onPhoto }: { t: TransferRow; onDone: () => void; onPhoto: (url: string) => void }) {
  // الحذف للدخول الرئيسي بس (لينكات المشاركة لأ، والسيرفر بيرفضها 403) - delete on the main login only (share links: hidden + 403)
  const canDelete = useShareScope() === null && deletable(t);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState<"approve" | "reject" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState(t.submission ? String(t.submission.amount) : "");
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const decide = async (action: "approve" | "reject") => {
    setBusy(action);
    setError(null);
    try {
      const res = await fetch("/api/sales/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "approve" ? { id: t.id, action, amount: Number(amount) } : { id: t.id, action, reason }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const remove = async () => {
    setBusy("delete");
    setError(null);
    try {
      const res = await fetch("/api/sales/transfers", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: t.id }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      setConfirmDelete(false);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const s = t.submission;
  const waiting = awaitingConfirm(t);
  const isVoid = t.status === "void";
  const value = Number(amount) || 0;
  return (
    <li className={`rounded-2xl border p-4 flex flex-col gap-3 ${waiting ? "border-sky-400/50 bg-sky-400/[0.05]" : "border-cardBorder bg-background/40"} ${t.status === "approved" ? "opacity-70" : ""} ${isVoid ? "opacity-60 grayscale" : ""}`}>
      <div className="flex items-center gap-3 flex-wrap">
        {/* 💵 تحويل على تحصيل (من غير فاتورة): «✅ وصل» = Payment Entry على أقدم فواتير العميل - a collection transfer (no invoice) */}
        {t.kind === "collection" && (
          <span className="rounded-full border border-statusGreen/60 bg-statusGreen/10 px-2.5 py-0.5 text-[14px] font-extrabold text-statusGreen" title="تحصيل من غير فاتورة: «✅ وصل» بيعمل Payment Entry على أقدم فواتير العميل">
            💵 تحصيل
          </span>
        )}
        <span dir="ltr" className="font-numbers text-[17px] font-extrabold text-brandOrange">
          {t.invoice}
        </span>
        <span className="text-[19px] font-extrabold text-white min-w-0 truncate">{t.customer}</span>
        <span className="text-[14px] text-gray-400 font-semibold">
          {toEnglishDigits(t.repName)} · {toEnglishDigits(t.van)}
        </span>
        <span className="flex-1" />
        {t.status === "approved" && <span className="rounded-full border border-statusGreen/60 px-2.5 py-0.5 text-[14px] font-extrabold text-statusGreen">✅ اتأكد</span>}
        {isVoid && <span className="rounded-full border border-gray-500 bg-white/5 px-2.5 py-0.5 text-[14px] font-extrabold text-gray-300">🚫 الفاتورة اتلغت</span>}
        {t.status === "rejected" && <span className="rounded-full border border-statusRed/60 px-2.5 py-0.5 text-[14px] font-extrabold text-statusRed">❌ اترفض</span>}
        {canDelete && !confirmDelete && (
          <button type="button" disabled={busy !== null} onClick={() => setConfirmDelete(true)} className="rounded-full border border-cardBorder px-2.5 py-0.5 text-[14px] font-bold text-gray-400 hover:border-statusRed/60 hover:text-statusRed disabled:opacity-50" title="يمسح الطلب ده من الداشبورد بس — مفيش حاجة بتتمسح من ERPNext">
            🗑️ حذف
          </button>
        )}
        {t.status === "pending" && (
          <span className="rounded-full border border-statusAmber/60 px-2.5 py-0.5 text-[14px] font-extrabold text-statusAmber">{t.rejectReason ? "❌ رجع للمندوب" : "⏳ عند المندوب"}</span>
        )}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2 text-[15px]">
        <Info label="المتوقع" value={<b className="font-numbers text-white">{money(t.expected)} ج.م</b>} />
        <Info label="اتأكد قبل كده" value={<b className="font-numbers text-statusGreen">{money(t.received)}</b>} />
        <Info label="الفاتورة اتعملت" value={<span className="font-numbers">{cairoTime(t.createdAt)}</span>} />
        {s && <Info label="المندوب قال وصل" value={<b className="font-numbers text-sky-300">{money(s.amount)} ج.م</b>} />}
      </div>
      {s && (
        <div className="flex gap-3 items-start">
          <div className="flex-1 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2 text-[15px]">
            <Info label="وصل على" value={s.targetLabel} />
            <Info label="المرجع / اللي حوّل" value={<span dir="auto">{s.ref}</span>} />
            <Info label="وقت التحويل" value={<span className="font-numbers">{s.time || "—"} · اتبعت {cairoTime(s.at)}</span>} />
          </div>
          {s.photo && (
            <button type="button" onClick={() => onPhoto(s.photo!)} className="shrink-0 rounded-xl border border-cardBorder overflow-hidden" title="كبّر الصورة">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.photo} alt="صورة التحويل" className="h-24 w-24 object-cover" />
            </button>
          )}
        </div>
      )}
      {t.rejectReason && t.status === "pending" && <p className="text-[15px] text-statusRed">السبب: {t.rejectReason}</p>}
      {isVoid && <p className="text-[15px] text-gray-300">🚫 {t.voidReason ?? "الفاتورة اتلغت في ERPNext"} — مفيش دفعة تتسجل عليها، ومبتتحسبش في المستني.</p>}
      {confirmDelete && (
        <div className="rounded-xl border border-statusRed/60 bg-statusRed/10 p-3 flex flex-col gap-2">
          <p className="text-[15px] font-bold text-white">
            تمسح طلب التحويل ده؟ <span dir="ltr" className="font-numbers text-brandOrange">{t.invoice}</span> · {t.customer} · <b className="font-numbers">{money(t.expected)}</b> ج.م
          </p>
          <p className="text-[13px] text-gray-300">بيتمسح من الداشبورد بس (ويتسجل في السجل). الفاتورة وأي حاجة في ERPNext مبتتلمسش.</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy !== null} onClick={remove} className="h-11 px-4 rounded-xl bg-statusRed text-white text-[15px] font-extrabold disabled:opacity-50">
              {busy === "delete" ? "بيمسح…" : "🗑️ أيوه، امسحه"}
            </button>
            <button type="button" disabled={busy !== null} onClick={() => setConfirmDelete(false)} className="h-11 px-4 rounded-xl border border-cardBorder text-gray-200 text-[15px] font-bold">
              لأ
            </button>
          </div>
        </div>
      )}
      {t.payments.length > 0 && (
        <div className="flex flex-wrap gap-2 text-[14px]">
          {t.payments.map((p) => (
            <a key={p.name} href={p.url ?? undefined} target="_blank" rel="noopener noreferrer" className="rounded-full border border-statusGreen/50 bg-statusGreen/10 px-3 py-0.5 text-statusGreen">
              {p.name} · <b className="font-numbers">{money(p.amount)}</b>
            </a>
          ))}
        </div>
      )}
      {waiting && (
        <>
          <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center">
            <label className="flex h-12 items-center gap-2 rounded-xl border border-cardBorder bg-background/70 px-3">
              <span className="text-[13px] text-gray-400 whitespace-nowrap">المبلغ اللي وصل</span>
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, "").slice(0, 10))}
                inputMode="decimal"
                dir="ltr"
                className="min-w-0 flex-1 bg-transparent font-numbers text-[18px] font-extrabold text-white outline-none"
              />
            </label>
            <button
              type="button"
              disabled={busy !== null || !(value > 0) || value > left(t) + 0.001}
              onClick={() => decide("approve")}
              className="h-12 rounded-xl bg-statusGreen/90 text-black text-[16px] font-extrabold disabled:opacity-50 hover:bg-statusGreen"
              title="بيعمل Payment Entry جديدة على الفاتورة في ERPNext"
            >
              {busy === "approve" ? "بيسجل…" : "✅ وصل"}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => setRejecting(!rejecting)}
              className="h-12 px-4 rounded-xl border border-statusRed/60 text-statusRed text-[16px] font-extrabold hover:bg-statusRed/10 disabled:opacity-50"
            >
              ❌ موصلش
            </button>
          </div>
          {value > 0 && value < left(t) - 0.001 && <p className="text-[14px] text-statusAmber">أقل من المتوقع: الباقي ({money(left(t) - value)}) هيفضل مستني عند المندوب</p>}
          {rejecting && (
            <div className="flex gap-2">
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value.slice(0, 200))}
                placeholder="السبب (بيظهر للمندوب)"
                className="h-12 flex-1 rounded-xl border border-cardBorder bg-background/70 px-3 text-[16px] text-white outline-none focus:border-statusRed"
              />
              <button type="button" disabled={busy !== null || !reason.trim()} onClick={() => decide("reject")} className="h-12 px-4 rounded-xl bg-statusRed text-white text-[16px] font-extrabold disabled:opacity-50">
                {busy === "reject" ? "…" : "ارجعه للمندوب"}
              </button>
            </div>
          )}
        </>
      )}
      {error && <p className="text-center text-[15px] font-bold text-statusRed">{error}</p>}
    </li>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <span className="flex flex-col rounded-xl bg-background/60 border border-cardBorder px-3 py-1.5">
      <span className="text-[12px] text-gray-400 font-semibold">{label}</span>
      <span className="text-gray-100">{value}</span>
    </span>
  );
}

// اللستة: المستنية تأكيد الأول، وبعدين اللي عند المندوب، وبعدين اللي اتأكدت (آخر 7 أيام). repId = مندوب واحد
// The list: awaiting confirmation first, then those still with the rep, then confirmed (last 7 days). repId = one rep
export default function TransfersPanel({ data, repId, repName, onClose, onChanged }: {
  data: TransfersData | undefined;
  repId: string | null;
  repName?: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (photo ? setPhoto(null) : onClose());
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, photo]);
  const all = (data?.transfers ?? []).filter((t) => repId === null || t.repId === repId);
  const waiting = all.filter(awaitingConfirm);
  const withRep = all.filter((t) => t.status === "pending");
  const done = all.filter((t) => t.status === "approved").slice(0, 10);
  const closed = all.filter((t) => t.status === "void" || t.status === "rejected");
  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/70 p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="التحويلات الآجلة">
      <div className="relative w-full max-w-[1000px] max-h-full flex flex-col rounded-2xl border border-cardBorder bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-cardBorder px-5 py-4 flex-wrap">
          <h2 className="text-[24px] font-extrabold text-white">💸 تحويلات آجلة{repName ? ` — ${toEnglishDigits(repName)}` : ""}</h2>
          <span className="rounded-full bg-sky-400/15 border border-sky-400/60 px-3 text-[16px] font-extrabold text-sky-300 font-numbers">{waiting.length} مستني تأكيد</span>
          <span className="text-[15px] text-gray-400">
            لسه موصلش: <b className="font-numbers text-white">{money(pendingTransferTotal(all))}</b> ج.م
          </span>
          <span className="flex-1" />
          <button type="button" onClick={onClose} aria-label="إغلاق" className="p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="px-5 pt-3 text-[14px] text-gray-400">
          «✅ وصل» بيعمل Payment Entry جديدة على الفاتورة في ERPNext بالمبلغ اللي اتأكد (مرة واحدة بس). لحد كده الفاتورة باقي عليها زي الآجل. «💵 تحصيل» = تحويل على مديونية العميل من غير فاتورة: الدفعة بتتوزع على أقدم فواتيره.
        </p>
        <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-4">
          {data && !data.available && <p className="text-center text-statusAmber text-lg py-6">قاعدة البيانات مش متوصلة (DATABASE_URL)</p>}
          {waiting.length === 0 && data?.available && <p className="text-center text-gray-400 text-lg py-4">مفيش تحويلات مستنية تأكيد 👌</p>}
          <ul className="flex flex-col gap-3">
            {waiting.map((t) => (
              <Row key={t.id} t={t} onDone={onChanged} onPhoto={setPhoto} />
            ))}
          </ul>
          {withRep.length > 0 && (
            <>
              <h3 className="text-[16px] font-bold text-gray-400 mt-2">لسه عند المندوب (موصلش)</h3>
              <ul className="flex flex-col gap-3">
                {withRep.map((t) => (
                  <Row key={t.id} t={t} onDone={onChanged} onPhoto={setPhoto} />
                ))}
              </ul>
            </>
          )}
          {done.length > 0 && (
            <>
              <h3 className="text-[16px] font-bold text-gray-400 mt-2">اتأكدت (آخر 7 أيام)</h3>
              <ul className="flex flex-col gap-3">
                {done.map((t) => (
                  <Row key={t.id} t={t} onDone={onChanged} onPhoto={setPhoto} />
                ))}
              </ul>
            </>
          )}
          {closed.length > 0 && (
            <>
              <h3 className="text-[16px] font-bold text-gray-400 mt-2">🚫 اتقفلت (الفاتورة اتلغت / اترفض)</h3>
              <ul className="flex flex-col gap-3">
                {closed.map((t) => (
                  <Row key={t.id} t={t} onDone={onChanged} onPhoto={setPhoto} />
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
      {photo && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-6" onClick={(e) => (e.stopPropagation(), setPhoto(null))}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt="صورة التحويل" className="max-h-full max-w-full rounded-xl object-contain" />
        </div>
      )}
    </div>
  );
}
