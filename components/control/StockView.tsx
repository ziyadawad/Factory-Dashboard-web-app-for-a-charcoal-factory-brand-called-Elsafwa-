"use client";

// 👁️ عرض المخازن (مشاهدة بس): كل مخزن وأصنافه كروت بصورها والكمية، ببحث وفلتر، والضغط على صنف = تفاصيله في كل المخازن. «📋 جدول» اختياري
// Viewing the warehouses (read only): each warehouse's items as picture cards with the quantity, a search and a filter; tapping an item shows it across
// all warehouses. The big table is optional
import { useMemo, useState } from "react";
import { RETAIL, retailItem } from "@/lib/retail";
import type { StockItem, StockPayload, StockWarehouse, WarehouseGroup, WarehouseKind } from "@/lib/stock-admin-types";
import ItemArt from "../ItemArt";
import { GROUPS, groupSummary, matches, moneyText, qtyIn, qtyText, shortTitle, warehousesIn } from "./stock-shared";
import { btnPlain, card, field, Modal } from "./ui";

const KINDS: { id: WarehouseKind; title: string }[] = [
  { id: "finished", title: "منتج تام" },
  { id: "raw", title: "خامات / تعبئة" },
  { id: "van", title: "العربيات" },
  { id: "other", title: "مخازن تانية" },
];

type Shown = { code: string; name: string; note: string | null; uom: string; item: StockItem | null; qty: number; value: number };
const chip = (on: boolean) => `min-h-[40px] rounded-xl border px-3 text-[14px] font-bold max-[1023px]:min-h-[44px] ${on ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-background/50 text-gray-300 hover:bg-cardBorder"}`;

export default function StockView({ data, onLog, onRetailLog }: { data: StockPayload; onLog: (warehouse: string) => void; onRetailLog: () => void }) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<WarehouseGroup | "" | "table">("");
  const [open, setOpen] = useState<{ item: StockItem; name: string } | null>(null);
  const items = useMemo(() => new Map(data.items.map((i) => [i.code, i])), [data]);
  const groups = GROUPS.filter((g) => warehousesIn(data, g.id).length > 0);
  // أصناف المخزن: اللي ليها رصيد. القطاعي: أصنافه كلها (الكونفج) حتى الخلصان - a warehouse's items: those in stock; retail: all its (config) items, sold out too
  const cardsOf = (w: StockWarehouse): Shown[] => {
    const bins = new Map(data.bins.filter((b) => b.warehouse === w.name).map((b) => [b.code, b]));
    const codes = w.name === RETAIL.warehouse ? RETAIL.items.map((i) => i.code) : Array.from(bins.keys());
    const list = codes.map((code): Shown => {
      const item = items.get(code) ?? null;
      const label = w.name === RETAIL.warehouse ? retailItem(code)?.label : undefined;
      return { code, name: label ?? item?.name ?? code, note: label && item && item.name !== label ? item.name : null, uom: item?.uom ?? "", item, qty: bins.get(code)?.qty ?? 0, value: bins.get(code)?.value ?? 0 };
    });
    return (w.name === RETAIL.warehouse ? list : list.sort((a, b) => a.name.localeCompare(b.name, "ar"))).filter((x) => matches(q, `${x.name} ${x.note ?? ""} ${x.code}`));
  };
  const sections = groups.filter((g) => !group || g.id === group).flatMap((g) => warehousesIn(data, g.id).map((w) => ({ g, w, cards: cardsOf(w) }))).filter((x) => x.cards.length > 0);
  return (
    <section data-stock-view={group || "all"} className="flex flex-col gap-4">
      <div className={`${card} flex flex-wrap items-center gap-2 p-3`}>
        {group !== "table" && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 دوّر على صنف…" aria-label="بحث عن صنف" className={`${field} w-full sm:w-64`} />}
        <div role="group" aria-label="المخازن" className="flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={group === ""} onClick={() => setGroup("")} className={chip(group === "")}>الكل</button>
          {groups.map((g) => <button key={g.id} type="button" data-group={g.id} aria-pressed={group === g.id} onClick={() => setGroup(g.id)} className={chip(group === g.id)}>{g.icon} {g.title}</button>)}
          <button type="button" data-group="table" aria-pressed={group === "table"} onClick={() => setGroup("table")} className={chip(group === "table")}>📋 جدول كل المخازن</button>
        </div>
      </div>
      {group === "table" ? <StockTable data={data} onLog={onLog} /> : (
        <>
          {sections.map(({ g, w, cards }) => (
            <article key={w.name} data-warehouse={w.name} className={`${card} flex flex-col gap-3 p-3`}>
              <header className="flex flex-wrap items-center gap-2">
                <h2 className="min-w-0 text-[19px] font-extrabold text-white"><span aria-hidden>{g.icon}</span> {w.title} <span className="text-[14px] font-normal text-gray-400"><span className="font-numbers">{cards.length}</span> صنف · بالتكلفة <b className="font-numbers text-statusGreen">{moneyText(groupSummary(data, [w]).value)}</b></span></h2>
                <span className="ms-auto flex flex-wrap gap-2 max-[639px]:w-full max-[639px]:[&>*]:flex-1">
                  {g.id === "retail" && <button type="button" onClick={onRetailLog} className={btnPlain}>🧾 السجل بالرصيد</button>}
                  <button type="button" onClick={() => onLog(w.name)} className={btnPlain}>🧾 الحركات</button>
                  <a href={w.url} target="_blank" rel="noreferrer" className={`${btnPlain} !text-sky-300`}>↗ ERPNext</a>
                </span>
              </header>
              <div data-m-cols className="grid grid-cols-[repeat(auto-fill,_minmax(158px,1fr))] gap-3">
                {cards.map((x) => (
                  <button key={x.code} type="button" data-stock-card={x.code} disabled={!x.item} onClick={() => x.item && setOpen({ item: x.item, name: x.name })} className={`flex min-w-0 flex-col items-center gap-1 rounded-2xl border border-cardBorder bg-background/50 p-3 text-center transition-colors enabled:hover:border-brandOrange/60 ${x.qty === 0 ? "opacity-60" : ""}`}>
                    <span className="block h-[104px] w-[104px] shrink-0 max-[639px]:h-[92px] max-[639px]:w-[92px]"><ItemArt code={x.code} name={x.item?.name && !retailItem(x.code) ? x.item.name : x.name} /></span>
                    <span className="break-words text-[16px] font-extrabold leading-tight text-white">{x.name}</span>
                    {x.note && <span className="break-words text-[12px] leading-tight text-gray-400">{x.note}</span>}
                    {!x.item ? (
                      <span className="mt-auto text-[13px] font-bold text-statusAmber">لسه متعملش في ERPNext</span>
                    ) : x.qty === 0 ? (
                      <span className="mt-auto rounded-full bg-statusRed px-3 text-[14px] font-extrabold leading-[1.8] text-white">خلصان</span>
                    ) : (
                      <span className="mt-auto leading-tight"><b className={`font-numbers text-[24px] font-black ${x.qty < 0 ? "text-statusRed" : "text-brandOrange"}`}>{qtyIn(x.qty, x.code, w)}</b><span className="block text-[12px] text-gray-400">{x.uom}</span></span>
                    )}
                  </button>
                ))}
              </div>
            </article>
          ))}
          {!sections.length && <p className={`${card} py-8 text-center text-[16px] text-gray-400`}>{q.trim() ? "مفيش صنف كده" : "المخزن فاضي"}</p>}
        </>
      )}
      {open && <ItemDetails data={data} item={open.item} name={open.name} onClose={() => setOpen(null)} />}
    </section>
  );
}

// تفاصيل صنف: رصيده وقيمته في كل مخزن - an item's details: its stock and value in every warehouse
function ItemDetails({ data, item, name, onClose }: { data: StockPayload; item: StockItem; name: string; onClose: () => void }) {
  const rows = data.warehouses.flatMap((w) => data.bins.filter((b) => b.code === item.code && b.warehouse === w.name).map((b) => ({ w, b }))).sort((a, b) => b.b.qty - a.b.qty);
  return (
    <Modal title={name} onClose={onClose}>
      <div data-item-details className="flex flex-col gap-3">
        <div className="flex items-center gap-4">
          <span className="block h-[130px] w-[130px] shrink-0"><ItemArt code={item.code} name={retailItem(item.code) ? name : item.name} /></span>
          <div className="min-w-0 text-[15px] text-gray-300">
            {item.name !== name && <p className="font-bold text-white">{item.name}</p>}
            <p>الكود: <bdi>{item.code}</bdi></p>
            <p>المجموعة: {item.group}</p>
            <p>الوحدة: {item.uom}</p>
            <p>الإجمالي: <b className="font-numbers text-[20px] text-brandOrange">{qtyText(rows.reduce((t, r) => t + r.b.qty, 0))}</b> · القيمة <b className="font-numbers text-white">{moneyText(rows.reduce((t, r) => t + r.b.value, 0))}</b></p>
          </div>
        </div>
        {rows.length ? rows.map(({ w, b }) => (
          <p key={w.name} className="flex flex-wrap items-baseline justify-between gap-x-3 rounded-xl border border-cardBorder bg-background/50 px-3 py-2 text-[15px] text-gray-200">
            <span className="min-w-0 break-words">{w.title}</span>
            <span><b className={`font-numbers text-[19px] ${b.qty < 0 ? "text-statusRed" : "text-white"}`}>{qtyIn(b.qty, item.code, w)}</b> <span className="text-[13px] text-gray-400">· {moneyText(b.value)}</span></span>
          </p>
        )) : <p className="text-center text-[15px] text-gray-400">مفيش رصيد في أي مخزن</p>}
        <a href={item.url} target="_blank" rel="noreferrer" className={`${btnPlain} self-start !text-sky-300`}>↗ الصنف في ERPNext</a>
      </div>
    </Modal>
  );
}

// 📋 الجدول الكبير: كل صنف في كل مخزن - the big table: every item in every warehouse
function StockTable({ data, onLog }: { data: StockPayload; onLog: (warehouse: string) => void }) {
  const [q, setQ] = useState("");
  const [wh, setWh] = useState("");
  const [group, setGroup] = useState("");
  const rows = useMemo(() => {
    const by = new Map<string, Map<string, { qty: number; value: number }>>();
    for (const b of data.bins) (by.get(b.code) ?? by.set(b.code, new Map()).get(b.code)!).set(b.warehouse, b);
    return data.items.map((i) => ({ item: i, at: by.get(i.code) ?? new Map<string, { qty: number; value: number }>() }));
  }, [data]);
  // مخزن معين، أو نوع كامل ("kind:van")، والفاضي مش بياخد عمود - one warehouse, or a whole kind; empty ones take no column
  const cols = data.warehouses.filter((w) => (!wh || wh === w.name || wh === `kind:${w.kind}`) && (wh === w.name || data.bins.some((b) => b.warehouse === w.name)));
  const order = KINDS.map((k) => k.id);
  cols.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const total = (at: Map<string, { qty: number }>) => cols.reduce((t, c) => t + (at.get(c.name)?.qty ?? 0), 0);
  const value = (at: Map<string, { value: number }>) => cols.reduce((t, c) => t + (at.get(c.name)?.value ?? 0), 0);
  const shown = rows.filter((r) => (!group || r.item.group === group) && matches(q, `${r.item.name} ${r.item.code}`) && (q.trim() !== "" || cols.some((c) => r.at.get(c.name)?.qty)));
  const one = cols.length === 1 ? cols[0] : null;
  const cell = (n: number | undefined, code: string, c: (typeof cols)[number]) => (n ? qtyIn(n, code, c) : "—");
  const all = (at: Map<string, { qty: number }>, code: string) => (one ? qtyIn(total(at), code, one) : qtyText(total(at)));
  return (
    <div className={`${card} flex flex-col gap-3 p-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[19px] font-extrabold text-white">📋 {one ? one.title : "كل المخازن"} <span className="text-[14px] font-normal text-gray-400"><span className="font-numbers">{shown.length}</span> صنف · القيمة بالتكلفة <b className="font-numbers text-[16px] text-statusGreen">{moneyText(groupSummary(data, cols).value)}</b></span></h2>
        <button type="button" onClick={() => onLog(one ? one.name : "")} className={`${btnPlain} ms-auto`}>🧾 الحركات</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 دوّر على صنف…" aria-label="بحث عن صنف" className={`${field} w-full sm:w-64`} />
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
    </div>
  );
}
