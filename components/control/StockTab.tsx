"use client";

// 📦 المخزن والإنتاج: الأرصدة الحية لكل مخزن + العمليات (الأدمن بس) + آخر الحركات. الأفران نفسها في صفحة الإنتاج
// Stock and production: the live balances per warehouse + the actions (the admin only) + the latest movements. The kilns
// stay on the production page
import { useMemo, useState } from "react";
import { withOldCasuarina } from "@/lib/casuarina";
import { usePolling } from "@/lib/usePolling";
import type { StockKind, StockMove, StockPayload, WarehouseKind } from "@/lib/stock-admin-types";
import RetailFill from "./RetailFill";
import { ChangeDialog, StockDialog } from "./StockDialogs";
import { btnPlain, btnRed, card, errorText, field, getJson, when } from "./ui";

export const qtyText = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 3 });
const KINDS: { id: WarehouseKind; title: string }[] = [
  { id: "finished", title: "منتج تام" },
  { id: "raw", title: "خامات / تعبئة" },
  { id: "van", title: "العربيات" },
  { id: "other", title: "مخازن تانية" },
];
const ACTIONS: { id: StockKind; icon: string; title: string }[] = [
  { id: "receipt", icon: "➕", title: "إضافة رصيد" },
  { id: "issue", icon: "➖", title: "صرف / شيل" },
  { id: "transfer", icon: "🔁", title: "تحويل بين مخازن" },
  { id: "pack", icon: "🏭", title: "تعبئة إنتاج" },
  { id: "reco", icon: "⚖️", title: "تظبيط الجرد" },
  { id: "item", icon: "🆕", title: "منتج جديد" },
];
const TYPE_AR: Record<string, string> = {
  "Material Receipt": "➕ إضافة", "Material Issue": "➖ صرف", "Material Transfer": "🔁 تحويل", Manufacture: "🏭 إنتاج / تعبئة", Repack: "🏭 إعادة تعبئة", "Material Transfer for Manufacture": "🔧 تجهيز خامات", "Stock Reconciliation": "⚖️ جرد",
};
const SOURCE_AR: Record<StockMove["source"], string> = { page: "من الصفحة دي", van: "طلبات التحميل", app: "من التطبيق", manual: "يدوي في ERPNext" };
const matches = (q: string, text: string) => q.trim().toLowerCase().split(/\s+/).filter(Boolean).every((w) => withOldCasuarina(text).toLowerCase().includes(w));

export default function StockTab({ admin, active }: { admin: boolean; active: boolean }) {
  const { data, error } = usePolling<StockPayload>("/api/control/stock", getJson, 60_000, active, { keepPreviousData: true });
  const [open, setOpen] = useState<StockKind | null>(null);
  if (!data) return <p className={`py-10 text-center text-[17px] ${error ? "text-statusRed" : "text-gray-400"}`}>{error ? errorText(error) : "جاري التحميل…"}</p>;
  const missing = [!data.can.reco && "تظبيط الجرد (دور Stock Manager)", !data.can.item && "منتج جديد (دور Item Manager)"].filter(Boolean);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 max-[1023px]:grid max-[1023px]:grid-cols-2">
        {admin && ACTIONS.map((a) => (
          <button key={a.id} type="button" onClick={() => setOpen(a.id)} className={`${btnPlain} min-h-[46px] !text-[16px]`}>
            <span className="text-[18px]">{a.icon}</span> {a.title}
          </button>
        ))}
        <a href="/?page=production" className={`${btnPlain} min-h-[46px] !border-brandOrange/50 !text-[16px] !text-brandOrange min-[1024px]:ms-auto max-[1023px]:col-span-2`}>🔥 الإنتاج والأفران ↗</a>
      </div>
      {admin && missing.length > 0 && (
        <p className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] text-statusAmber">
          🔑 مستني صلاحية في ERPNext ليوزر <bdi className="font-bold">{data.erpUser}</bdi>: {missing.join("، ")}. أول ما تتدّي الزرار بيشتغل لوحده.
        </p>
      )}
      <RetailFill active={active} />
      <Balances data={data} />
      <Moves data={data} admin={admin} active={active} />
      {open && <StockDialog kind={open} data={data} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Balances({ data }: { data: StockPayload }) {
  const [q, setQ] = useState("");
  const [wh, setWh] = useState("");
  const [group, setGroup] = useState("");
  const rows = useMemo(() => {
    const by = new Map<string, Map<string, number>>();
    for (const b of data.bins) (by.get(b.code) ?? by.set(b.code, new Map()).get(b.code)!).set(b.warehouse, b.qty);
    return data.items.map((i) => ({ item: i, at: by.get(i.code) ?? new Map<string, number>() }));
  }, [data]);
  // مخزن معين، أو نوع كامل ("kind:van") - one warehouse, or a whole kind
  const cols = data.warehouses.filter((w) => (!wh || wh === w.name || wh === `kind:${w.kind}`) && (wh === w.name || data.bins.some((b) => b.warehouse === w.name)));
  const order = KINDS.map((k) => k.id);
  cols.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const total = (at: Map<string, number>) => cols.reduce((t, c) => t + (at.get(c.name) ?? 0), 0);
  const shown = rows.filter((r) => (!group || r.item.group === group) && matches(q, `${r.item.name} ${r.item.code}`) && (q.trim() !== "" || cols.some((c) => r.at.get(c.name))));
  return (
    <section className={`${card} flex flex-col gap-3 p-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[18px] font-extrabold text-white">📦 الرصيد دلوقتي <span className="font-numbers text-[14px] font-normal text-gray-400">{shown.length}</span></h2>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔎 دوّر على صنف…" aria-label="بحث عن صنف" className={`${field} w-full sm:w-56 min-[1024px]:ms-auto`} />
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
          {data.groups.map((g) => <option key={g}>{g}</option>)}
        </select>
      </div>
      <div className="max-h-[calc(56*var(--vh,1vh))] overflow-auto rounded-xl border border-cardBorder max-[1023px]:hidden">
        <table className="w-full border-separate border-spacing-0 text-[15px]">
          <thead className="sticky top-0 z-[2] bg-card text-[13px] text-gray-300">
            <tr>
              <th className="sticky start-0 z-[3] border-b border-cardBorder bg-card px-3 py-2 text-start">الصنف</th>
              {cols.map((c) => <th key={c.name} className="border-b border-cardBorder px-2 py-2 text-center font-bold">{c.title.replace(/^مخزن /, "")}</th>)}
              <th className="border-b border-cardBorder px-3 py-2 text-center text-white">الإجمالي</th>
              <th className="border-b border-cardBorder px-2 py-2" aria-label="ERPNext" />
            </tr>
          </thead>
          <tbody>
            {shown.map(({ item, at }) => (
              <tr key={item.code} className="hover:bg-background/50">
                <th scope="row" className="sticky start-0 z-[1] border-b border-cardBorder/50 bg-card px-3 py-1.5 text-start font-bold text-white">{item.name} <span className="block text-[12px] font-normal text-gray-500">{item.uom}</span></th>
                {cols.map((c) => <td key={c.name} className={`border-b border-cardBorder/50 px-2 py-1.5 text-center font-numbers ${at.get(c.name) ? "text-gray-100" : "text-gray-600"}`}>{at.get(c.name) ? qtyText(at.get(c.name)!) : "—"}</td>)}
                <td className="border-b border-cardBorder/50 px-3 py-1.5 text-center font-numbers text-[17px] font-extrabold text-brandOrange">{qtyText(total(at))}</td>
                <td className="border-b border-cardBorder/50 px-2 py-1.5 text-center"><a href={item.url} target="_blank" rel="noreferrer" className="whitespace-nowrap text-[13px] text-sky-300 hover:underline">↗ ERPNext</a></td>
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
              <b className="font-numbers text-[20px] text-brandOrange">{qtyText(total(at))}</b>
              <span className="text-[12px] text-gray-400">{item.uom}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-gray-300">
              {cols.filter((c) => at.get(c.name)).map((c) => <span key={c.name}>{c.title.replace(/^مخزن /, "")}: <b className="font-numbers text-white">{qtyText(at.get(c.name)!)}</b></span>)}
              <a href={item.url} target="_blank" rel="noreferrer" className="ms-auto inline-flex min-h-[44px] items-center text-sky-300">↗ ERPNext</a>
            </div>
          </li>
        ))}
      </ul>
      {!shown.length && <p className="py-6 text-center text-gray-400">مفيش صنف كده</p>}
    </section>
  );
}

const PAGE = 40;
function Moves({ data, admin, active }: { data: StockPayload; admin: boolean; active: boolean }) {
  const { data: list, error } = usePolling<{ moves: StockMove[]; from: string }>("/api/control/stock?view=moves", getJson, 120_000, active, { keepPreviousData: true });
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [wh, setWh] = useState("");
  const [source, setSource] = useState("");
  const [count, setCount] = useState(PAGE);
  const [change, setChange] = useState<{ action: "edit" | "cancel"; move: StockMove } | null>(null);
  const moves = list?.moves ?? [];
  const shown = moves.filter((m) => (!type || m.type === type) && (!source || m.source === source) && (!wh || m.lines.some((l) => l.from === wh || l.to === wh)) && matches(q, `${m.name} ${m.owner} ${m.note} ${m.lines.map((l) => l.name).join(" ")}`));
  const title = (w: string | null) => (w ? data.warehouses.find((x) => x.name === w)?.title.replace(/^مخزن /, "") ?? w : "");
  return (
    <section className={`${card} flex flex-col gap-3 p-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[18px] font-extrabold text-white">🧾 آخر الحركات <span className="text-[14px] font-normal text-gray-400">30 يوم · <span className="font-numbers">{shown.length}</span></span></h2>
        <input value={q} onChange={(e) => (setQ(e.target.value), setCount(PAGE))} placeholder="🔎 صنف / رقم / اسم…" aria-label="بحث في الحركات" className={`${field} w-full sm:w-56 min-[1024px]:ms-auto`} />
        <select value={type} onChange={(e) => (setType(e.target.value), setCount(PAGE))} aria-label="النوع" className={`${field} max-sm:flex-1`}>
          <option value="">كل الأنواع</option>
          {Array.from(new Set(moves.map((m) => m.type))).map((t) => <option key={t} value={t}>{TYPE_AR[t] ?? t}</option>)}
        </select>
        <select value={wh} onChange={(e) => (setWh(e.target.value), setCount(PAGE))} aria-label="مخزن الحركة" className={`${field} max-sm:flex-1`}>
          <option value="">كل المخازن</option>
          {data.warehouses.map((w) => <option key={w.name} value={w.name}>{w.title}</option>)}
        </select>
        <select value={source} onChange={(e) => (setSource(e.target.value), setCount(PAGE))} aria-label="المصدر" className={`${field} max-sm:flex-1`}>
          <option value="">أي مصدر</option>
          {(Object.keys(SOURCE_AR) as StockMove["source"][]).map((k) => <option key={k} value={k}>{SOURCE_AR[k]}</option>)}
        </select>
      </div>
      {!list && <p className={`py-6 text-center ${error ? "text-statusRed" : "text-gray-400"}`}>{error ? errorText(error) : "جاري التحميل…"}</p>}
      <ul className="flex flex-col gap-2">
        {shown.slice(0, count).map((m) => {
          const dead = m.status === "cancelled";
          return (
            <li key={m.name} className={`rounded-xl border bg-background/40 p-3 ${dead ? "border-cardBorder/50 opacity-60" : "border-cardBorder"}`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <b className="text-[16px] text-white">{TYPE_AR[m.type] ?? m.type}</b>
                <a href={m.url} target="_blank" rel="noreferrer" className="font-numbers text-[13px] text-sky-300 hover:underline" dir="ltr">{m.name} ↗</a>
                <span className="font-numbers text-[13px] text-gray-400">{m.date.split("-").reverse().join("/")} {m.time}</span>
                <span className={`rounded-full border px-2 text-[12px] font-bold ${m.source === "manual" ? "border-statusRed/50 text-statusRed" : "border-cardBorder text-gray-300"}`}>{m.source === "manual" ? `يدوي: ${m.owner}` : SOURCE_AR[m.source]}</span>
                {dead && <span className="rounded-full bg-statusRed/15 px-2 text-[12px] font-bold text-statusRed">{m.replacedBy ? <>اتعدل ← <bdi>{m.replacedBy}</bdi></> : "ملغي"}</span>}
                {admin && !dead && (
                  <span className="ms-auto flex gap-2 max-[1023px]:ms-0 max-[1023px]:w-full">
                    <button type="button" disabled={!!m.noEdit} title={m.noEdit ?? undefined} onClick={() => setChange({ action: "edit", move: m })} className={`${btnPlain} max-[1023px]:flex-1`}>✏️ تعديل</button>
                    <button type="button" disabled={!!m.noCancel} title={m.noCancel ?? undefined} onClick={() => setChange({ action: "cancel", move: m })} className={`${btnRed} max-[1023px]:flex-1`}>🗑️ إلغاء</button>
                  </span>
                )}
              </div>
              <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[14px] text-gray-300">
                {m.lines.map((l, i) => (
                  <span key={i}>{l.name} <b className={`font-numbers ${l.from && !l.to ? "text-statusRed" : l.to && !l.from ? "text-statusGreen" : "text-white"}`}>{l.from && !l.to ? "−" : l.to && !l.from && m.type !== "Stock Reconciliation" ? "+" : ""}{qtyText(l.qty)}</b> <span className="text-[12px] text-gray-500">{l.from && l.to ? `${title(l.from)} ← ${title(l.to)}` : title(l.from ?? l.to)}</span></span>
                ))}
              </p>
              {m.note && <p className="mt-1 whitespace-pre-line break-words text-[13px] text-gray-400">{m.note}</p>}
              {admin && !dead && (m.noEdit || m.noCancel) && <p className="mt-1 text-[12px] text-gray-500">🔒 {m.noCancel ?? `التعديل: ${m.noEdit}`}</p>}
            </li>
          );
        })}
      </ul>
      {list && !shown.length && <p className="py-6 text-center text-gray-400">مفيش حركات بالفلتر ده</p>}
      {shown.length > count && <button type="button" onClick={() => setCount((c) => c + PAGE)} className={btnPlain}>كمان ({shown.length - count})</button>}
      {list && <p className="text-[12px] text-gray-500">من {when(`${list.from}T12:00:00Z`)} · الملغي والمتعدل بيبان باهت</p>}
      {change && <ChangeDialog action={change.action} move={change.move} data={data} onClose={() => setChange(null)} />}
    </section>
  );
}
