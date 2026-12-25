"use client";

// 📥 دخول من المناديب: فودافون كاش / انستاباي اللي المناديب استلموه مستني في «تحت التأكيد» لحد ما حد عنده صفحة المحافظ يأكد
// (تحويل داخلي للمحفظة). و💰 المعاملات النقدية لمندوب: خزنته (مبيعات / تحصيلات / مصروفات / توريد) + محافظه (مستني / اتأكد)
// Rep wallet receipts wait in the holding account until a wallets-page user confirms (an internal transfer into the wallet).
// And a rep's cash panel: his box (sales / collections / expenses / deposits) + his wallet receipts (pending / confirmed)
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { X } from "lucide-react";
import { DayPick } from "./DatePick";
import PeriodChips, { dayOfPeriod, type Period } from "./PeriodChips";
import { dashboardConfig } from "@/config/dashboard.config";
import { formatNumber, toEnglishDigits } from "@/lib/format";
import { useCanConfirmWallets } from "@/lib/share-context";
import type { WalletReceipt, WalletReceiptsDay } from "@/lib/wallet-receipts";
import type { RepLedger } from "@/lib/rep-ledger";
import { OpenDaysPanel } from "./RepTreasuries";

const money = (n: number) => formatNumber(Math.round(n * 100) / 100);
const cairoToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
const dm = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const timeOf = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric" }).format(new Date(iso));

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}

// 🔢 عدد اللي لسه ما اتأكدش لكل محفظة - the pending count per wallet
export function usePendingWallets(): Record<string, { count: number; amount: number }> | undefined {
  const { data } = useSWR<{ pending: Record<string, { count: number; amount: number }> }>("/api/wallets/receipts?pending=1", getJson, { refreshInterval: 60_000 });
  return data?.pending;
}

function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className={`w-full ${wide ? "max-w-[1100px]" : "max-w-[760px]"} max-h-full overflow-hidden rounded-2xl border border-cardBorder bg-card p-4 flex flex-col gap-3`} onClick={(e) => e.stopPropagation()}>
        <div className="shrink-0 flex items-center gap-3">
          <h2 className="flex-1 min-w-0 truncate text-[22px] font-extrabold text-white">{title}</h2>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-xl border border-cardBorder bg-background/70 p-2 text-gray-300 hover:text-white">
            <X size={22} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// 📅 المنتقي الموحّد (شيبس + أسهم + تقويم) - the shared picker (chips + arrows + calendar)
function DayPicker({ value, onChange }: { value: string; onChange: (d: string) => void }) {
  return <DayPick value={value} max={cairoToday()} arrows onChange={onChange} />;
}

// ===== 📥 دخول من المناديب (محفظة واحدة) - rep receipts into one wallet =====
export function WalletInboxSheet({ wallet, label, initialDate, initialRep, onClose }: { wallet: string; label: string; initialDate?: string; initialRep?: string; onClose: () => void }) {
  const [date, setDate] = useState(initialDate ?? cairoToday());
  const [rep, setRep] = useState<string | null>(initialRep ?? null);
  const { data, error, mutate, isLoading } = useSWR<WalletReceiptsDay>(`/api/wallets/receipts?wallet=${encodeURIComponent(wallet)}&date=${date}`, getJson);
  const canConfirm = useCanConfirmWallets() && !!data?.canConfirm;
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const rows = (data?.receipts ?? []).filter((r) => (rep ? r.rep?.id === rep : true));
  const pending = rows.filter((r) => !r.confirmed);
  const unknownRep = (data?.receipts ?? []).filter((r) => !r.rep);

  const confirm = async (pes: string[]) => {
    if (lock.current || !pes.length) return;
    lock.current = true;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/wallets/receipts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pes }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      const done = (json.done ?? []).length;
      const failed = (json.failed ?? []) as { pe: string; error: string }[];
      const neonNote = json.neonNotice ? ` · ⚠️ ${json.neonNotice}` : "";
      setMsg(failed.length ? { ok: false, text: `✅ ${done} اتأكدوا — ⚠ ${failed.length} لأ: ${failed.map((f) => `${f.pe}: ${f.error}`).join(" · ")}${neonNote}` } : { ok: true, text: `✅ ${done} اتأكدوا واتحولوا لـ ${label}${neonNote}` });
      await mutate();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "حصلت مشكلة" });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <Sheet title={`📥 دخول من المناديب — ${toEnglishDigits(label)}`} onClose={onClose} wide>
      <div className="shrink-0 flex flex-wrap items-center gap-2">
        <DayPicker value={date} onChange={setDate} />
        {data && (
          <span className="text-[15px] text-gray-400">
            لسه مستني (كل الأيام): <b className="font-numbers text-statusAmber">{data.pending.count}</b> · <b className="font-numbers text-statusAmber">{money(data.pending.amount)}</b> ج.م
          </span>
        )}
        {!canConfirm && <span className="ms-auto text-[13px] text-gray-500">🔒 التأكيد لأصحاب صفحة الخزن والمحافظ</span>}
      </div>
      {error ? (
        <p className="text-statusRed">{error instanceof Error ? error.message : "مش متاح"}</p>
      ) : !data || isLoading ? (
        <p className="text-gray-400">جاري التحميل…</p>
      ) : (
        <>
          {/* المناديب بمجاميعهم - the reps with their totals */}
          <div className="shrink-0 grid grid-cols-2 gap-2 lg:grid-cols-4">
            {data.reps.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRep(rep === r.id ? null : r.id)}
                className={`rounded-xl border px-3 py-1.5 text-start ${rep === r.id ? "border-brandOrange bg-brandOrange/10" : "border-cardBorder bg-background/60 hover:border-statusGreen/60"}`}
              >
                <p className="text-[16px] font-bold text-gray-200">{toEnglishDigits(r.name)}</p>
                <p className="font-numbers text-[22px] font-extrabold text-white">
                  {money(r.amount)} <span className="text-[13px] text-gray-400">ج.م · {r.count}</span>
                </p>
                <p className={`text-[13px] font-bold ${r.pending ? "text-statusAmber" : "text-statusGreen"}`}>{r.pending ? `⏳ ${r.pending} مستني (${money(r.pendingAmount)})` : r.count ? "✅ كله اتأكد" : "—"}</p>
              </button>
            ))}
          </div>
          {unknownRep.length > 0 && !rep && <p className="text-[13px] text-gray-500">{unknownRep.length} دفعة من غير مندوب معروف (ظاهرين في الجدول)</p>}
          <div className="shrink-0 flex items-center gap-2">
            <p className="flex-1 text-[16px] text-gray-300">
              {rep ? toEnglishDigits(data.reps.find((r) => r.id === rep)?.name ?? rep) : "كل المناديب"} — {dm(date)}: {rows.length} دفعة · {money(rows.reduce((s, r) => s + r.amount, 0))} ج.م
            </p>
            {canConfirm && pending.length > 0 && (
              <button type="button" disabled={busy} onClick={() => confirm(pending.map((r) => r.pe))} className="rounded-xl bg-statusGreen px-4 py-1.5 text-[17px] font-extrabold text-white disabled:opacity-50">
                {busy ? "بيتأكد…" : `✅ تأكيد الكل (${pending.length} · ${money(pending.reduce((s, r) => s + r.amount, 0))})`}
              </button>
            )}
          </div>
          {msg && <p className={`shrink-0 text-[15px] font-bold ${msg.ok ? "text-statusGreen" : "text-statusRed"}`}>{msg.text}</p>}
          <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-cardBorder">
            {rows.length === 0 ? (
              <p className="p-4 text-center text-gray-500">مفيش دفعات في اليوم ده</p>
            ) : (
              <table data-m-cards className="w-full text-[15px]">
                <thead className="sticky top-0 bg-card text-gray-400">
                  <tr className="text-start">
                    <th className="px-2 py-1 text-start">الوقت</th>
                    <th className="px-2 py-1 text-start">المندوب</th>
                    <th className="px-2 py-1 text-start">العميل</th>
                    <th className="px-2 py-1 text-start">المبلغ</th>
                    <th className="px-2 py-1 text-start">المحوّل</th>
                    <th className="px-2 py-1 text-start">الفاتورة / التحصيل</th>
                    <th className="px-2 py-1 text-start">الحالة</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <ReceiptRow key={r.pe} r={r} canConfirm={canConfirm} busy={busy} onConfirm={() => confirm([r.pe])} />
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </Sheet>
  );
}

function ReceiptRow({ r, canConfirm, busy, onConfirm }: { r: WalletReceipt; canConfirm: boolean; busy: boolean; onConfirm: () => void }) {
  return (
    <tr className="border-t border-cardBorder/60 align-top">
      <td className="px-2 py-1 font-numbers text-gray-300">{r.time}</td>
      <td className="px-2 py-1 text-gray-200">{r.rep ? toEnglishDigits(r.rep.name) : "—"}</td>
      <td className="px-2 py-1 text-white">{toEnglishDigits(r.customer)}</td>
      <td className="px-2 py-1 font-numbers font-extrabold text-white whitespace-nowrap">{money(r.amount)}</td>
      <td className="px-2 py-1 font-numbers text-gray-300" dir="ltr">
        {r.sender ?? "—"}
      </td>
      <td className="px-2 py-1 text-gray-300">
        <a href={r.peUrl} target="_blank" rel="noreferrer" className="font-numbers hover:text-white" dir="ltr">
          {r.collection ?? r.invoice ?? r.pe}
        </a>
      </td>
      <td className="px-2 py-1 whitespace-nowrap">
        {r.confirmed ? (
          <a href={r.confirmed.peUrl} target="_blank" rel="noreferrer" className="text-[13px] font-bold text-statusGreen" title={r.confirmed.pe}>
            ✅ {r.confirmed.by} · <span className="font-numbers">{timeOf(r.confirmed.at)}</span>
          </a>
        ) : canConfirm ? (
          <button type="button" disabled={busy} onClick={onConfirm} className="rounded-full border border-statusGreen/60 px-3 text-[14px] font-bold text-statusGreen hover:bg-statusGreen/15 disabled:opacity-50">
            ✅ تأكيد
          </button>
        ) : (
          <span className="text-[13px] font-bold text-statusAmber">⏳ مستني</span>
        )}
      </td>
    </tr>
  );
}

// ===== 💰 المعاملات النقدية لمندوب - a rep's cash panel =====
const WALLETS = dashboardConfig.wallets.accounts.filter((a) => a.kind !== "fawry");
export function RepCashSheet({ repId, repName, onClose }: { repId: string; repName: string; onClose: () => void }) {
  // 📅 نفس أزرار كشف الخزنة (PeriodChips)؛ الشهر بيتغير من خانة الشهر - the statement's chips; the month from its picker
  const [period, setPeriod] = useState<Period>({ id: "today" });
  const [month, setMonth] = useState(cairoToday().slice(0, 7));
  const [inbox, setInbox] = useState<{ wallet: string; label: string; date?: string } | null>(null);
  const day = dayOfPeriod(period);
  const mode: "day" | "month" | "range" = day ? "day" : period.id === "month" ? "month" : "range";
  const ledgerQs = day ? `day=${day}` : period.id === "month" ? `month=${month}` : `range=${period.id}`;
  const ledger = useSWR<RepLedger>(`/api/sales/treasuries/ledger?rep=${repId}&${ledgerQs}`, getJson);
  const from = day ?? (period.id === "month" ? `${month}-01` : ledger.data?.from ?? cairoToday());
  const to = day ?? (period.id === "month" ? (() => {
    const [y, m] = month.split("-").map(Number);
    return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
  })() : ledger.data?.to ?? cairoToday());
  const wallets = useSWR<{ receipts: WalletReceipt[] }>(`/api/wallets/receipts?rep=${repId}&from=${from}&to=${to}`, getJson);
  useEffect(() => setInbox(null), [repId]);

  const t = ledger.data?.totals;
  const other = t ? Math.round((t.change + t.edit + t.in + t.out + t.fix) * 100) / 100 : 0;
  const lines: [string, number | undefined, string][] = [
    ["🧾 من المبيعات", t?.sale, "text-statusGreen"],
    ["💵 من التحصيلات", t?.collection, "text-statusGreen"],
    ["💸 مصروفات (صرف)", t?.expense, "text-statusRed"],
    ["⬆️ اتورّد للخزنة الرئيسية", t?.settlement, "text-sky-300"],
    ["✏️ تعديلات وتحويلات تانية", other, "text-gray-300"],
  ];
  const receipts = wallets.data?.receipts ?? [];

  return (
    <Sheet title={`💰 المعاملات النقدية — ${toEnglishDigits(repName)}`} onClose={onClose}>
      <div className="shrink-0 flex flex-wrap items-center gap-2">
        <PeriodChips value={period} onChange={(p) => (p.id === "month" && period.id !== "month" && setMonth(cairoToday().slice(0, 7)), setPeriod(p))} size="lg" />
        {mode === "month" && (
          <input type="month" value={month} max={cairoToday().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className="rounded-xl border border-cardBorder bg-background/70 px-3 py-1.5 text-[16px] text-white outline-none [color-scheme:dark]" aria-label="الشهر" />
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto flex flex-col gap-3">
        {/* 📅 الأيام المفتوحة - the open cash days */}
        <OpenDaysPanel repId={repId} />
        {/* 💼 خزنته - his cash box */}
        <section className="rounded-xl border border-cardBorder bg-background/50 p-3">
          <h3 className="mb-1 text-[18px] font-extrabold text-white">💼 النقدي في خزنته</h3>
          {ledger.error ? (
            <p className="text-statusRed">{ledger.error instanceof Error ? ledger.error.message : "مش متاح"}</p>
          ) : !ledger.data ? (
            <p className="text-gray-400">جاري التحميل…</p>
          ) : (
            <div className="flex flex-col gap-1 text-[16px]">
              <p className="flex justify-between text-gray-400">
                <span>رصيد أول {mode === "day" ? "اليوم" : mode === "month" ? "الشهر" : "الفترة"}</span>
                <b className="font-numbers text-gray-200">{money(ledger.data.opening)}</b>
              </p>
              {lines.map(([label, v, cls]) => (
                <p key={label} className="flex justify-between">
                  <span className="text-gray-300">{label}</span>
                  <b className={`font-numbers ${v ? cls : "text-gray-600"}`} dir="ltr">
                    {v ? (v > 0 ? "+" : "") + money(v) : "0"}
                  </b>
                </p>
              ))}
              <p className="mt-1 flex justify-between border-t border-cardBorder pt-1">
                <span className="font-bold text-white">رصيد آخر {mode === "day" ? "اليوم" : mode === "month" ? "الشهر" : "الفترة"}</span>
                <b className="font-numbers text-[20px] text-statusGreen">{money(ledger.data.closing)}</b>
              </p>
              <p className="flex justify-between text-[14px] text-gray-500">
                <span>رصيد الخزنة دلوقتي</span>
                <b className="font-numbers">{money(ledger.data.balance)}</b>
              </p>
            </div>
          )}
        </section>
        {/* 📱 المحافظ - the wallets */}
        <section className="rounded-xl border border-cardBorder bg-background/50 p-3">
          <h3 className="mb-1 text-[18px] font-extrabold text-white">📱 فودافون كاش / انستاباي اللي استلمه</h3>
          {wallets.error ? (
            <p className="text-statusRed">{wallets.error instanceof Error ? wallets.error.message : "مش متاح"}</p>
          ) : !wallets.data ? (
            <p className="text-gray-400">جاري التحميل…</p>
          ) : receipts.length === 0 ? (
            <p className="text-gray-500">مفيش في الفترة دي</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {WALLETS.map((w) => {
                const mine = receipts.filter((r) => r.wallet === w.accountNumber);
                if (!mine.length) return null;
                const wait = mine.filter((r) => !r.confirmed);
                const ok = mine.filter((r) => r.confirmed);
                return (
                  <div key={w.accountNumber} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-cardBorder/70 px-2 py-1 text-[15px]">
                    <span className="min-w-[9rem] font-bold text-gray-200">{toEnglishDigits(w.label)}</span>
                    <span className="text-statusAmber">
                      ⏳ <b className="font-numbers">{money(wait.reduce((s, r) => s + r.amount, 0))}</b> ({wait.length})
                    </span>
                    <span className="text-statusGreen">
                      ✅ <b className="font-numbers">{money(ok.reduce((s, r) => s + r.amount, 0))}</b> ({ok.length})
                    </span>
                    <button type="button" onClick={() => setInbox({ wallet: w.accountNumber, label: w.label, date: day ?? wait[0]?.date ?? mine[0]?.date })} className="ms-auto rounded-full border border-cardBorder px-2.5 text-[13px] font-bold text-gray-300 hover:text-white">
                      📥 شاشة التأكيد
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
      {inbox && <WalletInboxSheet wallet={inbox.wallet} label={inbox.label} initialDate={inbox.date} initialRep={repId} onClose={() => setInbox(null)} />}
    </Sheet>
  );
}
