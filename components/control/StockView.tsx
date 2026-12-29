"use client";

// 👁️ عرض مخزن (مشاهدة بس): الأصناف بالكمية والوحدة والقيمة + بحث + ERPNext. group = null: كل المخازن (الجدول الكبير بفلاتره)
// Viewing a warehouse (read only): items with quantity, unit and value + search + ERPNext. group = null: every warehouse (the big table and its filters)
import { useMemo, useState } from "react";
import type { StockPayload, WarehouseGroup, WarehouseKind } from "@/lib/stock-admin-types";
import { GROUPS, groupSummary, matches, moneyText, qtyIn, qtyText, shortTitle, warehousesIn } from "./stock-shared";
import { btnPlain, card, field } from "./ui";

const KINDS: { id: WarehouseKind; title: string }[] = [
  { id: "finished", title: "منتج تام" },
  { id: "raw", title: "خامات / تعبئة" },
  { id: "van", title: "العربيات" },
  { id: "other", title: "مخازن تانية" },
];

export default function StockView({ data, group: only, onLog, onRetailLog }: { data: StockPayload; group: WarehouseGroup | null; onLog: (warehouse: string) => void; onRetailLog: () => void }) {
  const [q, setQ] = useState("");
  const [wh, setWh] = useState("");
  const [group, setGroup] = useState("");
  const rows = useMemo(() => {
    const by = new Map<string, Map<string, { qty: number; value: number }>>();
    for (const b of data.bins) (by.get(b.code) ?? by.set(b.code, new Map()).get(b.code)!).set(b.warehouse, b);
    return data.items.map((i) => ({ item: i, at: by.get(i.code) ?? new Map<string, { qty: number; value: number }>() }));
  }, [data]);
  const own = only ? warehousesIn(data, only) : data.warehouses;
  // مخزن معين، أو نوع كامل ("kind:van")؛ في «كل المخازن» الفاضي مش بياخد عمود - one warehouse, or a whole kind; the big table skips empty ones
  const cols = own.filter((w) => (!wh || wh === w.name || wh === `kind:${w.kind}`) && (only || wh === w.name || data.bins.some((b) => b.warehouse === w.name)));
  const order = KINDS.map((k) => k.id);
  if (!only) cols.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const total = (at: Map<string, { qty: number }>) => cols.reduce((t, c) => t + (at.get(c.name)?.qty ?? 0), 0);
  const value = (at: Map<string, { value: number }>) => cols.reduce((t, c) => t + (at.get(c.name)?.value ?? 0), 0);
  const shown = rows.filter((r) => (!group || r.item.group === group) && matches(q, `${r.item.name} ${r.item.code}`) && ((q.trim() !== "" && !only) || cols.some((c) => r.at.get(c.name)?.qty)));
  const g = GROUPS.find((x) => x.id === only);
  const sum = groupSummary(data, cols);
  const one = cols.length === 1 ? cols[0] : null;
  const cell = (n: number | undefined, code: string, c: (typeof cols)[number]) => (n ? qtyIn(n, code, c) : "—");
  const all = (at: Map<string, { qty: number }>, code: string) => (one ? qtyIn(total(at), code, one) : qtyText(total(at)));
  return (
    <section data-stock-view={only ?? "all"} className={`${card} flex flex-col gap-3 p-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[19px] font-extrabold text-white">{g ? `${g.icon} ${one ? one.title : g.title}` : "📋 كل المخازن"} <span className="text-[14px] font-normal text-gray-400"><span className="font-numbers">{shown.length}</span> صنف · القيمة بالتكلفة <b className="font-numbers text-[16px] text-statusGreen">{moneyText(sum.value)}</b></span></h2>
        <span className="flex flex-wrap gap-2 min-[1024px]:ms-auto max-[1023px]:w-full max-[1023px]:[&>*]:flex-1">
          {only === "retail" && <button type="button" onClick={onRetailLog} className={btnPlain}>🧾 السجل بالرصيد</button>}
          <button type="button" onClick={() => onLog(one ? one.name : only ? `group:${only}` : "")} className={btnPlain}>🧾 الحركات</button>
          {one && <a href={one.url} target="_blank" rel="noreferrer" className={`${btnPlain} !text-sky-300`}>↗ ERPNext</a>}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 دوّر على صنف…" aria-label="بحث عن صنف" className={`${field} w-full sm:w-64`} />
        {only && own.length > 1 && (
          <div role="group" aria-label="المخزن" className="flex flex-wrap gap-1.5">
            {[{ name: "", label: "الكل" }, ...own.map((w) => ({ name: w.name, label: shortTitle(w) }))].map((w) => (
              <button key={w.name} type="button" aria-pressed={wh === w.name} onClick={() => setWh(w.name)} className={`min-h-[40px] rounded-xl border px-3 text-[14px] font-bold max-[1023px]:min-h-[44px] ${wh === w.name ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background/50 text-gray-300 hover:bg-cardBorder"}`}>{w.label}</button>
            ))}
          </div>
        )}
        {!only && (
          <>
            <select value={wh} onChange={(e) => setWh(e.target.value)} aria-label="المخزن" className={`${field} max-sm:flex-1`}>
              <option value="">كل المخازن</option>
              {KINDS.map((k) => {
                const of = data.warehouses.filter((w) => w.kind === k.id);
                return of.length ? (
                  <optgroup key={k.id} label={k.title}>
                    {of.length > 1 && <option value={`kind:${k.id}`}>كل {k.title}</option>}
                    {of.map((w) => <option key={w.name} value={w.name}>{w.title}</option>)}
                  </optgroup>
                ) : null;
              })}
            </select>
            <select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="المجموعة" className={`${field} max-sm:flex-1`}>
              <option value="">كل المجموعات</option>
              {data.groups.map((x) => <option key={x}>{x}</option>)}
            </select>
          </>
        )}
      </div>
      <div className="max-h-[calc(56*var(--vh,1vh))] overflow-auto rounded-xl border border-cardBorder max-[1023px]:hidden">
        <table className="w-full border-separate border-spacing-0 text-[15px]">
          <thead className="sticky top-0 z-[2] bg-card text-[13px] text-gray-300">
            <tr>
              <th className="sticky start-0 z-[3] border-b border-cardBorder bg-card px-3 py-2 text-start">الصنف</th>
              <th className="border-b border-cardBorder px-2 py-2 text-start">الوحدة</th>
              {!one && cols.map((c) => <th key={c.name} className="border-b border-cardBorder px-2 py-2 text-center font-bold">{shortTitle(c)}</th>)}
              <th className="border-b border-cardBorder px-3 py-2 text-center text-white">{one ? "الكمية" : "الإجمالي"}</th>
              <th className="border-b border-cardBorder px-3 py-2 text-center">القيمة</th>
              <th className="border-b border-cardBorder px-2 py-2" aria-label="ERPNext" />
            </tr>
          </thead>
          <tbody>
            {shown.map(({ item, at }) => (
              <tr key={item.code} className="hover:bg-background/50">
                <th scope="row" className="sticky start-0 z-[1] border-b border-cardBorder/50 bg-card px-3 py-2 text-start font-bold text-white">{item.name}</th>
                <td className="whitespace-nowrap border-b border-cardBorder/50 px-2 py-2 text-[13px] text-gray-400">{item.uom}</td>
                {!one && cols.map((c) => <td key={c.name} className={`border-b border-cardBorder/50 px-2 py-2 text-center font-numbers ${at.get(c.name)?.qty ? "text-gray-100" : "text-gray-600"}`}>{cell(at.get(c.name)?.qty, item.code, c)}</td>)}
                <td className="border-b border-cardBorder/50 px-3 py-2 text-center font-numbers text-[17px] font-extrabold text-brandOrange">{all(at, item.code)}</td>
                <td className="whitespace-nowrap border-b border-cardBorder/50 px-3 py-2 text-center font-numbers text-gray-200">{moneyText(value(at))}</td>
                <td className="border-b border-cardBorder/50 px-2 py-2 text-center"><a href={item.url} target="_blank" rel="noreferrer" className="whitespace-nowrap text-[13px] text-sky-300 hover:underline">↗ ERPNext</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-col gap-2 min-[1024px]:hidden">
        {shown.map(({ item, at }) => (
          <li key={item.code} className="rounded-xl border border-cardBorder bg-background/40 p-3">
            <div className="flex items-baseline gap-2">
              <b className="min-w-0 flex-1 break-words text-[16px] text-white">{item.name}</b>
              <b className="font-numbers text-[20px] text-brandOrange">{all(at, item.code)}</b>
              <span className="text-[12px] text-gray-400">{item.uom}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-gray-300">
              {!one && cols.filter((c) => at.get(c.name)?.qty).map((c) => <span key={c.name}>{shortTitle(c)}: <b className="font-numbers text-white">{cell(at.get(c.name)?.qty, item.code, c)}</b></span>)}
              <span>القيمة: <b className="font-numbers text-white">{moneyText(value(at))}</b></span>
              <a href={item.url} target="_blank" rel="noreferrer" className="ms-auto inline-flex min-h-[44px] items-center text-sky-300">↗ ERPNext</a>
            </div>
          </li>
        ))}
      </ul>
      {!shown.length && <p className="py-6 text-center text-[16px] text-gray-400">{q.trim() || group ? "مفيش صنف كده" : "المخزن فاضي"}</p>}
    </section>
  );
}
