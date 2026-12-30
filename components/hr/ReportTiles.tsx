"use client";

// 📑 تقارير الـ HR: مربع لكل تقرير، وبعده يوم أو من / إلى، وبعدها التقرير بيتفتح - one tile per report, then a day or from / to, then it opens
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { HrReportId } from "@/lib/hr-daily-types";
import { btnMain, btnPlain, Modal } from "../control/ui";
import { cairoToday, DateButton, shiftDay } from "../DatePick";
import { HrInputPanel, HrReportWindow } from "../ready-reports/HrReports";
import MonthSheet from "./MonthSheet";

type TileId = "month" | "salary" | HrReportId | "input" | "all";
interface Pick { id: TileId; from: string; to: string }
const TILES: { id: TileId; icon: string; name: string; needs: "salary" | "reports" | "input"; oneDay?: boolean }[] = [
  { id: "month", icon: "📅", name: "حضور وغياب الشهر", needs: "salary" },
  { id: "salary", icon: "💰", name: "الحضور والمرتبات", needs: "salary", oneDay: true },
  { id: "h1", icon: "🏭", name: "حضور مصنع الانتاج", needs: "reports" },
  { id: "h2", icon: "📦", name: "حضور مصنع التعبئة", needs: "reports" },
  { id: "h3", icon: "🧾", name: "يومية العمال", needs: "reports" },
  { id: "h4", icon: "⏱️", name: "اضافي العمال", needs: "reports" },
  { id: "input", icon: "✏️", name: "بيانات اليوم", needs: "input", oneDay: true },
  { id: "all", icon: "⬇️", name: "الكل في PDF", needs: "reports" },
];
const FIRST_DAY = "2026-01-01";
const MAX_DAYS = 31;

export default function ReportTiles({ can, onSalary, onClose }: { can: Record<"salary" | "reports" | "input", boolean>; onSalary: (day: string) => void; onClose: () => void }) {
  const [ask, setAsk] = useState<(typeof TILES)[number] | null>(null);
  const [open, setOpen] = useState<Pick | null>(null);
  const close = () => setOpen(null);
  const go = (from: string, to: string) => {
    const id = ask!.id;
    setAsk(null);
    if (id === "salary") onSalary(from);
    else setOpen({ id, from, to });
  };
  return createPortal(
    <>
      <div data-hr-reports-panel className="m-keep fixed inset-0 below-hdr z-[80] flex flex-col bg-[#05070c]/[0.98]" dir="rtl" role="dialog" aria-modal="true" aria-label="التقارير">
        <div className="flex shrink-0 items-center gap-2 border-b border-cardBorder bg-card px-3 py-2">
          <h3 className="min-w-0 flex-1 truncate text-[20px] font-extrabold text-white">📑 التقارير</h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder text-gray-300 hover:text-white"><X className="h-5 w-5" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="mx-auto grid max-w-[1100px] grid-cols-2 gap-3 min-[640px]:grid-cols-4 min-[1024px]:gap-4">
            {TILES.filter((t) => can[t.needs]).map((t) => (
              <button key={t.id} type="button" data-tile={t.id} onClick={() => setAsk(t)} className="flex min-h-[132px] min-w-0 flex-col items-center justify-center gap-2.5 rounded-2xl border border-cardBorder bg-card px-2 py-4 text-center transition-colors hover:border-brandOrange hover:bg-brandOrange/10 min-[1024px]:min-h-[170px]">
                <span className="text-[40px] leading-none min-[1024px]:text-[50px]" aria-hidden>{t.icon}</span>
                <span className="text-[17px] font-extrabold leading-snug text-white min-[1024px]:text-[19px]">{t.name}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      {ask && <PeriodSheet title={`${ask.icon} ${ask.name}`} oneDay={ask.oneDay} startOfMonth={ask.id === "month"} onClose={() => setAsk(null)} onOpen={go} />}
      {open?.id === "month" && <MonthSheet from={open.from} to={open.to} onClose={close} />}
      {open?.id === "input" && <HrInputPanel start={open.from} onClose={close} />}
      {open && open.id !== "month" && open.id !== "input" && open.id !== "salary" && <HrReportWindow report={open.id === "all" ? "h1" : open.id} all={open.id === "all"} from={open.from} to={open.to} onClose={close} />}
    </>,
    document.body
  );
}

function PeriodSheet({ title, oneDay, startOfMonth, onClose, onOpen }: { title: string; oneDay?: boolean; startOfMonth: boolean; onClose: () => void; onOpen: (from: string, to: string) => void }) {
  const today = cairoToday();
  const [several, setSeveral] = useState(startOfMonth);
  const [from, setFrom] = useState(startOfMonth ? `${today.slice(0, 8)}01` : today);
  const [to, setTo] = useState(today);
  const last = shiftDay(from, MAX_DAYS - 1);
  const max = last < today ? last : today;
  // «إلى» عمرها ما تسبق «من»، ولا تعدي 31 يوم - "to" never falls before "from" nor beyond 31 days
  useEffect(() => setTo((t) => (t < from ? from : t > max ? max : t)), [from, max]);
  const tab = (on: boolean) => `${btnPlain} flex-1 !min-h-[44px] ${on ? "!border-brandOrange !text-brandOrange" : ""}`;
  const label = "flex items-center justify-between gap-3 text-[16px] font-bold text-gray-300";
  return (
    <Modal title={title} onClose={onClose}>
      <div data-period className="flex flex-col gap-4">
        {!oneDay && (
          <div className="flex gap-2">
            <button type="button" data-period-one aria-pressed={!several} onClick={() => (setSeveral(false), setFrom(today))} className={tab(!several)}>يوم واحد</button>
            <button type="button" data-period-range aria-pressed={several} onClick={() => setSeveral(true)} className={tab(several)}>من / إلى</button>
          </div>
        )}
        <div className={label}>{several ? "من" : "اليوم"}<DateButton size="lg" value={from} min={FIRST_DAY} max={today} title={several ? "من يوم" : "اختار اليوم"} onChange={setFrom} /></div>
        {several && <div className={label}>إلى<DateButton size="lg" value={to} min={from} max={max} title="إلى يوم" onChange={setTo} /></div>}
        <button type="button" data-period-open onClick={() => onOpen(from, several ? to : from)} className={`${btnMain} !min-h-[52px] !text-[18px]`}>افتح</button>
      </div>
    </Modal>
  );
}
