"use client";

// 🗑️ طلبات إلغاء فواتير المناديب (صفحة مبيعات المناديب). "🗑️ الغيها من الداشبورد" = حذف بيمشي ورا ERPNext (اتلغت /
// اتمسحت = بتتشال على طول، موجودة = معاينة وإلغاء بالترتيب). "✅ اتلغت" (السيرفر بيتأكد إنها اتلغت / اتمسحت) أو "❌ رفض"
// Rep invoice cancel requests. "🗑️ الغيها من الداشبورد" = a delete that follows ERPNext (gone = removed at once, still
// there = preview + cancel in order). "✅ اتلغت" (the server checks it is cancelled / deleted) or "❌ رفض"
import { useAllowed } from "@/lib/share-context";
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { toEnglishDigits } from "@/lib/format";
import type { CancelRequest } from "@/lib/cancel-requests";
import { DeleteDialog } from "./InvoiceAmend";

export type CancelRequestRow = CancelRequest & { erpUrl: string | null };
export type CancelRequestsData = { available: boolean; requests: CancelRequestRow[] };

const money = (n: number) => Math.round(n).toLocaleString("en-US");
const cairoTime = (iso: string) =>
  new Date(iso).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

// الشارة الحمرا "🗑️ X طلبات إلغاء" - the red badge
// short = الأيقونة والعدد بس لو المكان ضيق - short = icon + count only when space is tight
export function CancelBadge({ count, onClick, size = 15, short }: { count: number; onClick: () => void; size?: number; short?: boolean }) {
  if (count <= 0) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="shrink-0 flex items-center gap-1.5 rounded-full border border-statusRed/70 bg-statusRed/15 px-3 font-extrabold text-statusRed leading-[1.75] whitespace-nowrap shadow-[0_0_14px_rgba(239,68,68,0.35)] hover:bg-statusRed/25 transition-colors"
      style={{ fontSize: size }}
      title="طلبات إلغاء فواتير مستنية المراجعة"
    >
      🗑️ <span className="font-numbers">{count}</span> <span className={short ? "sr-only" : ""}>{count === 1 ? "طلب إلغاء" : "طلبات إلغاء"}</span>
    </button>
  );
}

function Row({ r, onDone }: { r: CancelRequestRow; onDone: () => void }) {
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmReject, setConfirmReject] = useState(false);
  const [del, setDel] = useState(false);
  const decide = async (action: "approve" | "reject") => {
    setBusy(action);
    setError(null);
    try {
      const res = await fetch("/api/sales/cancel-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: r.id, action }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      setConfirmReject(false);
    }
  };
  const pending = r.status === "pending";
  const allowed = useAllowed("invoice_cancel");
  return (
    <li className={`rounded-2xl border p-4 flex flex-col gap-3 ${pending ? "border-statusRed/40 bg-statusRed/[0.04]" : "border-cardBorder bg-background/40 opacity-70"}`}>
      <div className="flex items-center gap-3 flex-wrap">
        <span dir="ltr" className="font-numbers text-[17px] font-extrabold text-brandOrange">
          {r.invoice}
        </span>
        <span className="text-[19px] font-extrabold text-white min-w-0 truncate">{r.customer}</span>
        <span className="text-[14px] text-gray-400 font-semibold">
          {toEnglishDigits(r.repName)} · {toEnglishDigits(r.van)}
        </span>
        <span className="flex-1" />
        {!pending && (
          <span className={`rounded-full border px-2.5 py-0.5 text-[14px] font-extrabold ${r.status === "approved" ? "border-statusGreen/60 text-statusGreen" : "border-statusRed/60 text-statusRed"}`}>
            {r.self ? "🗑️ المندوب حذفها بنفسه" : r.status === "approved" ? "✅ اتلغت" : "❌ اترفض"}
            {r.decidedAt && <span className="font-numbers font-semibold text-gray-400"> · {cairoTime(r.decidedAt)}</span>}
          </span>
        )}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2 text-[15px]">
        <Info label="وقت الفاتورة" value={<span dir="ltr" className="font-numbers">{r.postedAt}</span>} />
        <Info label="الباكتات" value={<b className="font-numbers text-brandOrange">{r.packets}</b>} />
        <Info label="المبلغ" value={<b className="font-numbers text-white">{money(r.amount)} ج.م</b>} />
        <Info label={r.self ? "اتحذفت" : "الطلب اتبعت"} value={<span className="font-numbers">{cairoTime(r.createdAt)}</span>} />
      </div>
      {/* تقسيم الدفع - the payment split */}
      <div className="flex flex-wrap gap-2 text-[14px]">
        {r.payments.map((p, i) => (
          <span key={i} className="rounded-full border border-cardBorder bg-background/60 px-3 py-0.5 text-gray-200">
            {p.text} · <b className="font-numbers">{money(p.amount)}</b>
          </span>
        ))}
        {r.remaining > 0 && (
          <span className="rounded-full border border-statusAmber/50 bg-statusAmber/10 px-3 py-0.5 text-statusAmber">
            آجل · <b className="font-numbers">{money(r.remaining)}</b>
          </span>
        )}
      </div>
      <p className="rounded-xl bg-background/60 border border-cardBorder px-3 py-2 text-[16px] text-gray-200">
        <span className="text-gray-400 font-semibold">السبب: </span>
        {r.reason || <span className="text-gray-500">مكتبش سبب</span>}
      </p>
      {pending && allowed && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button type="button" disabled={busy !== null} onClick={() => setDel(true)} className="h-12 rounded-xl bg-statusRed text-white text-[16px] font-extrabold disabled:opacity-50" title="بيسأل ERPNext: لو اتلغت / اتمسحت بتتشال على طول، لو لسه موجودة بيلغيها (الدفعات الأول)">
            🗑️ الغيها من الداشبورد
          </button>
          {r.erpUrl ? (
            <a href={r.erpUrl} target="_blank" rel="noopener noreferrer" className="h-12 rounded-xl border border-brandBlue/60 bg-brandBlue/10 text-sky-300 text-[16px] font-extrabold flex items-center justify-center hover:bg-brandBlue/20">
              افتح في ERPNext ↗
            </a>
          ) : (
            <span />
          )}
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => decide("approve")}
            className="h-12 rounded-xl bg-statusGreen/90 text-black text-[16px] font-extrabold disabled:opacity-50 hover:bg-statusGreen"
            title="بعد ما تلغيها في ERPNext — بنتأكد إنها اتلغت هناك الأول"
          >
            {busy === "approve" ? "بيتأكد…" : "✅ اتلغت"}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => (confirmReject ? decide("reject") : setConfirmReject(true))}
            className={`h-12 rounded-xl border text-[16px] font-extrabold disabled:opacity-50 ${confirmReject ? "bg-statusRed text-white border-statusRed" : "border-statusRed/60 text-statusRed hover:bg-statusRed/10"}`}
          >
            {busy === "reject" ? "…" : confirmReject ? "متأكد؟ ارفض" : "❌ رفض"}
          </button>
        </div>
      )}
      {error && <p className="text-center text-[15px] font-bold text-statusRed">{error}</p>}
      {del && <DeleteDialog invoice={r.invoice} onClose={() => setDel(false)} onDone={onDone} />}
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

// اللستة: المستنية الأول، وتحتها آخر اللي اتقرر فيها. repId = مندوب واحد بس (من شارة كارته)
// The list: pending first, then the latest decided. repId = one rep only (from his card's badge)
export default function CancelRequestsPanel({ data, repId, repName, onClose, onChanged }: {
  data: CancelRequestsData | undefined;
  repId: string | null;
  repName?: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const all = (data?.requests ?? []).filter((r) => repId === null || r.repId === repId);
  const pending = all.filter((r) => r.status === "pending");
  const decided = all.filter((r) => r.status !== "pending").slice(0, 10);
  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/70 p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="طلبات الإلغاء">
      <div className="relative w-full max-w-[1000px] max-h-full flex flex-col rounded-2xl border border-cardBorder bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-cardBorder px-5 py-4">
          <h2 className="text-[24px] font-extrabold text-white">🗑️ طلبات إلغاء الفواتير{repName ? ` — ${toEnglishDigits(repName)}` : ""}</h2>
          <span className="rounded-full bg-statusRed/15 border border-statusRed/60 px-3 text-[16px] font-extrabold text-statusRed font-numbers">{pending.length} مستني</span>
          <span className="flex-1" />
          <button type="button" onClick={onClose} aria-label="إغلاق" className="p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="px-5 pt-3 text-[14px] text-gray-400">
          &quot;🗑️ الغيها من الداشبورد&quot; بيسأل ERPNext الأول: لو اتلغت أو اتمسحت هناك بتتشال على طول، لو لسه موجودة بيوريك الأثر ويلغيها (الدفعات الأول وبعدين الفاتورة). &quot;✅ اتلغت&quot; = اتلغت في ERPNext بالإيد.
        </p>
        <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-4">
          {data && !data.available && <p className="text-center text-statusAmber text-lg py-6">قاعدة البيانات مش متوصلة (DATABASE_URL)</p>}
          {pending.length === 0 && data?.available && <p className="text-center text-gray-400 text-lg py-6">مفيش طلبات إلغاء مستنية 👌</p>}
          <ul className="flex flex-col gap-3">
            {pending.map((r) => (
              <Row key={r.id} r={r} onDone={onChanged} />
            ))}
          </ul>
          {decided.length > 0 && (
            <>
              <h3 className="text-[16px] font-bold text-gray-400 mt-2">آخر اللي اتقرر فيها</h3>
              <ul className="flex flex-col gap-3">
                {decided.map((r) => (
                  <Row key={r.id} r={r} onDone={onChanged} />
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
