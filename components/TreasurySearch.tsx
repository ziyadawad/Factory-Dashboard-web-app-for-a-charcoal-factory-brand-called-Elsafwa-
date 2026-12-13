"use client";

// 🔍 بحث لوحة الخزنة / المحافظ: خانة بحث باقتراحات (جهات، أنواع مصروفات، حسابات، نص حر) وشاشة تحليل جوه نفس اللوحة
// (إجمالي، شهور، تفصيل بالبند / العربية / النوع، السطور بإجمالي متراكم، PDF / Excel). قراية بس
// The treasury / wallet panel search: a box with suggestions (parties, expense types, accounts, free text) and an
// analysis view inside the same panel (total, months, breakdowns, the lines with a running subtotal, PDF / Excel). Read-only
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { ExternalLink, Search, X } from "lucide-react";
import { formatNumber } from "@/lib/format";
import type { SearchAnalysis, SearchEntry, SearchKind, SearchScope, SearchSuggestion, SearchSuggestions } from "@/lib/treasury-search-types";
import { dayLabel, KIND_LABEL, monthLabel, Part, scopeLabel, searchReport, summarize } from "@/lib/treasury-search-report";

export type SearchPick = { kind: SearchKind; value: string; label: string };

const fetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

const n = (value: number) => (
  <span dir="ltr" className="font-numbers tabular-nums">
    {formatNumber(Math.round(value))}
  </span>
);

// ===== خانة البحث - the search box =====
const NOTE_STYLE: Record<string, string> = {
  مورد: "bg-blue-400/20 text-blue-300",
  عميل: "bg-statusGreen/15 text-statusGreen",
  موظف: "bg-sky-400/20 text-sky-300",
  "نوع مصروف": "bg-brandOrange/15 text-brandOrange",
  حساب: "bg-purple-400/20 text-purple-300",
  "نص حر": "bg-gray-500/25 text-gray-100",
};

let warmed = false;

export function TreasurySearchBox({ onPick }: { onPick: (pick: SearchPick) => void }) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q.trim()), 220);
    return () => clearTimeout(timer);
  }, [q]);
  const { data, isLoading } = useSWR<SearchSuggestions>(debounced ? `/api/account/search?q=${encodeURIComponent(debounced)}` : null, fetcher, {
    revalidateOnFocus: false,
    keepPreviousData: true,
    shouldRetryOnError: false,
  });
  const items = useMemo(() => data?.groups.flatMap((g) => g.items) ?? [], [data]);
  useEffect(() => setActive(0), [data]);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, []);

  const pick = (s: SearchSuggestion) => {
    onPick({ kind: s.kind, value: s.value, label: s.kind === "text" && s.label.startsWith("كل اللي") ? s.value : s.label });
    setOpen(false);
  };
  // أول ما الخانة تتفتح: الفهرس يتجهز على السيرفر (من غير ما يبطّأ فتح اللوحة) - on first focus the server builds the index
  const warm = () => {
    if (warmed) return;
    warmed = true;
    fetch("/api/account/search?warm=1").catch(() => {
      warmed = false;
    });
  };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      // Esc يقفل القايمة بس (مش اللوحة) - Esc closes the list only (not the panel)
      if (open || q) {
        e.stopPropagation();
        e.nativeEvent.stopImmediatePropagation();
        if (open) setOpen(false);
        else setQ("");
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, Math.max(0, items.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      const chosen = items[active];
      if (chosen && debounced === q.trim()) pick(chosen);
      else if (q.trim()) {
        onPick({ kind: "text", value: q.trim(), label: q.trim() });
        setOpen(false);
      }
    }
  };

  let index = -1;
  return (
    <div ref={box} className="relative w-[min(460px,100%)]">
      <div className="flex items-center gap-2 rounded-xl border border-cardBorder bg-background/70 px-3 focus-within:border-brandOrange">
        <Search size={18} className="shrink-0 text-gray-400" />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            warm();
            setOpen(true);
          }}
          onKeyDown={onKey}
          placeholder="🔍 ابحث عن بند، جهة، أو نوع مصروف…"
          className="min-w-0 flex-1 bg-transparent py-1.5 text-gray-100 placeholder:text-gray-500 outline-none"
          aria-label="ابحث عن بند، جهة، أو نوع مصروف"
        />
        {q && (
          <button type="button" onClick={() => setQ("")} aria-label="مسح" className="text-gray-500 hover:text-white">
            <X size={16} />
          </button>
        )}
      </div>
      {open && q.trim() && (
        <div className="absolute z-30 mt-1 w-[min(560px,90vw)] max-h-[60vh] overflow-auto rounded-xl border border-cardBorder bg-card shadow-2xl py-1">
          {!data || (isLoading && debounced !== data.q) ? (
            <p className="px-4 py-3 text-gray-400">جاري البحث… (أول مرة بتاخد ثواني)</p>
          ) : data.groups.length === 0 ? (
            <p className="px-4 py-3 text-gray-400">مفيش نتايج في آخر 13 شهر</p>
          ) : (
            data.groups.map((g) => (
              <div key={g.kind} className="py-1">
                <p className="px-4 pt-1 text-[0.8em] font-bold text-gray-500">{g.title}</p>
                {g.items.map((s) => {
                  index += 1;
                  const i = index;
                  return (
                    <button
                      key={`${s.kind}|${s.label}`}
                      type="button"
                      onMouseEnter={() => setActive(i)}
                      onClick={() => pick(s)}
                      className={`w-full flex items-center gap-2 px-4 py-1 text-start ${active === i ? "bg-white/10" : "hover:bg-white/5"}`}
                    >
                      <span className={`shrink-0 rounded-full px-2 text-[0.75em] font-bold ${NOTE_STYLE[s.note] ?? "bg-gray-500/20 text-gray-300"}`}>{s.note}</span>
                      <span className="min-w-0 flex-1 truncate text-gray-100" title={s.label}>
                        {s.label}
                      </span>
                      <span className="shrink-0 text-[0.8em] text-gray-400">
                        {n(s.count)} سطر · {n(s.total)} ج.م
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

// ===== شاشة التحليل - the analysis view =====
type RangeId = "month" | "3m" | "6m" | "year" | "custom";
const RANGES: { id: RangeId; label: string }[] = [
  { id: "month", label: "الشهر ده" },
  { id: "3m", label: "آخر 3 شهور" },
  { id: "6m", label: "آخر 6 شهور" },
  { id: "year", label: "السنة دي" },
  { id: "custom", label: "مدة مخصوصة" },
];
const cairoToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
function monthStartBack(today: string, back: number): string {
  const [y, m] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 - back, 1)).toISOString().slice(0, 10);
}
function rangeOf(id: RangeId, today: string, custom: { from: string; to: string }): { from: string; to: string } {
  if (id === "month") return { from: monthStartBack(today, 0), to: today };
  if (id === "3m") return { from: monthStartBack(today, 2), to: today };
  if (id === "6m") return { from: monthStartBack(today, 5), to: today };
  if (id === "year") return { from: `${today.slice(0, 4)}-01-01`, to: today };
  return custom;
}

const erpLink = (base: string, e: SearchEntry) => `${base}/app/${e.voucherType.toLowerCase().replace(/\s+/g, "-")}/${encodeURIComponent(e.voucherNo)}`;
type ChipFilter = { dim: "desc" | "vehicle" | "type"; label: string } | null;
const DIM_OF: Record<NonNullable<ChipFilter>["dim"], (e: SearchEntry) => string> = { desc: (e) => e.desc, vehicle: (e) => e.vehicle, type: (e) => e.type };
const PAGE = 600;

export function TreasurySearchAnalysis({ accountNumber, pick, onBack }: { accountNumber: string; pick: SearchPick; onBack: () => void }) {
  const today = useMemo(cairoToday, []);
  const [rangeId, setRangeId] = useState<RangeId>("6m");
  const [custom, setCustom] = useState(() => ({ from: monthStartBack(today, 5), to: today }));
  const [scope, setScope] = useState<SearchScope>("all");
  const [month, setMonth] = useState<string | null>(null);
  const [chip, setChip] = useState<ChipFilter>(null);
  const [limit, setLimit] = useState(PAGE);
  const [busy, setBusy] = useState<"pdf" | "xlsx" | null>(null);
  const range = rangeOf(rangeId, today, custom);
  const validRange = /^\d{4}-\d{2}-\d{2}$/.test(range.from) && /^\d{4}-\d{2}-\d{2}$/.test(range.to) && range.from <= range.to;
  const query = new URLSearchParams({ account: accountNumber, kind: pick.kind, value: pick.value, from: range.from, to: range.to, scope });
  const url = validRange ? `/api/account/search?${query}` : null;
  const { data, error, isLoading } = useSWR<SearchAnalysis>(url, fetcher, { revalidateOnFocus: false, keepPreviousData: true, shouldRetryOnError: false });
  useEffect(() => {
    setMonth(null);
    setChip(null);
    setLimit(PAGE);
  }, [url]);

  const summary = useMemo(() => (data ? summarize(data, month) : null), [data, month]);
  const fullSummary = useMemo(() => (data ? summarize(data) : null), [data]);
  // السطور بعد فلتر الشهر والشريحة، والإجمالي المتراكم (الأحدث الأول) - the lines after the month / chip filters, with a
  // running subtotal (newest first)
  const rows = useMemo(() => {
    if (!data) return [];
    const sign = fullSummary?.direction === "in" ? -1 : 1;
    let running = 0;
    return data.entries
      .filter((e) => (!month || e.date.startsWith(month)) && (!chip || DIM_OF[chip.dim](e).trim() === chip.label))
      .map((e) => {
        running += sign * e.amount;
        return { e, running };
      });
  }, [data, month, chip, fullSummary]);

  const stale = !!data && isLoading;
  const maxMonth = Math.max(1, ...(fullSummary?.months.map((m) => m.total) ?? [1]));
  const word = fullSummary?.direction === "in" ? "الوارد" : "المنصرف";
  const tab = (on: boolean) =>
    `shrink-0 rounded-xl border px-3.5 py-1 font-semibold whitespace-nowrap ${on ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-background/70 text-gray-300 hover:border-gray-500"}`;

  const downloadPdf = async () => {
    if (!data) return;
    setBusy("pdf");
    try {
      const { downloadReportPdf } = await import("./hr-report-pdf");
      await downloadReportPdf(searchReport(data, month));
    } finally {
      setBusy(null);
    }
  };
  const downloadXlsx = async () => {
    if (!url) return;
    setBusy("xlsx");
    try {
      const res = await fetch(`${url}&format=xlsx${month ? `&month=${month}` : ""}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { saveBlob } = await import("./hr-report-pdf");
      saveBlob(await res.blob(), `تحليل ${pick.label}.xlsx`.replace(/[\\/:*?"<>|]+/g, " "));
    } catch {
      alert("Excel مانزلش — جرب تاني");
    } finally {
      setBusy(null);
    }
  };

  const chips = (title: string, dim: NonNullable<ChipFilter>["dim"], list: Part[]) =>
    list.length > 0 ? (
      <div className="flex items-start gap-2 min-w-0">
        <span className="shrink-0 pt-1 text-[0.85em] font-bold text-gray-500 w-[9.5em]">{title}</span>
        <div className="flex flex-wrap gap-1.5 min-w-0">
          {list.map((p) => {
            const on = chip?.dim === dim && chip.label === p.label;
            return (
              <button
                key={p.label}
                type="button"
                onClick={() => setChip(on ? null : { dim, label: p.label })}
                disabled={p.label === "تاني"}
                className={`rounded-full border px-3 leading-[1.9] text-[0.9em] ${
                  on ? "border-brandOrange bg-brandOrange/20 text-white" : "border-cardBorder bg-background/60 text-gray-200 hover:border-gray-500"
                }`}
              >
                {p.label} · <b>{n(p.amount)}</b> <span className="text-gray-400">({p.pct}%)</span>
              </button>
            );
          })}
        </div>
      </div>
    ) : null;

  const th = "px-2.5 py-2 font-semibold text-gray-400 whitespace-nowrap border-b border-cardBorder bg-card";
  const td = "px-2.5 border-b border-cardBorder/60 align-middle";
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* العنوان والمدى والنطاق والتصدير - title, range, scope and export */}
      <div className="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-2.5 border-b border-cardBorder">
        <button type="button" onClick={onBack} className="flex items-center gap-1.5 rounded-xl border border-cardBorder bg-background/70 px-3.5 py-1 font-bold text-gray-200 hover:border-gray-500">
          ← رجوع
        </button>
        <span className="rounded-full bg-brandOrange/15 px-2.5 text-[0.85em] font-bold text-brandOrange">{KIND_LABEL[pick.kind]}</span>
        <h3 className="min-w-0 max-w-[40vw] truncate font-extrabold text-white text-[1.35em]" title={pick.label}>
          {pick.label}
        </h3>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {RANGES.map((r) => (
            <button key={r.id} type="button" onClick={() => setRangeId(r.id)} className={tab(rangeId === r.id)}>
              {r.label}
            </button>
          ))}
          {rangeId === "custom" && (
            <span className="flex items-center gap-1.5 text-gray-300">
              من
              <input type="date" value={custom.from} max={today} onChange={(e) => setCustom({ ...custom, from: e.target.value })} className="rounded-lg border border-cardBorder bg-background px-2 py-0.5 text-gray-100 [color-scheme:dark]" />
              لحد
              <input type="date" value={custom.to} max={today} onChange={(e) => setCustom({ ...custom, to: e.target.value })} className="rounded-lg border border-cardBorder bg-background px-2 py-0.5 text-gray-100 [color-scheme:dark]" />
            </span>
          )}
        </div>
      </div>
      <div className="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-2 border-b border-cardBorder">
        <div className="flex rounded-xl border border-cardBorder overflow-hidden">
          {(
            [
              ["this", "الخزنة دي بس"],
              ["all", "كل الخزن والمحافظ"],
            ] as [SearchScope, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setScope(id)}
              className={`px-3.5 py-1 font-semibold whitespace-nowrap ${scope === id ? "bg-brandOrange/20 text-brandOrange" : "bg-background/70 text-gray-300 hover:text-white"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {/* الملخص - the summary */}
        {summary && data && (
          <div className={`flex flex-wrap items-baseline gap-x-4 gap-y-1 ${stale ? "opacity-50" : ""}`}>
            <span className="text-gray-400">
              إجمالي {word}
              {month ? ` (${monthLabel(month)})` : ""}:{" "}
              <b className={`text-[1.45em] font-extrabold ${fullSummary?.direction === "in" ? "text-statusGreen" : "text-statusRed"}`}>{n(summary.total)}</b> ج.م
            </span>
            <span className="text-gray-400">
              عدد السطور: <b className="text-gray-100">{n(summary.count)}</b>
            </span>
            {!month && (
              <span className="text-gray-400">
                المتوسط الشهري: <b className="text-gray-100">{n(summary.avgPerMonth)}</b> ج.م
              </span>
            )}
            {fullSummary?.direction === "out" && summary.in > 0 && <span className="text-statusGreen">وارد: {n(summary.in)}</span>}
            {fullSummary?.direction === "in" && summary.out > 0 && <span className="text-statusRed">منصرف: {n(summary.out)}</span>}
            <span className="text-[0.85em] text-gray-500">
              {dayLabel(data.from)} ← {dayLabel(data.to)} · {scopeLabel(data)}
            </span>
          </div>
        )}
        <div className="ms-auto flex items-center gap-2">
          <button type="button" disabled={!data || !!busy} onClick={downloadPdf} className="rounded-xl border border-cardBorder bg-background/70 px-3.5 py-1 font-bold text-gray-100 hover:border-gray-500 disabled:opacity-50">
            {busy === "pdf" ? "جاري…" : "📄 PDF"}
          </button>
          <button type="button" disabled={!data || !!busy} onClick={downloadXlsx} className="rounded-xl border border-cardBorder bg-background/70 px-3.5 py-1 font-bold text-gray-100 hover:border-gray-500 disabled:opacity-50">
            {busy === "xlsx" ? "جاري…" : "📊 Excel"}
          </button>
        </div>
      </div>

      {!data ? (
        <div className="flex-1 flex items-center justify-center text-xl text-gray-400">
          {!validRange ? "اختار مدة صحيحة" : error && !isLoading ? "غير متصل — جرب تاني بعد شوية" : "جاري التحليل… (أول مرة بتاخد ثواني)"}
        </div>
      ) : (
        <div className={`flex-1 min-h-0 overflow-auto ${stale ? "opacity-60" : ""}`}>
          {/* عمود لكل شهر (الضغط بيفلتر السطور) - a bar per month (tap filters the lines) */}
          {fullSummary && (
            <div className="px-5 pt-3 pb-2 border-b border-cardBorder">
              <div className="flex items-end gap-2 h-[150px]">
                {fullSummary.months.map((m) => {
                  const on = month === m.month;
                  const h = m.total > 0 ? Math.max(4, Math.round((m.total / maxMonth) * 100)) : 0;
                  return (
                    <button
                      key={m.month}
                      type="button"
                      onClick={() => setMonth(on ? null : m.month)}
                      className={`group flex-1 min-w-[42px] max-w-[200px] h-full flex flex-col items-center justify-end gap-0.5 rounded-lg ${on ? "bg-white/10" : "hover:bg-white/5"}`}
                      title={`${monthLabel(m.month)}: ${formatNumber(Math.round(m.total))} ج.م (${m.count} سطر)`}
                    >
                      <span className={`text-[0.8em] font-bold whitespace-nowrap ${on ? "text-white" : "text-gray-200"}`}>{m.total > 0 ? n(m.total) : "—"}</span>
                      <span
                        className={`w-[70%] rounded-t-md ${on ? "bg-brandOrange" : month ? "bg-brandOrange/35" : fullSummary.direction === "in" ? "bg-statusGreen/70" : "bg-brandOrange/80"}`}
                        style={{ height: `${h}%` }}
                      />
                      <span className="text-[0.75em] text-gray-400 whitespace-nowrap">{monthLabel(m.month).replace(/ \d{4}$/, "")}</span>
                    </button>
                  );
                })}
              </div>
              {month && (
                <button type="button" onClick={() => setMonth(null)} className="mt-1 text-[0.85em] font-bold text-brandOrange hover:underline">
                  عرض كل الشهور ✕
                </button>
              )}
            </div>
          )}

          {/* التفصيل - the breakdowns */}
          {summary && (summary.byDesc.length > 0 || summary.byVehicle.length > 0 || summary.byType.length > 0) && (
            <div className="px-5 py-2.5 border-b border-cardBorder flex flex-col gap-2">
              {chips("حسب البند", "desc", summary.byDesc)}
              {chips("حسب العربية / المعدة", "vehicle", summary.byVehicle)}
              {chips("حسب نوع المصروف", "type", summary.byType)}
            </div>
          )}

          {/* السطور - the lines */}
          {rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-xl text-gray-400">مفيش سطور في المدة دي</p>
          ) : (
            <table className="w-full border-separate border-spacing-0 leading-[1.9]">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className={`${th} text-center`}>التاريخ</th>
                  <th className={`${th} text-start`}>رقم المستند</th>
                  <th className={`${th} text-start`}>البيان / السطر</th>
                  <th className={`${th} text-start`}>النوع / الحساب</th>
                  <th className={`${th} text-start`}>الجهة</th>
                  <th className={`${th} text-center`}>المبلغ</th>
                  <th className={`${th} text-center`}>الإجمالي المتراكم</th>
                  <th className={`${th} text-start`}>سجّلها</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map(({ e, running }) => (
                  <tr key={e.id} className="hover:bg-white/5">
                    <td className={`${td} text-center text-gray-300 whitespace-nowrap`}>
                      <span dir="ltr" className="font-numbers tabular-nums">
                        {Number(e.date.slice(8, 10))}/{Number(e.date.slice(5, 7))}/{e.date.slice(2, 4)}
                      </span>
                    </td>
                    <td className={`${td} whitespace-nowrap leading-tight py-1`}>
                      {data.erpUrl ? (
                        <a href={erpLink(data.erpUrl, e)} target="_blank" rel="noopener noreferrer" className="group inline-flex items-center gap-1 text-sky-300 hover:underline" title="افتح في ERPNext">
                          <span dir="ltr" className="font-numbers">{e.voucherNo}</span>
                          <ExternalLink size={13} className="opacity-60 group-hover:opacity-100" />
                        </a>
                      ) : (
                        <span dir="ltr" className="font-numbers text-gray-200">{e.voucherNo}</span>
                      )}
                      <span className="block text-gray-500 text-[0.75em]">{e.voucherType}</span>
                    </td>
                    <td className={`${td} max-w-[30vw]`}>
                      <span className="block truncate text-gray-100" title={e.desc}>
                        {e.desc || <span className="text-gray-600">—</span>}
                      </span>
                      {(e.detail || e.vehicle) && (
                        <span className="block truncate text-[0.8em] leading-[1.5] text-gray-500" title={[e.vehicle, e.detail].filter(Boolean).join(" · ")}>
                          {[e.vehicle && `🚚 ${e.vehicle}`, e.detail].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </td>
                    <td className={`${td} max-w-[14vw]`}>
                      <span className="block truncate text-gray-200" title={e.type || e.account}>
                        {e.type || e.account || "—"}
                      </span>
                      {e.type && e.account && <span className="block truncate text-[0.8em] leading-[1.5] text-gray-500">{e.account}</span>}
                    </td>
                    <td className={`${td} max-w-[14vw]`}>
                      <span className="block truncate text-gray-200" title={e.party}>
                        {e.party || <span className="text-gray-600">—</span>}
                      </span>
                    </td>
                    <td className={`${td} text-center font-bold whitespace-nowrap ${e.amount > 0 ? "text-statusRed" : "text-statusGreen"}`}>
                      {n(Math.abs(e.amount))}
                      <span className="block text-[0.7em] leading-[1.3] font-semibold opacity-80">{e.amount > 0 ? "منصرف" : "وارد"}</span>
                    </td>
                    <td className={`${td} text-center text-white font-semibold whitespace-nowrap`}>{n(running)}</td>
                    <td className={`${td} text-gray-300 whitespace-nowrap`}>{e.owner}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {rows.length > limit && (
            <div className="py-3 text-center">
              <button type="button" onClick={() => setLimit(limit + PAGE * 3)} className="rounded-xl border border-cardBorder bg-background/70 px-4 py-1.5 font-bold text-gray-200 hover:border-gray-500">
                اعرض كمان ({n(rows.length - limit)} سطر فاضل)
              </button>
            </div>
          )}
          {data.truncated && <p className="py-2 text-center text-brandOrange">النتايج كتير — اتعرض أول {n(data.entries.length)} سطر بس. ضيّق المدة أو البحث</p>}
        </div>
      )}
    </div>
  );
}
