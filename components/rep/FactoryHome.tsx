"use client";

// 🏭 الشاشة الرئيسية للمصنع: قطاعي / رئيسي بس + «🧾 سجل العمليات» (FactoryLog). جوه كل مخزن: شكاير / باكتات وملخص المخزن ده لوحده
// The factory's home: only retail / main + the log screen (FactoryLog). Inside a warehouse: sacks / packets and that warehouse's own summary
import { useState } from "react";
import type { RepCustomer, RepOptions, RepReceipt, RepSaleKind } from "@/lib/rep-types";
import { RETAIL, SOURCE_TEXT, type SaleSource } from "@/lib/retail";
import { ArrowRight, ChevronDown } from "lucide-react";
import { cairoToday, DayPick } from "../DatePick";
import { money } from "./api";
import FactoryLog, { useFactoryDay } from "./FactoryLog";

const count = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });

export default function FactoryHome({ wide = false, options, refreshKey, waiting, box: source, pick, onBox: setSource, onNew, onDetails, onWaiting }: {
  wide?: boolean; // 💻 لابتوب: الكروت في ناحية والملخص في ناحية - laptop: the tiles on one side, the summary on the other
  options: RepOptions; // الأرصدة على كروت المصدر - the stock on the source tiles
  refreshKey: number;
  waiting: number; // فواتير لسه على الجهاز - invoices still on the device
  box: SaleSource | null; // المخزن المفتوح، null = الرئيسية - the open warehouse, null = home
  pick: { customer: RepCustomer; kind: RepSaleKind } | null; // فاتورة لعميل مستنية اختيار المخزن - a customer's invoice waiting for the warehouse
  onBox: (box: SaleSource | null) => void;
  onNew: (kind: RepSaleKind, source: SaleSource) => void;
  onDetails: (r: RepReceipt, invoice: string | null) => void;
  onWaiting: () => void;
}) {
  const [open, setOpen] = useState(false); // 📱 الملخص بيتفتح بضغطة - on a phone the summary opens with a tap
  const [day, setDay] = useState(cairoToday);
  const [log, setLog] = useState(false);
  const { data, error } = useFactoryDay(day, refreshKey);
  if (log) return <FactoryLog day={day} onDay={setDay} data={data} error={error} onDetails={onDetails} onBack={() => setLog(false)} />;

  // ملخص المخزن المفتوح بس (نسخة قديمة من غير الفلوس = لسه بيحمّل) - the open warehouse only (an old copy without the money = still loading)
  const side = source ? data?.summary[source] : undefined;
  const s = side?.money ? { ...side, money: side.money } : undefined;
  // 📦 ملخص رصيد كل مصدر - each source's stock at a glance
  const whole = (list: { stock: number }[] | undefined) => (list ?? []).reduce((t, p) => t + Math.floor(Math.max(0, p.stock)), 0);
  const stockOf: Record<SaleSource, Record<RepSaleKind, number>> = {
    retail: { packets: whole(options.retail?.products), sacks: whole(options.retail?.sacks.filter((p) => p.uom !== RETAIL.units.ton)) },
    main: { packets: whole(options.products), sacks: (options.sacks?.products ?? []).reduce((t, p) => t + Object.values(p.stocks ?? {}).reduce((x, q) => x + Math.floor(Math.max(0, q)), 0), 0) },
  };
  const retailOff = options.retail ? options.retail.problem : "حدّث الصفحة";
  const SourceTile = ({ id, icon, label, off, cls }: { id: SaleSource; icon: string; label: string; off?: string | null; cls: string }) => (
    <button type="button" data-source-tile={id} disabled={!!off} onClick={() => setSource(id)} className={`flex min-h-[210px] flex-col items-center justify-center gap-1 rounded-3xl border-2 p-3 text-center shadow-[0_10px_40px_rgba(0,0,0,0.35)] transition-transform active:scale-[0.97] disabled:opacity-60 ${cls}`}>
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
  const Row = ({ label, value, cls }: { label: string; value: number; cls: string }) => (
    <p className="flex items-baseline justify-between gap-2 rounded-xl bg-background/60 px-3 py-2">
      <span className="text-[14px] text-gray-400">{label}</span>
      <b className={`font-numbers text-[18px] font-extrabold ${cls}`}>{money(value)}</b>
    </p>
  );
  const title = isToday ? "ملخص النهارده" : "ملخص اليوم";
  const summary = source && (
    <section data-summary={source} className={`${wide ? "sticky top-0 col-start-2 row-span-2 row-start-1" : ""} flex flex-col gap-2 rounded-2xl border border-cardBorder bg-card/80 p-3`}>
      {wide ? (
        <h2 className="text-[17px] font-extrabold text-white">📊 {title} <span className="whitespace-nowrap text-[14px] text-gray-400">— {SOURCE_TEXT[source]}</span></h2>
      ) : (
        <button type="button" data-summary-toggle aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-h-11 items-center gap-2 text-start">
          <span className="min-w-0 flex-1 text-[16px] font-extrabold text-white">📊 {title}</span>
          <b className="shrink-0 font-numbers text-[19px] font-black text-white">{s ? money(s.total) : "…"} <span className="text-[13px] text-gray-400">ج.م</span></b>
          <ChevronDown size={20} className={`shrink-0 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      )}
      {(wide || open) && (
        <>
          <DayPick value={day} onChange={setDay} title="اختار اليوم" />
          {!s ? (
            <p className={`py-6 text-center ${error ? "font-bold text-statusRed" : "text-gray-400"}`}>{error ?? "جاري التحميل…"}</p>
          ) : (
            <>
              {error && <p className="text-center text-[13px] text-statusAmber">آخر نسخة محفوظة — {error}</p>}
              <div className="grid grid-cols-3 gap-1.5 text-center">
                <Cell label="فواتير" value={count(s.invoices)} />
                <Cell label="🛍️ شكاير" value={count(s.sacks)} sub={money(s.money.sacks)} cls="text-emerald-300" />
                {source === "retail"
                  ? <Cell label="📦 أكياس" value={count(s.bags)} sub={`${s.packets ? `+ ${count(s.packets)} باكت · ` : ""}${money(s.money.packets)}`} cls="text-brandOrange" />
                  : <Cell label="📦 باكتات" value={count(s.packets)} sub={money(s.money.packets)} cls="text-brandOrange" />}
              </div>
              <div className="rounded-xl border border-brandOrange/40 bg-brandOrange/10 py-2 text-center">
                <p className="text-[13px] text-gray-300">إجمالي المبيعات</p>
                <p className="font-numbers text-[26px] font-black leading-tight text-white">{money(s.total)} <span className="text-[15px] text-gray-400">ج.م</span></p>
              </div>
              <Row label="💵 نقدي" value={s.money.cash} cls="text-statusGreen" />
              <Row label="📱 محافظ" value={s.money.wallets} cls="text-sky-300" />
              <Row label="📒 آجل" value={s.money.credit} cls="text-statusAmber" />
              {/* 💼 الخزنة واحدة للمخزنين: كل النقدي اللي لسه ماتورّدش - one box for both warehouses: all the cash not deposited yet */}
              {data?.box !== undefined && (
                <p data-factory-box className="flex items-baseline justify-between gap-2 rounded-xl border border-statusGreen/40 bg-statusGreen/10 px-3 py-2">
                  <span className="text-[14px] font-bold text-gray-200">💼 خزنة المصنع <span className="text-[12px] font-normal text-gray-400">(دلوقتي)</span></span>
                  <b className="font-numbers text-[18px] font-extrabold text-statusGreen">{data.box ? money(data.box.balance) : "—"}</b>
                </p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
  return (
    <div className={wide && source ? "grid min-h-full grid-cols-[minmax(0,1fr)_minmax(250px,26%)] grid-rows-[auto_1fr] items-start gap-x-5 gap-y-4 pb-2" : "flex flex-col gap-4 pb-4"}>
      <div className={`flex flex-col gap-3 ${wide && source ? "col-start-1 row-start-1" : ""}`}>
        <div className="flex min-h-11 items-center gap-2">
          {source && <button type="button" data-back-home onClick={() => (setOpen(false), setSource(null))} aria-label="ارجع للرئيسية" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-cardBorder bg-card/80 text-gray-200"><ArrowRight size={20} /></button>}
          <h1 data-step={source ?? "source"} className="min-w-0 text-[21px] font-black text-white">
            {source ? <>{SOURCE_TEXT[source]} <span className="text-[16px] font-bold text-gray-400">— هتبيع إيه؟</span></> : "هتبيع منين؟"}
            {!source && pick && <span className="block break-words text-[14px] font-bold text-brandOrange">فاتورة {pick.kind === "sacks" ? "شكاير" : "باكتات"} لـ {pick.customer.name}</span>}
          </h1>
          {!source && <button type="button" data-open-log onClick={() => setLog(true)} className="ms-auto min-h-11 shrink-0 rounded-xl border border-cardBorder bg-card/80 px-3 text-[15px] font-bold text-gray-200 active:bg-white/5">🧾 سجل العمليات</button>}
        </div>
        {!wide && summary}
        <div className={`grid grid-cols-2 ${wide ? `gap-4 ${source ? "[&>button]:min-h-[190px]" : "[&>button]:min-h-[280px]"}` : "gap-3"}`}>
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
      {source && waiting > 0 && (
        <button type="button" onClick={onWaiting} className={`${wide ? "col-start-1 row-start-2" : ""} rounded-2xl border border-statusAmber/60 bg-statusAmber/10 px-4 py-2.5 text-[15px] font-extrabold text-statusAmber`}>
          ⏳ {waiting} فاتورة لسه على الجهاز ومتبعتتش — اضغط تشوفها
        </button>
      )}
      {wide && summary}
    </div>
  );
}
