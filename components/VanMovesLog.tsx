"use client";

// 🧾 سجل حركة العربية (الداشبورد + تبويب "🚚 تحميل" في تطبيق المناديب): كل حركة على مخزن العربية من ERPNext، الأحدث الأول،
// والرصيد بعد كل واحدة. قراية بس. اللي اتعمل من الداشبورد بيترسم بكارت الطلب بتاعه (renderLoad)
// The van's movement history (dashboard + the rep app's load tab): every ERPNext movement of the van warehouse, newest
// first, with the balance after each. Read-only. Dashboard loads are drawn with their own request card (renderLoad)
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { bagsPer, stockText } from "@/lib/retail";
import { toEnglishDigits } from "@/lib/format";
import { usePolling } from "@/lib/usePolling";
import type { VanLoad, VanLoadItem, VanNow } from "@/lib/van-loads";
import type { VanMove, VanMoves, VanMoveSource, VanMoveType } from "@/lib/van-moves";

const n0 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 3 });
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const span = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
const dayText = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("ar-EG-u-nu-latn", { timeZone: "UTC", day: "numeric", month: "short" });
const hour = (at: string) => new Date(`${at.replace(" ", "T")}Z`).toLocaleTimeString("ar-EG-u-nu-latn", { timeZone: "UTC", hour: "numeric", minute: "2-digit" });
// وقت الطلب بتوقيت القاهرة بنفس شكل الحركات (للترتيب) - a request's Cairo time in the movements' format (for sorting)
const cairo = (iso: string) => new Date(iso).toLocaleString("sv-SE", { timeZone: "Africa/Cairo" });
const MAX = 92;
const STEP = 14;

const TYPE: Record<VanMoveType, { label: string; cls: string }> = {
  load: { label: "🚚 تحميل", cls: "text-brandOrange border-brandOrange/60 bg-brandOrange/10" },
  unload: { label: "↩️ تفريغ", cls: "text-sky-300 border-sky-400/60 bg-sky-400/10" },
  sale: { label: "🧾 مبيعات", cls: "text-statusGreen border-statusGreen/60 bg-statusGreen/10" },
  return: { label: "🔄 مرتجع", cls: "text-statusAmber border-statusAmber/60 bg-statusAmber/10" },
  count: { label: "📋 جرد", cls: "text-violet-300 border-violet-400/60 bg-violet-400/10" },
  adjust: { label: "⚖️ تظبيط", cls: "text-violet-300 border-violet-400/60 bg-violet-400/10" },
};
// 🏪 نفس السجل على مخزن القطاعي: كلام تاني، والكسور بالأكياس - the same history on the retail warehouse: other words, and fractions in bags
const Retail = createContext(false);
const RETAIL_LABEL: Partial<Record<VanMoveType, string>> = { load: "🔁 تعبئة", unload: "↩️ خرج لمخزن" };
const shownQty = (n: number, code: string, retail: boolean) => (retail && bagsPer(code) && !Number.isInteger(n) ? stockText(Math.abs(n), bagsPer(code)) : n0(Math.abs(n)));
const sourceText = (s: VanMoveSource, retail = false) => (s.kind === "dashboard" ? "من لوحة المتابعة" : s.kind === "rep" ? (retail ? "أبلكيشن المصنع" : "أبلكيشن المناديب") : `ERPNext يدوي${s.by ? ` · ${s.by}` : ""}`);

function Items({ items, names, total, signed }: { items: VanLoadItem[]; names: Record<string, string>; total: number; signed: boolean }) {
  const retail = useContext(Retail);
  const q = (n: number, code = "") => (signed ? `${n > 0 ? "+" : "−"}${shownQty(n, code, retail)}` : shownQty(n, code, retail));
  if (!items.length) return <p className="text-[15px] text-gray-400">من غير فرق في الرصيد</p>;
  return (
    <p className="text-[15px] text-gray-200 leading-relaxed">
      {items.map((i, k) => (
        <span key={i.code}>
          {k > 0 && <span className="text-gray-600"> · </span>}
          {toEnglishDigits(names[i.code] ?? i.code)} <b dir={retail ? undefined : "ltr"} className="font-numbers text-white">{q(i.qty, i.code)}</b>
        </span>
      ))}
      {/* 🏪 باكت وأكياس مع بعض: مجموعهم كسر ملوش معنى - packets and bags together: their fractional sum means nothing */}
      {(!retail || Number.isInteger(total)) && (
        <>
          <span className="text-gray-500"> — الإجمالي </span>
          <b dir="ltr" className="font-numbers text-brandOrange">{total === 0 ? 0 : q(total)}</b>
        </>
      )}
    </p>
  );
}

function Balance({ m, names }: { m: VanMove; names: Record<string, string> }) {
  const retail = useContext(Retail);
  if (!m.balance) return null;
  const total = Math.round(m.balance.reduce((t, i) => t + i.qty, 0) * 1000) / 1000;
  return (
    <p data-balance={total} className="rounded-lg bg-white/[0.04] px-2.5 py-1 text-[13px] leading-relaxed text-gray-400">
      {`رصيد ${retail ? "المخزن" : "العربية"} ${m.invoices ? "بعد آخر فاتورة" : "بعدها"}`}: {(!retail || Number.isInteger(total)) && <b className="font-numbers text-[15px] text-gray-100">{n0(total)}</b>}
      {m.balance.length > 0 && (
        <span>
          {" "}
          ({m.balance.map((i, k) => (
            <span key={i.code}>
              {k > 0 && " · "}
              {toEnglishDigits(names[i.code] ?? i.code)} <b className="font-numbers text-gray-200">{shownQty(i.qty, i.code, retail)}</b>
            </span>
          ))})
        </span>
      )}
    </p>
  );
}

const Sources = ({ m }: { m: VanMove }) => {
  const retail = useContext(Retail);
  return (
  <>
    {m.sources.map((s) => (
      <span key={sourceText(s)} className="rounded-full border border-cardBorder bg-white/5 px-2.5 text-[13px] leading-[1.8] text-gray-300">
        {sourceText(s, retail)}
        {m.invoices && m.sources.length > 1 && <b className="font-numbers"> ({s.n})</b>}
      </span>
    ))}
  </>
  );
};
const DocNo = ({ m, links }: { m: VanMove; links: boolean }) => (
  <>
    {m.docs.map((d) =>
      links && d.url ? (
        <a key={d.no} href={d.url} target="_blank" rel="noopener noreferrer" className="text-[14px] font-bold text-sky-300 hover:underline">
          <bdi className="font-numbers">{d.no}</bdi> ↗ ERPNext
        </a>
      ) : (
        <bdi key={d.no} className="font-numbers text-[13px] text-gray-400">
          {d.no}
        </bdi>
      )
    )}
  </>
);

function MoveCard({ m, names, links, action }: { m: VanMove; names: Record<string, string>; links: boolean; action?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const retail = useContext(Retail);
  const t = TYPE[m.type];
  const day = m.at.slice(0, 10);
  const when = m.since && m.since !== m.at ? `${dayText(day)} · من ${hour(m.since)} لـ ${hour(m.at)}` : `${dayText(day)} · ${hour(m.at)}`;
  return (
    <li data-move={m.type} data-cancelled={m.cancelled || undefined} className={`rounded-xl border border-cardBorder bg-background/50 p-3 flex flex-col gap-1.5 ${m.cancelled ? "opacity-50 grayscale" : ""}`}>
      <div className="flex flex-wrap items-center gap-2 text-[14px]">
        <span className={`rounded-full border px-2.5 font-bold leading-[1.8] ${t.cls}`}>{(retail && RETAIL_LABEL[m.type]) || t.label}</span>
        {m.cancelled && <span className="rounded-full border border-cardBorder bg-white/10 px-2.5 font-bold leading-[1.8] text-gray-300">ملغي</span>}
        {m.invoices && <b className="text-white">{m.invoices.length === 1 ? "فاتورة واحدة" : m.invoices.length === 2 ? "فاتورتين" : `${m.invoices.length} ${m.invoices.length <= 10 ? "فواتير" : "فاتورة"}`}</b>}
        <span className="text-gray-400">{when}</span>
        <Sources m={m} />
        <DocNo m={m} links={links} />
      </div>
      <div className={m.cancelled ? "line-through" : ""}>
        <Items items={m.items} names={names} total={m.total} signed={m.type === "count" || m.type === "adjust"} />
      </div>
      <p className="text-[13px] text-gray-500">
        {m.type === "count" ? toEnglishDigits(m.to ?? "") : `${toEnglishDigits(m.from ?? "خارج المخازن")} ← ${toEnglishDigits(m.to ?? (m.invoices ? "العملاء" : "خارج المخازن"))}`}
      </p>
      <Balance m={m} names={names} />
      {action}
      {m.invoices && (
        <>
          <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="min-h-[40px] self-start rounded-lg border border-cardBorder px-3 text-[14px] font-bold text-gray-200 hover:bg-white/5">
            {open ? "▲ اقفل الفواتير" : "▼ الفواتير"}
          </button>
          {open && (
            <ul className="flex flex-col gap-2 border-s-2 border-cardBorder ps-3">
              {m.invoices.map((i) => (
                <li key={i.key} data-invoice className="flex flex-col gap-1 border-b border-white/5 pb-2 last:border-0">
                  <div className="flex flex-wrap items-center gap-2 text-[14px]">
                    <b className="text-white">{toEnglishDigits(i.customer ?? "")}</b>
                    <span className="text-gray-400">{hour(i.at)}</span>
                    <Sources m={i} />
                    <DocNo m={i} links={links} />
                  </div>
                  <Items items={i.items} names={names} total={i.total} signed={false} />
                  <Balance m={i} names={names} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </li>
  );
}

const newer = (a: VanNow, b: VanNow) => a.at > b.at;
const sameLoad = (a: VanNow, b: VanNow) => a.total === b.total && a.items.length === b.items.length && a.items.every((i) => b.items.some((x) => x.code === i.code && x.qty === i.qty));
// الصندوق فوق بياخد أحدث قراية من الاتنين - the box on top takes the newer of the two reads
export const latestNow = <T extends VanNow | null | undefined>(a: T, b: VanNow | null): T | VanNow => (a && b ? (newer(b, a) ? b : a) : b ?? a);

export default function VanMovesLog({ base, fetcher, now, onNow, renderLoad, renderAction, fallback, links = true, retail = false }: {
  retail?: boolean; // 🏪 مخزن القطاعي - the retail warehouse
  base: string; // الـ API من غير الفترة - the API without the range
  fetcher: (url: string) => Promise<VanMoves>;
  now?: VanNow | null; // قراية الصندوق اللي فوق - the box's own read
  onNow: (v: VanNow) => void;
  renderLoad?: (l: VanLoad, extra: React.ReactNode) => React.ReactNode;
  renderAction?: (m: VanMove, reload: () => void) => React.ReactNode; // 📅 زرار على كارت التحميل (الأدمن) - a button on a load's card (admins)
  fallback?: React.ReactNode; // لو ERPNext مش بيرد - when ERPNext doesn't answer
  links?: boolean;
}) {
  const [range, setRange] = useState<{ from: string; to: string } | null>(null); // null = آخر 14 يوم - the last 14 days
  const [showCancelled, setShowCancelled] = useState(false);
  const url = `${base}${range ? `&from=${range.from}&to=${range.to}` : ""}`;
  const log = usePolling<VanMoves>(url, fetcher, 60_000, true, { keepPreviousData: true });
  const { data, mutate } = log;

  const onNowRef = useRef(onNow);
  onNowRef.current = onNow;
  useEffect(() => {
    if (data) onNowRef.current(data.vanNow);
  }, [data]);
  // الرصيد فوق اتغير بعد آخر قراية للسجل: السجل يتحدث على طول - the box moved on since the log's last read: refresh the log at once
  const stale = !!now && !!data && newer(now, data.vanNow) && !sameLoad(now, data.vanNow);
  const nowAt = now?.at;
  useEffect(() => {
    if (stale) mutate();
  }, [stale, nowAt, mutate]);

  const today = data?.today ?? "";
  const from = range?.from ?? data?.from ?? "";
  const to = range?.to ?? data?.to ?? "";
  const pick = (f: string, t: string) => {
    if (!f || !t) return;
    const end = t > today ? today : t;
    const start = f > end ? end : f;
    setRange({ from: span(start, end) > MAX ? addDays(end, 1 - MAX) : start, to: end });
  };
  const canOlder = !!from && !!to && span(from, to) < MAX;

  // الحركات + كروت الداشبورد اللي ملهاش حركة (مرفوض مثلا) في مكانها بالوقت - movements + dashboard cards with no movement, placed by time
  const cards = new Map((data?.loads ?? []).map((l) => [l.id, l]));
  const linked = new Set((data?.moves ?? []).flatMap((m) => (m.loadId ? [m.loadId] : [])));
  const rows: { at: string; key: string; cancelled: boolean; node: React.ReactNode }[] = [];
  for (const m of data?.moves ?? []) {
    const l = m.loadId ? cards.get(m.loadId) : undefined;
    const action = !m.cancelled && m.type === "load" && m.docs[0] && !/ /.test(m.docs[0].no) ? renderAction?.(m, () => void mutate()) : null;
    const extra = (
      <>
        <div className="flex flex-wrap gap-2">
          {m.cancelled && <span className="rounded-full border border-cardBorder bg-white/10 px-2.5 text-[13px] font-bold leading-[1.8] text-gray-300">ملغي</span>}
          <Sources m={m} />
          <DocNo m={{ ...m, docs: m.docs.map((d) => ({ ...d, no: "" })) }} links={links} />
        </div>
        {data && <Balance m={m} names={data.names} />}
        {action}
      </>
    );
    rows.push({
      at: m.at,
      key: m.key,
      cancelled: m.cancelled,
      node: l && renderLoad && data ? (m.cancelled ? <div className="opacity-50 grayscale">{renderLoad(l, extra)}</div> : renderLoad(l, extra)) : <MoveCard m={m} names={data!.names} links={links} action={action} />,
    });
  }
  if (renderLoad)
    for (const l of (data?.loads ?? []).filter((x) => !linked.has(x.id)).reverse()) {
      const at = cairo(l.decidedAt ?? l.createdAt);
      const i = rows.findIndex((r) => r.at < at);
      rows.splice(i < 0 ? rows.length : i, 0, { at, key: `load|${l.id}`, cancelled: false, node: renderLoad(l, null) });
    }
  const cancelled = rows.filter((r) => r.cancelled).length;
  const visible = rows.filter((r) => showCancelled || !r.cancelled);
  const input = "min-h-[40px] rounded-lg border border-cardBorder bg-background px-2 text-[14px] font-numbers text-white outline-none focus:border-brandOrange [color-scheme:dark]";
  const chip = "min-h-[40px] rounded-lg border border-cardBorder px-3 text-[14px] font-bold text-gray-300 hover:bg-white/5";

  return (
    <Retail.Provider value={retail}>
    <section data-van-log className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[16px] font-bold text-gray-400">{range ? `السجل (${dayText(from)} — ${dayText(to)})` : "السجل (آخر 14 يوم)"}</h3>
        <span className="flex-1" />
        {data && (
          <>
            <label className="flex items-center gap-1.5 text-[14px] text-gray-400">
              من <input type="date" aria-label="من يوم" value={from} max={to || today} onChange={(e) => pick(e.target.value, to)} className={input} />
            </label>
            <label className="flex items-center gap-1.5 text-[14px] text-gray-400">
              لـ <input type="date" aria-label="لحد يوم" value={to} max={today} onChange={(e) => pick(e.target.value < from ? addDays(e.target.value, 1 - STEP) : from, e.target.value)} className={input} />
            </label>
            {range && (
              <button type="button" onClick={() => setRange(null)} className={chip}>
                آخر 14 يوم
              </button>
            )}
            {cancelled > 0 && (
              <button type="button" aria-pressed={showCancelled} onClick={() => setShowCancelled((v) => !v)} className={`${chip} ${showCancelled ? "bg-white/10 text-white" : ""}`}>
                {showCancelled ? "إخفاء الملغي" : "إظهار الملغي"} ({cancelled})
              </button>
            )}
          </>
        )}
      </div>
      {!data && !log.error && <p className="py-4 text-center text-gray-400">جاري تحميل السجل…</p>}
      {log.error && !data && (
        <>
          <p className="text-[14px] text-gray-400">
            السجل الكامل مش متاح دلوقتي{" "}
            <button type="button" onClick={() => mutate()} className="font-bold text-sky-300 underline">
              جرب تاني
            </button>
          </p>
          {fallback}
        </>
      )}
      {data && visible.length === 0 && <p className="py-4 text-center text-gray-400">مفيش حركات في الفترة دي</p>}
      {data && (
        <ul className="flex flex-col gap-2">
          {visible.map((r) => (
            <Row key={r.key}>{r.node}</Row>
          ))}
        </ul>
      )}
      {data &&
        (canOlder ? (
          <button type="button" disabled={log.isValidating && data.from !== from} onClick={() => pick(addDays(from, -STEP), to)} className={`${chip} min-h-[44px] self-center px-6 disabled:opacity-50`}>
            {log.isValidating && data.from !== from ? "جاري التحميل…" : "عرض أقدم"}
          </button>
        ) : (
          <p className="text-center text-[13px] text-gray-500">لأقدم من كده اختار التاريخ من فوق (3 شهور في المرة)</p>
        ))}
    </section>
    </Retail.Provider>
  );
}
const Row = ({ children }: { children: React.ReactNode }) => <>{children}</>;
