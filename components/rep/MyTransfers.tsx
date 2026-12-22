"use client";

// ⏳ تحويلات مستنية: فواتير المندوب اللي فيها "تحويل آجل" لسه موصلش. الضغط على واحد = فورم اللي وصل (المبلغ، فودافون كاش +
// المحفظة / انستاباي، رقم / اسم اللي حوّل، الوقت، صورة اختيارية) ← "مستني تأكيد الإدارة". مفيش أي كتابة في ERPNext من هنا
// Pending transfers: the rep's invoices with a "later transfer" not yet received. Tapping one = the "what arrived" form
// (amount, wallet / InstaPay, sender / reference, time, optional photo) → "awaiting confirmation". No ERPNext write here
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, RefreshCw, X } from "lucide-react";
import type { RepOptions } from "@/lib/rep-types";
import type { RepTransfer } from "@/lib/rep-transfers";
import { repFetch } from "./api";

const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const left = (t: RepTransfer) => Math.max(0, Math.round((t.expected - t.received) * 100) / 100);
const isOpen = (t: RepTransfer) => t.status === "pending";
// اللي لسه محتاجة حاجة: مستني / مستني تأكيد الإدارة / رجع (❌ موصلش). اللي اتأكد مش بيظهر هنا خالص
// Still needing action: pending / awaiting confirmation / sent back. Confirmed ones never show here
const needsAction = (t: RepTransfer) => t.status === "pending" || t.status === "submitted_by_rep" || t.status === "approving";
// الشارة الحمرا على زرار التحويلات = اللي لسه مستني المندوب يسجله (نفس isOpen في اللستة: pending، ومنها اللي رجعت)
// The red badge on the transfers button = what still waits for the rep to register (the list's isOpen: pending, incl. sent back)
export const openCount = (list: RepTransfer[] | null) => (list ?? []).filter(isOpen).length;

function ago(iso: string, now: number): string {
  const min = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (min < 60) return `من ${min} دقيقة`;
  const h = Math.floor(min / 60);
  if (h < 24) return `من ${h} ساعة`;
  const d = Math.floor(h / 24);
  return d === 1 ? "من يوم" : d === 2 ? "من يومين" : `من ${d} أيام`;
}
const nowHHmm = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());

// الصورة بتصغر على الموبايل (أطول ضلع 1280، JPEG) قبل ما تتبعت - the photo is shrunk on the phone before sending
async function shrinkPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("الصورة مش مقروءة"));
      i.src = url;
    });
    const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.72);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function SubmitForm({ t, options, onDone, onClose }: { t: RepTransfer; options: RepOptions; onDone: (warning: string | null) => void; onClose: () => void }) {
  const [amount, setAmount] = useState(String(left(t)));
  const [method, setMethod] = useState<"vodafone" | "instapay">("vodafone");
  const [target, setTarget] = useState<string | null>(null);
  const [ref, setRef] = useState("");
  const [time, setTime] = useState(nowHHmm());
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const insta = options.payTargets.instapay[0];
  const value = Math.round((Number(amount.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))) || 0) * 100) / 100;
  const ready = value > 0 && value <= left(t) + 0.001 && ref.trim() && (method === "instapay" ? !!insta && !insta.problem : !!target);

  const send = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await repFetch<{ warning: string | null }>("/api/rep/transfers", {
        json: { id: t.id, amount: value, method, target: method === "instapay" ? insta?.id ?? null : target, ref: ref.trim(), time, photo },
        timeoutMs: 30_000,
      });
      onDone(r.warning ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const chip = (on: boolean) => `min-h-11 rounded-xl border px-2 py-1.5 text-[15px] font-bold ${on ? "border-statusGreen bg-statusGreen/15 text-statusGreen" : "border-cardBorder bg-background/60 text-gray-200"}`;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background/95 backdrop-blur" role="dialog" aria-modal="true">
      <div className="mx-auto flex w-full max-w-[560px] flex-1 min-h-0 flex-col gap-3 overflow-y-auto px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-[21px] font-extrabold text-white">💸 التحويل وصل</h2>
          <button type="button" onClick={onClose} className="rounded-xl border border-cardBorder p-2 text-gray-300" aria-label="إغلاق">
            <X size={22} />
          </button>
        </div>
        <p className="rounded-xl border border-cardBorder bg-card/80 px-3 py-2 text-[15px] text-gray-300">
          <b className="text-white">{t.customer}</b> · {t.kind === "collection" && "💵 تحصيل "}<span dir="ltr" className="font-numbers">{t.invoice}</span>
          <span className="block">
            المستني: <b className="font-numbers text-sky-300">{money(left(t))}</b> ج.م
          </span>
        </p>
        {t.rejectReason && <p className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[14px] font-bold text-statusRed">❌ موصلش — {t.rejectReason}</p>}

        <label className="flex flex-col gap-1">
          <span className="text-[15px] font-bold text-gray-300">المبلغ اللي وصل (ممكن جزء)</span>
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.٠-٩]/g, "").slice(0, 9))}
            inputMode="decimal"
            dir="ltr"
            className="h-14 rounded-2xl border border-cardBorder bg-background/70 px-4 font-numbers text-[24px] font-extrabold text-white outline-none focus:border-brandOrange"
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["vodafone", "📱 فودافون كاش"],
              ["instapay", "🏦 انستاباي"],
            ] as const
          ).map(([m, label]) => (
            <button key={m} type="button" onClick={() => setMethod(m)} className={`h-12 rounded-xl border text-[16px] font-extrabold ${method === m ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-background/60 text-gray-200"}`}>
              {label}
            </button>
          ))}
        </div>
        {method === "vodafone" ? (
          <>
            <p className="text-[15px] font-bold text-gray-300">وصل على أنهي محفظة؟</p>
            <div className="grid grid-cols-2 gap-2">
              {options.payTargets.vodafone.map((w) => (
                <button key={w.id} type="button" disabled={!!w.problem} onClick={() => setTarget(w.id)} className={`${chip(target === w.id)} disabled:opacity-40`}>
                  {w.label}
                  {w.numbers?.length ? <span dir="ltr" className="block font-numbers text-[12px] font-semibold text-gray-400">{w.numbers.join(" / ")}</span> : null}
                </button>
              ))}
            </div>
          </>
        ) : insta ? (
          <p className={`rounded-xl border px-3 py-2 text-[15px] font-bold ${insta.problem ? "border-statusRed/50 text-statusRed" : "border-statusGreen/50 text-statusGreen"}`}>
            🏦 على حساب: {insta.label}
            {insta.problem && <span className="block text-[13px] font-normal">⚠ {insta.problem}</span>}
          </p>
        ) : null}

        <label className="flex flex-col gap-1">
          <span className="text-[15px] font-bold text-gray-300">رقم / اسم اللي حوّل أو رقم العملية</span>
          <input
            value={ref}
            onChange={(e) => setRef(e.target.value.slice(0, 80))}
            placeholder="مثلا 01012345678 — أحمد"
            className="h-12 rounded-xl border border-cardBorder bg-background/60 px-3 text-[16px] text-white outline-none focus:border-brandOrange"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[15px] font-bold text-gray-300">وقت التحويل</span>
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            dir="ltr"
            className="h-12 rounded-xl border border-cardBorder bg-background/60 px-3 font-numbers text-[18px] text-white outline-none focus:border-brandOrange"
          />
        </label>

        {/* صورة التحويل (اختيارية) - the transfer screenshot (optional) */}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              setPhoto(await shrinkPhoto(f));
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            }
          }}
        />
        {photo ? (
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt="صورة التحويل" className="max-h-56 w-full rounded-xl object-contain bg-black/40" />
            <button type="button" onClick={() => setPhoto(null)} className="absolute top-2 end-2 rounded-full bg-black/70 p-1.5 text-white" aria-label="شيل الصورة">
              <X size={18} />
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => fileRef.current?.click()} className="h-12 rounded-xl border border-dashed border-cardBorder text-[15px] font-bold text-gray-300 flex items-center justify-center gap-2">
            <Camera size={20} /> صورة التحويل (اختياري)
          </button>
        )}

        {error && <p className="text-center text-[15px] font-bold text-statusRed">{error}</p>}
        <button
          type="button"
          disabled={!ready || busy}
          onClick={send}
          className="h-14 rounded-2xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-[19px] font-extrabold text-white disabled:opacity-50"
        >
          {busy ? "بيتبعت…" : "ابعت للإدارة تأكد"}
        </button>
      </div>
    </div>
  );
}

// onSubmitted(id) = اتسجل دلوقتي: الشارة بتنزل على طول قبل ما الريفرش يرجع - registered just now: the badge drops at once
export default function MyTransfers({ options, list, onReload, onSubmitted }: { options: RepOptions | null; list: RepTransfer[] | null; onReload: () => Promise<void>; onSubmitted?: (id: number) => void }) {
  const [open, setOpen] = useState<RepTransfer | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  const reload = useCallback(async () => {
    setLoading(true);
    await onReload().finally(() => setLoading(false));
  }, [onReload]);

  const items = (list ?? []).filter(needsAction);
  // اللي رجع (❌ موصلش) الأول، وبعدين المستني، وبعدين اللي اتبعت للإدارة - sent back first, then pending, then submitted
  const back = items.filter((t) => t.status === "pending" && t.rejectReason);
  const waiting = items.filter((t) => t.status === "pending" && !t.rejectReason);
  const sent = items.filter((t) => t.status === "submitted_by_rep" || t.status === "approving");

  const card = (t: RepTransfer) => {
    const late = t.status === "pending" && now - Date.parse(t.createdAt) > 24 * 3600_000;
    return (
      <button
        key={t.id}
        type="button"
        disabled={!isOpen(t) || !options}
        onClick={() => setOpen(t)}
        className={`w-full rounded-2xl border p-3 text-start flex flex-col gap-1 ${late ? "border-statusRed/70 bg-statusRed/10" : isOpen(t) ? "border-sky-400/50 bg-sky-400/[0.06]" : "border-cardBorder bg-card/80"}`}
      >
        <span className="flex items-center gap-2">
          <span className="flex-1 min-w-0 truncate text-[18px] font-extrabold text-white">{t.customer}</span>
          <b className="font-numbers text-[20px] text-sky-300">{money(left(t))}</b>
          <span className="text-[13px] text-gray-400">ج.م</span>
        </span>
        <span className="flex items-center gap-2 text-[14px] text-gray-400">
          {t.kind === "collection" && <span className="font-bold text-statusGreen">💵 تحصيل</span>}
          <span dir="ltr" className="font-numbers">{t.invoice}</span>
          <span className={late ? "font-bold text-statusRed" : ""}>· {ago(t.createdAt, now)}</span>
          {t.received > 0 && <span className="text-statusGreen">· ✅ اتأكد {money(t.received)}</span>}
        </span>
        {t.status === "pending" && t.rejectReason && <span className="text-[14px] font-bold text-statusRed">❌ موصلش — {t.rejectReason}</span>}
        {t.status === "pending" && <span className="text-[14px] font-bold text-brandOrange">{t.rejectReason ? "اضغط وابعت تاني ←" : "اضغط لما يوصل ←"}</span>}
        {(t.status === "submitted_by_rep" || t.status === "approving") && (
          <span className="text-[14px] font-bold text-statusAmber">
            ⏳ مستني تأكيد الإدارة{t.submission ? ` · ${money(t.submission.amount)} على ${t.submission.targetLabel}` : ""}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-[18px] font-extrabold text-white">⏳ تحويلات مستنية</p>
        <button type="button" onClick={reload} disabled={loading} className="flex items-center gap-1.5 rounded-full border border-white/10 bg-card/80 px-3 py-1.5 text-[14px] font-bold text-gray-300">
          <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> تحديث
        </button>
      </div>
      {toast && <p className="rounded-xl border border-statusGreen/50 bg-statusGreen/10 px-3 py-2 text-[15px] font-bold text-statusGreen">{toast}</p>}
      {list === null && <p className="py-10 text-center text-gray-400">جاري التحميل…</p>}
      {list !== null && items.length === 0 && <p className="py-10 text-center text-[17px] font-bold text-statusGreen">✅ مفيش تحويلات مستنية</p>}
      {back.map(card)}
      {waiting.map(card)}
      {sent.length > 0 && <p className="pt-2 text-[15px] font-bold text-gray-400">اتبعتت للإدارة</p>}
      {sent.map(card)}
      {open && options && (
        <SubmitForm
          t={open}
          options={options}
          onClose={() => setOpen(null)}
          onDone={(warning) => {
            onSubmitted?.(open.id);
            setOpen(null);
            setToast(warning ? `✓ اتبعتت — ${warning}` : "✓ اتبعتت — مستني تأكيد الإدارة");
            reload();
          }}
        />
      )}
    </div>
  );
}
