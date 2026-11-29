"use client";

// 📊 مطابقة الشيت: هل كل حاجة في شيتات المناديب (الـ 6 شهور) موجودة في ERPNext؟ لكل خط: عملاء الشيت، المربوطين ✓، اللي لسه
// مش مربوطين (قايمة)، وللمربوطين أي خانة في الشيت مش في ERPNext ومعاها «📄 خد الشيت» (بيتكتب على طول) أو «✓ سيب السيستم»
// Sheet coverage: is everything in the reps' sheets in ERPNext? Per route: sheet customers, linked ✓, not linked yet (list),
// and for linked ones every sheet field ERPNext lacks, with take-the-sheet (written at once) or keep-the-system
import { useMemo, useState } from "react";
import useSWR from "swr";
import { formatNumber } from "@/lib/format";
import type { Coverage, CoverageField, CoverageGap } from "@/lib/sheet-coverage";
import type { DraftFields } from "@/lib/customer-types";
import { fetcher, fmtDate, N } from "./common";

const FIELD: Record<CoverageField, string> = { mobile: "☎️ الموبايل", area: "📍 المنطقة", address: "🏠 العنوان", governorate: "المحافظة" };
const STATUS: Record<string, string> = { new: "➕ عميل جديد (لسه متعملش — اسمه موجود في ERPNext، محتاج «هو ده»)", dismissed: "✓ سيبه", open: "🔎 مستني قرار" };

export default function SheetCoverage({ route, routeName, onOpen, save, by }: {
  route: string | null; // خط واحد، أو null = كل الخطوط - one route, or null = all
  routeName: (id: string) => string;
  onOpen: (id: string) => void;
  save: (id: string, fields: DraftFields) => Promise<boolean>; // «📄 خد الشيت» = تعديل عادي (على ERPNext على طول) - a normal edit
  by: () => string;
}) {
  const { data, error, isLoading, mutate } = useSWR<Coverage>("/api/customers/sheet-coverage", fetcher, { revalidateOnFocus: false });
  const [tab, setTab] = useState<"gaps" | "diffs" | "unlinked">("gaps");
  const [busy, setBusy] = useState<string | null>(null);
  const routes = useMemo(() => (data?.routes ?? []).filter((r) => route === null || r.route === route), [data, route]);
  const gaps = routes.flatMap((r) => r.gaps.map((g) => ({ ...g, route: r.route })));
  // مختلف: ERPNext فيه قيمة تانية (عمرها ما بتتكتب فوقها لوحدها) - different: ERPNext has another value (never overwritten by itself)
  const diffs = routes.flatMap((r) => r.diffs.map((g) => ({ ...g, route: r.route })));
  const shownGaps = tab === "diffs" ? diffs : gaps;
  const unlinked = routes.flatMap((r) => r.unlinked.map((u) => ({ ...u, route: r.route })));
  const sum = (f: (r: (typeof routes)[number]) => number) => routes.reduce((t, r) => t + f(r), 0);
  const take = async (g: CoverageGap) => {
    setBusy(`${g.customerId}|${g.field}`);
    try {
      if (await save(g.customerId, { [g.field]: g.sheet } as DraftFields)) await mutate();
    } finally {
      setBusy(null);
    }
  };
  const keep = async (g: CoverageGap & { route: string }) => {
    setBusy(`${g.customerId}|${g.field}`);
    try {
      const res = await fetch("/api/customers/sheet-coverage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId: g.customerId, field: g.field, sheet: g.sheet, erp: g.erp, route: g.route, by: by() }),
      });
      if (!res.ok) alert(`حصلت مشكلة (${res.status})`);
      await mutate();
    } finally {
      setBusy(null);
    }
  };
  const th = "px-1.5 py-1.5 text-center font-semibold text-gray-400 border-b border-cardBorder truncate";
  const td = "px-1.5 py-1 border-b border-cardBorder/60 text-center";
  const act = "px-2 py-0.5 rounded-lg border text-[13px] font-bold whitespace-nowrap disabled:opacity-40";
  if (error) return <p className="text-center text-statusRed py-12">مقدرناش نجيب المطابقة — جرّب تاني</p>;
  if (isLoading || !data) return <p className="text-center text-gray-400 py-12">جاري المطابقة مع ERPNext...</p>;
  return (
    <div className="h-full min-h-0 flex flex-col gap-2">
      {/* لكل خط: عملاء الشيت / مربوطين / كاملين / مش مربوطين / خانات ناقصة - per route */}
      <div className="shrink-0 grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.max(1, routes.length)}, minmax(0, 1fr))` }}>
        {routes.map((r) => {
          const ok = r.unlinked.length === 0 && r.gaps.length === 0;
          return (
            <div key={r.route || "none"} className={`rounded-2xl border px-3 py-2 ${ok ? "border-statusGreen/50 bg-statusGreen/10" : "border-cardBorder bg-card/90"}`}>
              <p className="text-[15px] font-extrabold text-white">{routeName(r.route)}</p>
              <p className="text-[13px] text-gray-300 leading-[1.8]">
                عملاء الشيت <N value={r.sheetCustomers} className="text-white font-extrabold" /> · مربوطين ✓ <N value={r.linked} className="text-statusGreen font-extrabold" />
                {" "}(كاملين <N value={r.complete} className="text-statusGreen font-bold" />)
              </p>
              <p className="text-[13px] leading-[1.8]">
                <span className={r.unlinked.length ? "text-statusAmber font-bold" : "text-gray-500"}>🔗 مش مربوطين {formatNumber(r.unlinked.length)}</span>
                <span className="text-gray-600"> · </span>
                <span className={r.gaps.length ? "text-statusRed font-bold" : "text-gray-500"}>⚠ ناقص في ERPNext {formatNumber(r.gaps.length)}</span>
                {r.decided > 0 && <span className="text-gray-500"> · قرارك {formatNumber(r.decided)}</span>}
              </p>
            </div>
          );
        })}
      </div>
      <div className="shrink-0 flex flex-wrap items-center gap-2" role="tablist">
        {([
          ["gaps", `⚠ ناقص في ERPNext`, gaps.length],
          ["diffs", `↔ مختلف عن ERPNext`, diffs.length],
          ["unlinked", `🔗 مش مربوطين`, unlinked.length],
        ] as const).map(([k, label, n]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`rounded-full border px-3 py-1 text-[14px] font-bold ${tab === k ? "border-brandOrange bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white" : "border-cardBorder bg-card text-gray-200 hover:bg-white/5"}`}
          >
            {label} <span className={`font-numbers ${tab === k ? "text-white" : "text-brandOrange"}`}>{formatNumber(n)}</span>
          </button>
        ))}
        <p className="ms-auto text-[12px] text-gray-400">
          {formatNumber(data.records)} سجل من الـ 6 شيتات · الإجمالي: {formatNumber(sum((r) => r.sheetCustomers))} عميل · مربوطين {formatNumber(sum((r) => r.linked))} ·
          آخر تحديث للسجلات بـ <span dir="ltr" className="font-numbers">npm run customers:import-sheets -- --records-only</span>
        </p>
      </div>
      <div className="rv-wrap flex-1 min-h-0 overflow-y-auto overflow-x-hidden rounded-2xl border border-cardBorder bg-card/90 p-3">
        {tab !== "unlinked" ? (
          shownGaps.length === 0 ? (
            <p className="text-center text-statusGreen font-bold py-12">{tab === "diffs" ? "✓ مفيش اختلافات مستنية قرار" : "✓ كل خانات الشيت للعملاء المربوطين موجودة في ERPNext"}</p>
          ) : (
            <table className="rv-table border-separate border-spacing-0 leading-[1.9]">
              <thead>
                <tr>
                  <th className={`${th} text-start`}>العميل</th>
                  {route === null && <th className={th} style={{ width: 70 }}>الخط</th>}
                  <th className={th} style={{ width: 110 }}>الخانة</th>
                  <th className={th} style={{ width: "24%" }}>📄 في الشيت</th>
                  <th className={th} style={{ width: "24%" }}>🖥️ في ERPNext</th>
                  <th className={th} style={{ width: 230 }}></th>
                </tr>
              </thead>
              <tbody>
                {shownGaps.map((g) => {
                  const k = `${g.customerId}|${g.field}`;
                  const mono = g.field === "mobile" ? "font-numbers" : "";
                  return (
                    <tr key={k} className="hover:bg-white/5">
                      <td className="px-1.5 py-1 border-b border-cardBorder/60">
                        <button type="button" onClick={() => onOpen(g.customerId)} className="text-white font-semibold hover:underline text-start leading-snug line-clamp-2 break-words">
                          {g.name}
                        </button>
                      </td>
                      {route === null && <td className={`${td} text-gray-200 font-bold`}>{routeName(g.route)}</td>}
                      <td className={`${td} text-gray-300`}>{FIELD[g.field]}</td>
                      <td className={`${td} text-sky-300 ${mono}`} dir={g.field === "mobile" ? "ltr" : undefined}>{g.sheet}</td>
                      <td className={`${td} text-gray-300 ${mono}`} dir={g.field === "mobile" ? "ltr" : undefined}>
                        {g.erp || <span className="text-statusRed">فاضي</span>}
                        {g.pending && <span className="block text-[11px] text-statusAmber">⏳ متعدل ولسه متسجلش</span>}
                      </td>
                      <td className={td}>
                        <div className="flex items-center gap-1 justify-end">
                          <button type="button" disabled={busy === k} onClick={() => void take(g)} className={`${act} border-sky-400/60 text-sky-200 hover:bg-sky-400/10`}>
                            {busy === k ? "..." : "📄 خد الشيت"}
                          </button>
                          <button type="button" disabled={busy === k || !g.erp} onClick={() => void keep(g)} className={`${act} border-cardBorder text-gray-200 hover:bg-white/5`} title="ERPNext بيفضل زي ما هو">
                            ✓ سيب السيستم
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )
        ) : unlinked.length === 0 ? (
          <p className="text-center text-statusGreen font-bold py-12">✓ كل عملاء الشيت مربوطين بعملاء في ERPNext</p>
        ) : (
          <table className="rv-table border-separate border-spacing-0 leading-[1.9]">
            <thead>
              <tr>
                <th className={`${th} text-start`}>الاسم في الشيت</th>
                {route === null && <th className={th} style={{ width: 70 }}>الخط</th>}
                <th className={th} style={{ width: 130 }}>الموبايل</th>
                <th className={th} style={{ width: 130 }}>المنطقة</th>
                <th className={th} style={{ width: 100 }}>المحافظة</th>
                <th className={th} style={{ width: 96 }}>آخر ظهور</th>
                <th className={th} style={{ width: "30%" }}>الحالة</th>
              </tr>
            </thead>
            <tbody>
              {unlinked.map((u) => (
                <tr key={u.key} className="hover:bg-white/5">
                  <td className="px-1.5 py-1 border-b border-cardBorder/60 text-white font-semibold">{u.name}</td>
                  {route === null && <td className={`${td} text-gray-200 font-bold`}>{routeName(u.route)}</td>}
                  <td className={`${td} text-gray-300 font-numbers`} dir="ltr">{u.mobiles.join("، ") || "—"}</td>
                  <td className={`${td} text-gray-300`}>{u.area || "—"}</td>
                  <td className={`${td} text-gray-300`}>{u.governorate || "—"}</td>
                  <td className={`${td} text-gray-400`}>{u.last ? fmtDate(u.last) : "—"}</td>
                  <td className={`${td} text-[12px] ${u.status === "dismissed" ? "text-gray-500" : "text-statusAmber"} font-bold`}>{STATUS[u.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
