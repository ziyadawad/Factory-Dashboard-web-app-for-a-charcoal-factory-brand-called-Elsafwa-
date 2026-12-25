"use client";

import { Fragment } from "react";
import useSWR from "swr";
import { Flame, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { KilnStatus, ProductionData } from "@/lib/types";
import { formatDayName, formatNumber, formatTime12, toEnglishDigits } from "@/lib/format";
import { formatKg, formatTons, monthDays, typeColor } from "@/lib/production-stats";
import { useIdleClose } from "@/lib/useIdleClose";
import { monthName } from "./SalesCommon";
import { ProductionTarget } from "./ProductionPage";
import { TypeBadge, TypeIcon } from "./TypeBadge";

// لوحة تفاصيل فرن أو نوع: طرحات الشهر ده يوم بيوم بالأوزان (من نفس بيانات الصفحة، بتتحدث معاها)
// A kiln's or type's details: this month's exits day by day with weights (from the page data, refreshed with it)

const n = (text: string) => (
  <span dir="ltr" className="font-numbers tabular-nums">
    {text}
  </span>
);

// خانة ممتلئ / فاضي (كجم) أو ترول / غرفة، و"—" لو مش متسجلة - a full / empty (kg) or trolley / room cell, "—" when not recorded
const kgCell = (kg: number | null) =>
  kg !== null ? (
    <>
      {n(formatKg(kg))} <span className="text-gray-500 text-[0.85em]">كجم</span>
    </>
  ) : (
    <span className="text-gray-600">—</span>
  );
const textCell = (value: string) => (value ? n(toEnglishDigits(value)) : <span className="text-gray-600">—</span>);

function Box({ label, value, unit, color = "text-white" }: { label: string; value: string; unit?: string; color?: string }) {
  return (
    <div className="flex-1 min-w-0 rounded-xl bg-background/60 border border-cardBorder px-3 py-1 text-center">
      <p className="text-gray-400 whitespace-nowrap text-[0.9em]">{label}</p>
      <p className={`font-extrabold text-[1.4em] leading-tight whitespace-nowrap ${color}`}>
        {n(value)}
        {unit && <span className="text-gray-500 text-[0.6em] font-semibold"> {unit}</span>}
      </p>
    </div>
  );
}

// ===== سجل حالة الفرن (اللي اتغير من الداشبورد) - the kiln's status history (changes made from the dashboard) =====
type Change = { id: number; from: KilnStatus; to: KilnStatus; note: string; by: string; at: string };
const STATUS_CHIP: Record<KilnStatus, { label: string; className: string }> = {
  working: { label: "🟢 شغالة", className: "bg-statusGreen/15 text-statusGreen" },
  maintenance: { label: "🟡 صيانة", className: "bg-[#FFC400]/15 text-[#FFC400]" },
  stopped: { label: "🔴 متوقفة", className: "bg-statusRed/15 text-statusRed" },
};
const cairoDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" });
const historyFetcher = (url: string) => fetch(url, { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));

function StatusHistory({ kiln, status }: { kiln: string; status?: KilnStatus }) {
  // الحالة في المفتاح: لما تتغير السجل بيتحمّل تاني - the status is in the key: a change reloads the history
  const { data, error } = useSWR<{ history: Change[]; logAvailable: boolean }>(
    `/api/kiln-status?kiln=${encodeURIComponent(kiln)}&s=${status ?? ""}`,
    historyFetcher,
    { revalidateOnFocus: false }
  );
  const chip = (s: KilnStatus) => <span className={`rounded-full px-2 font-bold whitespace-nowrap ${STATUS_CHIP[s].className}`}>{STATUS_CHIP[s].label}</span>;
  return (
    <div className="shrink-0 max-h-[45%] min-h-0 rounded-xl bg-background/60 border border-cardBorder p-3 flex flex-col">
      <h4 className="font-bold text-white mb-1 shrink-0">🔧 سجل حالة الفرن</h4>
      <div className="min-h-0 overflow-auto">
        {error ? (
          <p className="text-gray-500 py-2">السجل مش متاح دلوقتي</p>
        ) : !data ? (
          <p className="text-gray-500 py-2">…</p>
        ) : data.history.length === 0 ? (
          <p className="text-gray-500 py-2">{data.logAvailable ? "مفيش تغييرات متسجلة من الداشبورد لسه" : "السجل مش متاح (DATABASE_URL مش متظبط)"}</p>
        ) : (
          <ul className="divide-y divide-cardBorder/60">
            {data.history.map((c) => (
              <li key={c.id} className="py-1.5 leading-[1.8]">
                <p className="flex items-center gap-2 flex-wrap">
                  <span className="text-gray-300 whitespace-nowrap">
                    {formatDayName(cairoDate.format(new Date(c.at)))} · {n(formatTime12(c.at, true))}
                  </span>
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    {chip(c.from)}
                    <span className="text-gray-500">←</span>
                    {chip(c.to)}
                  </span>
                </p>
                {(c.note || c.by) && (
                  <p className="text-gray-400 text-[0.92em]">
                    {c.note && <span className="text-gray-200">{c.note}</span>}
                    {c.note && c.by && <span className="text-gray-600"> · </span>}
                    {c.by && <span>بواسطة {c.by}</span>}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function ProductionDetailsPanel({ data, target, onClose }: { data: ProductionData; target: ProductionTarget; onClose: () => void }) {
  useIdleClose(onClose);
  const { total, days } = monthDays(data, target.kind, target.name);
  const isKiln = target.kind === "kiln";
  const color = isKiln ? "#FF7A00" : typeColor(data, target.name);
  const status = isKiln ? data.kilns.find((k) => k.name === target.name)?.status : undefined;
  const unweighed = total.count - total.weighed;
  // كل أيام الشهر لحد النهارده (اليوم من غير طرحات = صفر) - every day of the month up to today (no exits = zero)
  const byDate = new Map(days.map((d) => [d.date, d.tally]));
  const daily = Array.from({ length: Number(data.today.slice(8)) }, (_, i) => {
    const tally = byDate.get(`${data.today.slice(0, 8)}${String(i + 1).padStart(2, "0")}`);
    return { day: i + 1, value: !tally ? 0 : total.weighed > 0 ? Math.round((tally.kg / 1000) * 100) / 100 : tally.batches };
  });
  const th = "px-3 py-2 font-semibold text-gray-400 whitespace-nowrap border-b border-cardBorder";
  const td = "px-3 border-b border-cardBorder/60";

  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/75 p-4" onClick={onClose} role="dialog" aria-modal="true">
      <div
        className="w-full h-full max-w-[1500px] bg-card border border-cardBorder rounded-2xl flex flex-col overflow-hidden shadow-2xl text-[15px] min-[1600px]:text-[17px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 flex items-center gap-4 px-5 py-3 border-b border-cardBorder">
          {isKiln ? <Flame size={32} className="text-brandOrange shrink-0" /> : <TypeIcon label={target.name} size={32} />}
          <h2 className="font-extrabold text-white text-[24px] min-[1600px]:text-[26px] leading-[1.5] whitespace-nowrap">
            {isKiln ? toEnglishDigits(target.name) : <span style={{ color }}>{target.name}</span>}
            <span className="text-gray-400 font-semibold text-[0.7em]">
              {" "}
              — طرحات شهر {monthName(data.monthStart.slice(0, 7))} {n(data.monthStart.slice(0, 4))}
            </span>
          </h2>
          {status && (
            <span
              className={`rounded-full px-3 font-bold leading-[2] ${
                status === "working" ? "bg-statusGreen/15 text-statusGreen" : status === "maintenance" ? "bg-statusAmber/15 text-statusAmber" : "bg-statusRed/15 text-statusRed"
              }`}
            >
              {status === "working" ? "شغالة" : status === "maintenance" ? "صيانة" : "متوقفة"}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="ms-auto p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white hover:border-gray-500"
          >
            <X size={26} />
          </button>
        </div>

        <div className="shrink-0 flex items-stretch gap-3 px-5 py-3 border-b border-cardBorder">
          <Box label="خشب دخل الأفران (صافي)" value={formatTons(total.kg)} unit="طن خشب" color="text-brandOrange" />
          <Box label="عدد الطرحات" value={formatNumber(total.batches)} />
          <Box label="عدد الترولات" value={formatNumber(total.count)} />
          <Box
            label="متوسط وزن الطرحة"
            value={total.weighedBatches ? formatTons(total.batchKg / total.weighedBatches) : "—"}
            unit={total.weighedBatches ? "طن" : undefined}
          />
          <Box label="بدون وزن" value={formatNumber(unweighed)} unit="ترول" color={unweighed ? "text-gray-300" : "text-gray-600"} />
          <Box label="أيام فيها طرحات" value={formatNumber(days.length)} unit="يوم" />
        </div>

        <div data-m-stack className="flex-1 min-h-0 grid gap-4 px-5 py-3" style={{ gridTemplateColumns: "minmax(0,1.25fr) minmax(0,1fr)" }}>
          {/* يوم بيوم - day by day */}
          <div className="min-h-0 overflow-auto rounded-xl border border-cardBorder">
            {days.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xl text-gray-400">لا توجد طرحات في الشهر ده</div>
            ) : (
              <table className="w-full border-separate border-spacing-0 leading-[2]">
                <thead className="sticky top-0 z-10 bg-card">
                  <tr>
                    <th className={`${th} text-center`}>الساعة</th>
                    <th className={`${th} text-start`}>{isKiln ? "النوع" : "الفرن"}</th>
                    <th className={`${th} text-center`}>الصافي</th>
                    <th className={`${th} text-center`}>ممتلئ</th>
                    <th className={`${th} text-center`}>فاضي</th>
                    <th className={`${th} text-center`}>الترول</th>
                    <th className={`${th} text-center`}>الغرفة</th>
                  </tr>
                </thead>
                <tbody>
                  {days.map((day) => (
                    <Fragment key={day.date}>
                      <tr>
                        <td colSpan={7} className="px-4 py-0.5 border-b border-cardBorder bg-background/70 font-bold">
                          <span className="text-white">{formatDayName(day.date)}</span>
                          <span className="text-gray-500"> — </span>
                          <span className="text-gray-200">
                            {n(formatNumber(day.tally.batches))} طرحة · {n(formatNumber(day.tally.count))} ترول
                          </span>
                          <span className="text-gray-500"> · </span>
                          <span className="text-brandOrange">{n(formatTons(day.tally.kg))} طن خشب</span>
                          {day.tally.count > day.tally.weighed && (
                            <span className="text-gray-500 font-normal"> ({day.tally.count - day.tally.weighed} ترول بدون وزن)</span>
                          )}
                        </td>
                      </tr>
                      {day.exits.map((e) => {
                        return (
                          <tr key={e.liveId ?? e.id} className="hover:bg-white/5">
                            <td className={`${td} text-center text-gray-300`}>{n(formatTime12(e.time))}</td>
                            <td className={`${td} font-semibold`}>
                              {isKiln ? (
                                <TypeBadge label={e.type} iconSize={20} />
                              ) : (
                                <span className="text-gray-100">{toEnglishDigits(e.kiln || "—")}</span>
                              )}
                            </td>
                            <td className={`${td} text-center`}>
                              {e.kg !== null ? (
                                <span className="text-white font-bold">
                                  {n(formatKg(e.kg))} <span className="text-gray-500 font-normal text-[0.85em]">كجم</span>
                                </span>
                              ) : (
                                <span className="text-gray-500">بدون وزن</span>
                              )}
                            </td>
                            <td className={`${td} text-center text-gray-200`}>{kgCell(e.fullKg)}</td>
                            <td className={`${td} text-center text-gray-200`}>{kgCell(e.emptyKg)}</td>
                            <td className={`${td} text-center text-gray-200`}>{textCell(e.trolley)}</td>
                            <td className={`${td} text-center text-gray-200`}>{textCell(e.room)}</td>
                          </tr>
                        );
                      })}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* رسم كل يوم، وتحته سجل حالة الفرن - a bar per day, with the kiln's status history under it */}
          <div className="min-h-0 flex flex-col gap-3">
            <div className="flex-1 min-h-0 rounded-xl bg-background/60 border border-cardBorder p-3 flex flex-col">
            <h4 className="font-bold text-white mb-1 shrink-0">{total.weighed > 0 ? "الأطنان كل يوم" : "عدد الطرحات كل يوم (مفيش أوزان)"}</h4>
            <div dir="ltr" className="flex-1 min-h-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={daily} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="#2a3346" vertical={false} />
                  <XAxis dataKey="day" tick={{ fill: "#9CA3AF", fontSize: 12 }} tickLine={false} axisLine={{ stroke: "#2a3346" }} interval={0} />
                  <YAxis tick={{ fill: "#9CA3AF", fontSize: 12 }} tickLine={false} axisLine={false} width={44} allowDecimals={total.weighed > 0} />
                  <Tooltip
                    cursor={{ fill: "rgba(255,255,255,0.05)" }}
                    contentStyle={{ background: "#111827", border: "1px solid #2a3346", borderRadius: 10, direction: "rtl" }}
                    labelFormatter={(day) => `يوم ${day}`}
                    formatter={(value) => [total.weighed > 0 ? `${Number(value).toFixed(2)} طن` : `${value} طرحة`, ""]}
                  />
                  <Bar dataKey="value" fill={color} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            </div>
            {isKiln && <StatusHistory kiln={target.name} status={status} />}
          </div>
        </div>
      </div>
    </div>
  );
}
