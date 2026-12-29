"use client";

// 🏭 الشاشة الرئيسية للمصنع: قطاعي / رئيسي ← شكاير / باكتات، وملخص اليوم. العمليات في «🧾 سجل العمليات» (FactoryLog)
// The factory's home: retail / main → sacks / packets, and the day's summary. The operations live in the log screen (FactoryLog)
import { useState } from "react";
import type { FactorySide, RepOptions, RepReceipt, RepSaleKind } from "@/lib/rep-types";
import { RETAIL, SOURCE_TEXT, type SaleSource } from "@/lib/retail";
import { ArrowRight } from "lucide-react";
import { cairoToday, DayPick } from "../DatePick";
import { money } from "./api";
import FactoryLog, { useFactoryDay } from "./FactoryLog";

const count = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });

export default function FactoryHome({ wide = false, options, refreshKey, waiting, onNew, onDetails, onWaiting }: {
  wide?: boolean; // 💻 لابتوب: الكروت في ناحية والملخص في ناحية - laptop: the tiles on one side, the summary on the other
  options: RepOptions; // الأرصدة على كروت المصدر - the stock on the source tiles
  refreshKey: number;
  waiting: number; // فواتير لسه على الجهاز - invoices still on the device
  onNew: (kind: RepSaleKind, source: SaleSource) => void;
  onDetails: (r: RepReceipt, invoice: string | null) => void;
  onWaiting: () => void;
}) {
  const [source, setSource] = useState<SaleSource | null>(null); // المصدر الأول، وبعدين شكاير / باكتات - the source first, then sacks / packets
  const [day, setDay] = useState(cairoToday);
  const [log, setLog] = useState(false);
  const { data, error } = useFactoryDay(day, refreshKey);
  if (log) return <FactoryLog day={day} onDay={setDay} data={data} error={error} onDetails={onDetails} onBack={() => setLog(false)} />;

  const s = data?.summary;
  // 📦 ملخص رصيد كل مصدر - each source's stock at a glance
  const whole = (list: { stock: number }[] | undefined) => (list ?? []).reduce((t, p) => t + Math.floor(Math.max(0, p.stock)), 0);
  const stockOf: Record<SaleSource, Record<RepSaleKind, number>> = {
    retail: { packets: whole(options.retail?.products), sacks: whole(options.retail?.sacks.filter((p) => p.uom !== RETAIL.units.ton)) },
    main: { packets: whole(options.products), sacks: (options.sacks?.products ?? []).reduce((t, p) => t + Object.values(p.stocks ?? {}).reduce((x, q) => x + Math.floor(Math.max(0, q)), 0), 0) },
  };
  const retailOff = options.retail ? options.retail.problem : "حدّث الصفحة";
  const SourceTile = ({ id, icon, label, off, cls }: { id: SaleSource; icon: string; label: string; off?: string | null; cls: string }) => (
    <button type="button" data-source-tile={id} disabled={!!off} onClick={() => setSource(id)} className={`flex min-h-[170px] flex-col items-center justify-center gap-1 rounded-3xl border-2 p-3 text-center shadow-[0_10px_40px_rgba(0,0,0,0.35)] transition-transform active:scale-[0.97] disabled:opacity-60 ${cls}`}>
      <span className="text-[50px] leading-none drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)]" aria-hidden>{icon}</span>
      <span className="mt-1 text-[23px] font-black leading-tight text-white max-[380px]:text-[20px]">{label}</span>
      {off ? (
        <span className="text-[13px] font-bold leading-snug text-statusAmber">{off}</span>
      ) : (
        <span className="text-[14px] font-bold leading-snug text-gray-200/90">
          <span className="whitespace-nowrap">📦 <b className="font-numbers text-white">{count(stockOf[id].packets)}</b> {id === "retail" ? "كيس" : "باكت"}</span>{" "}
          <span className="block whitespace-nowrap">🛍️ <b className="font-numbers text-white">{count(stockOf[id].sacks)}</b> شيكارة</span>
        </span>
      )}
    </button>
  );
  const Side = ({ label, v, cls }: { label: string; v: FactorySide; cls: string }) => (
    <div data-side className="flex flex-wrap items-baseline gap-x-2 rounded-xl bg-background/60 px-3 py-2">
      <b className={`text-[15px] ${cls}`}>{label}</b>
      <span className="text-[13px] text-gray-400">
        {count(v.invoices)} فاتورة{v.packets > 0 && ` · ${count(v.packets)} باكت`}{v.bags > 0 && ` · ${count(v.bags)} كيس`}{v.sacks > 0 && ` · ${count(v.sacks)} شيكارة`}
      </span>
      <b className="ms-auto font-numbers text-[17px] text-white">{money(v.total)}</b>
    </div>
  );
  const Tile = ({ kind, icon, label, hint, cls }: { kind: RepSaleKind; icon: string; label: string; hint: string; cls: string }) => (
    <button type="button" data-tile={kind} onClick={() => source && onNew(kind, source)} className={`flex min-h-[150px] flex-col items-center justify-center gap-1 rounded-3xl border-2 p-3 shadow-[0_10px_40px_rgba(0,0,0,0.35)] transition-transform active:scale-[0.97] ${cls}`}>
      <span className="text-[54px] leading-none drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)]" aria-hidden>{icon}</span>
      <span className="mt-1 text-[25px] font-black leading-tight text-white">{label}</span>
      <span className="text-[14px] font-bold text-gray-200/80">{hint}</span>
    </button>
  );
  const Cell = ({ label, value, sub, cls = "text-white" }: { label: string; value: string; sub?: string; cls?: string }) => (
    <div className="min-w-0 rounded-xl bg-background/60 px-1 py-2">
      <p className="text-[13px] text-gray-400">{label}</p>
      <p className={`font-numbers text-[20px] font-extrabold leading-tight max-[380px]:text-[17px] ${cls}`}>{value}</p>
      {sub && <p className="text-[12px] text-gray-400">{sub}</p>}
    </div>
  );
  const isToday = day === (data?.today ?? cairoToday());
  return (
    <div className={wide ? "grid min-h-full grid-cols-[minmax(0,1fr)_minmax(360px,30%)] grid-rows-[auto_1fr] items-start gap-x-5 gap-y-4 pb-2" : "flex flex-col gap-4 pb-4"}>
      <div className={`flex flex-col gap-3 ${wide ? "col-start-1 row-start-1" : ""}`}>
      <div className="flex min-h-11 items-center gap-2">
        {source && <button type="button" onClick={() => setSource(null)} aria-label="غيّر المصدر" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cardBorder bg-card/80 text-gray-200"><ArrowRight size={20} /></button>}
        <h1 data-step={source ?? "source"} className="min-w-0 text-[21px] font-black text-white">{source ? <>{SOURCE_TEXT[source]} <span className="text-[16px] font-bold text-gray-400">— هتبيع إيه؟</span></> : "هتبيع منين؟"}</h1>
        <button type="button" data-open-log onClick={() => setLog(true)} className="ms-auto min-h-11 shrink-0 rounded-xl border border-cardBorder bg-card/80 px-3 text-[15px] font-bold text-gray-200 active:bg-white/5">🧾 سجل العمليات</button>
      </div>
      <div className={`grid grid-cols-2 ${wide ? "gap-4 [&>button]:min-h-[190px]" : "gap-3"}`}>
        {!source ? (
          <>
            <SourceTile id="retail" icon="🏪" label="قطاعي" off={retailOff} cls="border-sky-400/60 bg-gradient-to-b from-sky-500/25 to-sky-950/40" />
            <SourceTile id="main" icon="🏭" label="المخزن الرئيسي" cls="border-violet-400/50 bg-gradient-to-b from-violet-500/25 to-violet-950/40" />
          </>
        ) : (
          <>
        <Tile kind="sacks" icon="🛍️" label="شكاير" hint={`الموجود ${count(stockOf[source].sacks)} شيكارة`} cls="border-emerald-400/50 bg-gradient-to-b from-emerald-500/25 to-emerald-950/40" />
        <Tile kind="packets" icon="📦" label="باكتات" hint={`الموجود ${count(stockOf[source].packets)} ${source === "retail" ? "كيس" : "باكت"}`} cls="border-brandOrange/60 bg-gradient-to-b from-brandOrange/25 to-orange-950/40" />
          </>
        )}
      </div>
      </div>
      {waiting > 0 && (
        <button type="button" onClick={onWaiting} className={`${wide ? "col-start-1 row-start-2" : ""} rounded-2xl border border-statusAmber/60 bg-statusAmber/10 px-4 py-2.5 text-[15px] font-extrabold text-statusAmber`}>
          ⏳ {waiting} فاتورة لسه على الجهاز ومتبعتتش — اضغط تشوفها
        </button>
      )}

      <section data-summary className={`${wide ? "sticky top-0 col-start-2 row-span-2 row-start-1" : ""} flex flex-col gap-2 rounded-2xl border border-cardBorder bg-card/80 p-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[18px] font-extrabold text-white">📊 {isToday ? "ملخص النهارده" : "ملخص اليوم"}</h2>
          <DayPick value={day} onChange={setDay} title="اختار اليوم" />
        </div>
        {!s ? (
          <p className={`py-6 text-center ${error ? "font-bold text-statusRed" : "text-gray-400"}`}>{error ?? "جاري التحميل…"}</p>
        ) : (
          <>
            {error && <p className="text-center text-[13px] text-statusAmber">آخر نسخة محفوظة — {error}</p>}
            <div className="grid grid-cols-3 gap-2 text-center">
              <Cell label="فواتير" value={count(s.invoices)} />
              <Cell label="🛍️ شكاير" value={count(s.sacks)} sub={money(s.sacksTotal)} cls="text-emerald-300" />
              <Cell label="📦 باكتات" value={count(s.packets)} sub={`${s.bags ? `+ ${count(s.bags)} كيس · ` : ""}${money(s.packetsTotal)}`} cls="text-brandOrange" />
            </div>
            {s.retail && s.main && (
              <div data-sides className="flex flex-col gap-1.5">
                <Side label="🏪 قطاعي" v={s.retail} cls="text-sky-300" />
                <Side label="🏭 رئيسي" v={s.main} cls="text-violet-300" />
              </div>
            )}
            <div className="rounded-xl border border-brandOrange/40 bg-brandOrange/10 py-2 text-center">
              <p className="text-[13px] text-gray-300">إجمالي المبيعات</p>
              <p className="font-numbers text-[30px] font-black leading-tight text-white">{money(s.total)} <span className="text-[15px] text-gray-400">ج.م</span></p>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <Cell label="💵 نقدي" value={money(s.cash)} cls="text-statusGreen" />
              <Cell label="📱 محافظ" value={money(s.wallets)} cls="text-sky-300" />
              <Cell label="📒 آجل" value={money(s.credit)} cls="text-statusAmber" />
            </div>
            <div className="text-center">
              <Cell label="💵 تحصيل من العملاء" value={data!.collectionsOk ? `${money(s.collected)} ج.م` : "مش متاح دلوقتي"} sub={data!.collectionsOk ? `${s.collections} تحصيل` : undefined} cls="text-statusGreen" />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
