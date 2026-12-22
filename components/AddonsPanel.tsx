"use client";

// ✏️ التعديلات: الإضافات اللي المناديب عملوها على فواتيرهم (كل إضافة = فاتورة بيع جديدة مربوطة بالأصلية، من غير موافقة).
// شارة حمرا بعدد اللي لسه متشافش، واللستة: المندوب، الوقت، الفاتورة الأصلية، اللي اتضاف، المبلغ، ولينك ERPNext.
// «✓ تم الاطلاع» لكل واحدة و«الكل» (Neon بس)
// Add-ons the reps made to their invoices (each = a new Sales Invoice linked to the original, no approval). A red badge
// with the unseen count; the list: rep, time, original invoice, what was added, amount, ERPNext links. «seen» per item and all
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { toEnglishDigits } from "@/lib/format";
import type { InvoiceAddon } from "@/lib/invoice-addons";

export type AddonRow = InvoiceAddon & { addonUrl: string | null; originalUrl: string | null };
export type AddonsData = { available: boolean; unseen: number; addons: AddonRow[] };

const money = (n: number) => Math.round(n).toLocaleString("en-US");
const qty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const cairoTime = (iso: string) =>
  new Date(iso).toLocaleString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

// الشريحة "✏️ التعديلات" + شارة حمرا بعدد اللي متشافش - the chip + a red badge with the unseen count
export function AddonsChip({ count, onClick, size = 15, short }: { count: number; onClick: () => void; size?: number; short?: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`relative shrink-0 flex items-center gap-1.5 rounded-full border px-3 font-extrabold leading-[1.75] whitespace-nowrap transition-colors ${
        count > 0 ? "border-statusRed/70 bg-statusRed/10 text-white hover:bg-statusRed/20" : "border-cardBorder bg-background/60 text-gray-300 hover:text-white"
      }`}
      style={{ fontSize: size }}
      title={count > 0 ? `${count} إضافة على فواتير لسه متشافتش` : "✏️ التعديلات — الإضافات على فواتير المناديب"}
      aria-label={count > 0 ? `التعديلات: ${count} جديدة` : "التعديلات"}
    >
      ✏️ <span className={short ? "sr-only" : ""}>التعديلات</span>
      {count > 0 && (
        <span dir="ltr" className="absolute -top-2 -end-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-statusRed px-1 font-numbers text-[13px] font-extrabold leading-none text-white ring-2 ring-card">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </button>
  );
}

async function markSeen(body: { ids: number[] } | { all: true }) {
  const res = await fetch("/api/sales/addons", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
}

function Row({ a, onDone }: { a: AddonRow; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seen = !!a.seenAt;
  const link = (name: string, url: string | null, cls: string) =>
    url ? (
      <a href={url} target="_blank" rel="noopener noreferrer" dir="ltr" className={`font-numbers font-extrabold underline-offset-4 hover:underline ${cls}`}>
        {name} ↗
      </a>
    ) : (
      <span dir="ltr" className={`font-numbers font-extrabold ${cls}`}>
        {name}
      </span>
    );
  return (
    <li className={`rounded-2xl border p-4 flex flex-col gap-3 ${seen ? "border-cardBorder bg-background/40 opacity-70" : "border-statusRed/40 bg-statusRed/[0.04]"}`}>
      <div className="flex items-center gap-3 flex-wrap">
        <span className="text-[19px] font-extrabold text-white">{toEnglishDigits(a.repName)}</span>
        <span className="text-[14px] text-gray-400 font-semibold">{toEnglishDigits(a.van)}</span>
        <span className="font-numbers text-[15px] text-gray-300">{cairoTime(a.createdAt)}</span>
        <span className="flex-1" />
        <b className="font-numbers text-[20px] text-brandOrange">+{money(a.amount)} ج.م</b>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[16px]">
        <span className="text-gray-200 font-bold">{a.customerName}</span>
        <span className="text-gray-400">
          على فاتورة {link(a.original, a.originalUrl, "text-sky-300")}
        </span>
        <span className="text-gray-400">
          الإضافة {link(a.addon, a.addonUrl, "text-brandOrange")}
        </span>
      </div>
      {/* اللي اتضاف - what was added */}
      <div className="flex flex-wrap gap-2 text-[14px]">
        {a.items.map((it, i) => (
          <span key={i} className="rounded-full border border-cardBorder bg-background/60 px-3 py-0.5 text-gray-200">
            {it.name} × <b className="font-numbers">{qty(it.qty)}</b>
          </span>
        ))}
        {a.packets > 0 && (
          <span className="rounded-full border border-brandOrange/40 bg-brandOrange/10 px-3 py-0.5 font-bold text-brandOrange">
            <b className="font-numbers">{qty(a.packets)}</b> باكت
          </span>
        )}
      </div>
      <div className="flex items-center gap-3">
        {seen ? (
          <span className="text-[14px] text-gray-400">
            ✓ اتشافت <span className="font-numbers">{cairoTime(a.seenAt!)}</span>
          </span>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await markSeen({ ids: [a.id] });
                onDone();
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              } finally {
                setBusy(false);
              }
            }}
            className="h-11 rounded-xl border border-statusGreen/60 bg-statusGreen/10 px-5 text-[16px] font-extrabold text-statusGreen hover:bg-statusGreen/20 disabled:opacity-50"
          >
            {busy ? "…" : "✓ تم الاطلاع"}
          </button>
        )}
        {error && <span className="text-[14px] font-bold text-statusRed">{error}</span>}
      </div>
    </li>
  );
}

export default function AddonsPanel({ data, onClose, onChanged }: { data: AddonsData | undefined; onClose: () => void; onChanged: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const all = data?.addons ?? [];
  const unseen = all.filter((a) => !a.seenAt);
  const seen = all.filter((a) => a.seenAt).slice(0, 30);
  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/70 p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label="التعديلات">
      <div className="relative w-full max-w-[1000px] max-h-full flex flex-col rounded-2xl border border-cardBorder bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-cardBorder px-5 py-4">
          <h2 className="text-[24px] font-extrabold text-white">✏️ التعديلات — إضافات على الفواتير</h2>
          <span className="rounded-full bg-statusRed/15 border border-statusRed/60 px-3 text-[16px] font-extrabold text-statusRed font-numbers">{unseen.length} جديدة</span>
          <span className="flex-1" />
          {unseen.length > 1 && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await markSeen({ all: true });
                  onChanged();
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e));
                } finally {
                  setBusy(false);
                }
              }}
              className="h-10 rounded-xl border border-statusGreen/60 bg-statusGreen/10 px-4 text-[15px] font-extrabold text-statusGreen hover:bg-statusGreen/20 disabled:opacity-50"
            >
              {busy ? "…" : "✓ تم الاطلاع على الكل"}
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="إغلاق" className="p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="px-5 pt-3 text-[14px] text-gray-400">
          كل إضافة = فاتورة بيع جديدة لنفس العميل مربوطة بالأصلية (نفس اليوم، فواتير المندوب نفسه، أصناف بس). اتسجلت في ERPNext خلاص — مش محتاجة موافقة.
        </p>
        {error && <p className="px-5 pt-2 text-[14px] font-bold text-statusRed">{error}</p>}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col gap-4">
          {data && !data.available && <p className="text-center text-statusAmber text-lg py-6">قاعدة البيانات مش متوصلة (DATABASE_URL)</p>}
          {!data && <p className="text-center text-gray-400 text-lg py-6">جاري التحميل…</p>}
          {unseen.length === 0 && data?.available && <p className="text-center text-gray-400 text-lg py-6">مفيش إضافات جديدة 👌</p>}
          <ul className="flex flex-col gap-3">
            {unseen.map((a) => (
              <Row key={a.id} a={a} onDone={onChanged} />
            ))}
          </ul>
          {seen.length > 0 && (
            <>
              <h3 className="text-[16px] font-bold text-gray-400 mt-2">اللي اتشافت (آخر 14 يوم)</h3>
              <ul className="flex flex-col gap-3">
                {seen.map((a) => (
                  <Row key={a.id} a={a} onDone={onChanged} />
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
