"use client";

// شاشة "ملخص الشهر" (من كارت ملخص الشهر في صفحة البداية): 10 مربعات (5 × 2) لكل قسم رقم كبير وسطرين ونسبة عن
// الشهر اللي فات، ومنتقي شهر. البيانات من /api/month-summary (كاش 5 دقايق). الضغط على مربع بيفتح صفحته
// The "ملخص الشهر" view (from the launcher tile): 10 boxes (5 x 2), each with a big number, two lines and a trend vs
// last month, plus a month picker. Data from /api/month-summary (5 min cache). Tapping a box opens its page
import { useState, type CSSProperties } from "react";
import useSWR from "swr";
import MonthPicker from "@/components/customers/MonthPicker";
import { formatNumber, formatTime12 } from "@/lib/format";
import { currentMonth } from "@/lib/month";
import type { MonthSummary, SummaryBox, SummaryBoxId } from "@/lib/month-summary-types";
import { PressCard } from "./LauncherPage";
import TileArt from "./TileArt";

const BOXES: { id: SummaryBoxId; title: string; art: string; color: string }[] = [
  { id: "sales", title: "المبيعات", art: "sales", color: "#38BDF8" },
  { id: "collection", title: "التحصيل والمديونية", art: "rep", color: "#06B6D4" },
  { id: "production", title: "الإنتاج", art: "production", color: "#3B82F6" },
  { id: "stock", title: "المخازن", art: "stock", color: "#C8873A" },
  { id: "treasury", title: "الخزنة الرئيسية", art: "treasury", color: "#22C55E" },
  { id: "wallets", title: "الخزن والمحافظ", art: "wallets", color: "#A78BFA" },
  { id: "suppliers", title: "الموردين", art: "suppliers", color: "#F59E0B" },
  { id: "charity", title: "الصدقات", art: "charity", color: "#EC4899" },
  { id: "attendance", title: "الحضور", art: "attendance", color: "#FF7A00" },
  { id: "customers", title: "العملاء", art: "customers", color: "#14B8A6" },
];

const REFRESH_MS = 5 * 60_000;
const fetcher = async (url: string): Promise<MonthSummary> => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

const fmt = (v: number | null | undefined, decimals = 0) =>
  v === null || v === undefined || !Number.isFinite(v)
    ? "—"
    : decimals > 0
      ? v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
      : formatNumber(Math.round(v));

function Trend({ trend, note }: { trend: SummaryBox["trend"]; note?: string }) {
  if (!trend) return <span className="ms-trend-label">{note ?? ""}</span>;
  if (trend.pct === null) return <span className="ms-trend-label">مفيش مقارنة بالشهر اللي فات</span>;
  const up = trend.pct > 0;
  const flat = trend.pct === 0;
  const good = flat ? null : up === (trend.goodWhenUp !== false);
  return (
    <span className="ms-trend-row">
      <span className={`ms-trend font-numbers ${good === null ? "is-flat" : good ? "is-good" : "is-bad"}`} dir="ltr">
        {flat ? "■" : up ? "▲" : "▼"} {Math.abs(trend.pct).toLocaleString("en-US", { maximumFractionDigits: 1 })}
        {trend.points ? "" : "%"}
      </span>
      <span className="ms-trend-label">
        {trend.points ? "نقطة · " : ""}
        {trend.label ? `${trend.label} · ` : ""}عن الشهر اللي فات
      </span>
    </span>
  );
}

export default function MonthSummaryView({ onOpenBox }: { onOpenBox: (id: SummaryBoxId) => void }) {
  const [month, setMonth] = useState(currentMonth());
  const { data, error, isValidating } = useSWR<MonthSummary>(`/api/month-summary?month=${month}`, fetcher, {
    refreshInterval: REFRESH_MS,
    keepPreviousData: true,
    revalidateOnFocus: false,
    errorRetryInterval: 30_000,
  });
  const view = data && data.month === month ? data : undefined;
  const stale = !!data && data.month !== month;

  return (
    <div className="ms-root">
      <div className="ms-bar">
        <span className="ms-bar-title">📊 ملخص الشهر</span>
        <MonthPicker variant="header" value={month} onChange={setMonth} loading={isValidating && !view} />
        {data && <span className="ms-bar-updated">آخر تحديث {formatTime12(data.updatedAt)}</span>}
        {view?.isCurrent && <span className="ms-bar-updated">· الشهر الحالي بيتقارن بنفس الأيام من الشهر اللي فات</span>}
      </div>
      <div className={`lt-grid ms-grid${stale ? " is-stale" : ""}`} style={{ "--cols": 5, "--rows": 2 } as CSSProperties}>
        {BOXES.map((b, i) => {
          const box = (view ?? (stale ? data : undefined))?.boxes[b.id];
          const loading = !data && !error;
          return (
            <PressCard key={b.id} color={b.color} index={i} href="#" onActivate={() => onOpenBox(b.id)} className="ms-box">
              <span className="lt-art">
                <TileArt art={b.art} />
              </span>
              <span className="lt-title">{b.title}</span>
              {loading ? (
                <span className="lt-number">
                  <span className="lt-skel" aria-busy="true" />
                </span>
              ) : (
                <span className="lt-number ms-number">
                  <span className="lt-value">
                    <b dir="ltr" className={`font-numbers${box?.main != null && box.main < 0 ? " lt-neg" : ""}`}>
                      {fmt(box?.main, box?.decimals)}
                    </b>
                    {box && <span className="lt-unit">{box.unit}</span>}
                  </span>
                  {(box?.lines ?? []).map((line) => (
                    <span key={line.label} className="ms-line">
                      <span className="ms-line-label">{line.label}:</span>{" "}
                      {line.text !== undefined ? (
                        <b>{line.text}</b>
                      ) : (
                        <>
                          <b dir="ltr" className={`font-numbers${line.value != null && line.value < 0 ? " lt-neg" : ""}`}>
                            {fmt(line.value)}
                          </b>{" "}
                          {line.unit}
                        </>
                      )}
                    </span>
                  ))}
                  {box ? <Trend trend={box.trend} note={box.note} /> : null}
                </span>
              )}
            </PressCard>
          );
        })}
      </div>
    </div>
  );
}
