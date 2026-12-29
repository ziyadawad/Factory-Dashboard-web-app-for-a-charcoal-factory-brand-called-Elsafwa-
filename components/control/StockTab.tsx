"use client";

// 📦 المخزن والإنتاج: قايمة خطوة بخطوة — 📥 تعبئة المخازن (الأدمن بس) · 👁️ عرض المخازن · 🧾 سجل العمليات. كل خطوة جديدة بتتسجل في الـ history،
// فزرار الرجوع بتاع الموبايل / المتصفح بيرجّع خطوة. الأفران نفسها في صفحة الإنتاج
// Stock and production: a step-by-step menu — fill the warehouses (admins only), view them, the operations log. Every step is a history entry, so
// the phone's / browser's Back goes one step up. The kilns stay on the production page
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { usePolling } from "@/lib/usePolling";
import type { StockKind, StockMoves, StockPayload, WarehouseGroup } from "@/lib/stock-admin-types";
import { FACTORY_SPLIT, RETAIL } from "@/lib/retail";
import { PressCard } from "../home/LauncherPage";
import { RetailDialog, RetailLog, type RetailAction } from "./RetailFill";
import { StockDialog, type FixedStock } from "./StockDialogs";
import StockLog, { KIND_TEXT, movesUrl } from "./StockLog";
import StockView from "./StockView";
import { GROUPS, groupSummary, moneyText, qtyText, summaryText, warehousesIn } from "./stock-shared";
import { btnPlain, errorText, getJson } from "./ui";

type Box = { key: string; icon: string; title: string; line?: string; color: string; onOpen: () => void };
function Boxes({ size, cols, mcols, boxes }: { size: "big" | "op" | "small"; cols: number; mcols: number; boxes: Box[] }) {
  return (
    <div className={`sx-boxes sx-${size}`} style={{ "--cols": cols, "--mcols": mcols } as CSSProperties}>
      {boxes.map((b, i) => (
        <PressCard key={b.key} color={b.color} index={i} href="/?page=audit" onActivate={b.onOpen}>
          <span className="lt-art" aria-hidden>{b.icon}</span>
          <span className="lt-title" data-box={b.key}>{b.title}</span>
          {b.line && <span className="lt-sub">{b.line}</span>}
        </PressCard>
      ))}
    </div>
  );
}

// ===== المستويات - the levels =====
const NAMES: Record<string, string> = {
  fill: "📥 تعبئة المخازن", view: "👁️ عرض المخازن", log: "🧾 سجل العمليات", any: "⚙️ أي مخزن تاني", all: "📋 كل المخازن",
  ...Object.fromEntries(GROUPS.map((g) => [g.id, `${g.icon} ${g.title}`])),
};
const stepsOf = (state: unknown): string[] => {
  const p = (state as { stk?: unknown } | null)?.stk;
  return Array.isArray(p) && p.every((x) => typeof x === "string" && x.replace(/^log:.*/, "log") in NAMES) ? (p as string[]) : [];
};
function useSteps(active: boolean) {
  const [path, setPath] = useState<string[]>([]);
  useEffect(() => {
    if (!active) return;
    const onPop = (e: PopStateEvent) => setPath(stepsOf(e.state));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [active]);
  const go = useCallback((next: string[]) => {
    // نفس الـ state بتاع Next عشان الراوتر ميعملش reload (ولو مش موجود: من غير خانة) - Next's own state is kept so its router doesn't reload (none: no entry)
    if (window.history.state?.__NA) window.history.pushState({ ...(window.history.state ?? {}), stk: next }, "");
    setPath(next);
  }, []);
  const up = (depth: number) => {
    const back = path.length - depth;
    if (back <= 0) return;
    // كل خطوة = خانة واحدة، فالرجوع بيمسحهم بدل ما يزودهم - one step = one entry, so going up drops them instead of adding more
    if (stepsOf(window.history.state).length === path.length) window.history.go(-back);
    setPath(path.slice(0, depth));
  };
  return { path, go, up };
}

type Dialog = { kind: StockKind; fixed?: FixedStock } | { retail: RetailAction | "log" };
export default function StockTab({ admin, active }: { admin: boolean; active: boolean }) {
  const { data, error } = usePolling<StockPayload>("/api/control/stock", getJson, 60_000, active, { keepPreviousData: true });
  const { path, go, up } = useSteps(active);
  const { data: log } = usePolling<StockMoves>(movesUrl(), getJson, 120_000, active && path.length < 2, { keepPreviousData: true });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  if (!data) return <p className={`py-10 text-center text-[17px] ${error ? "text-statusRed" : "text-gray-400"}`}>{error ? errorText(error) : "جاري التحميل…"}</p>;

  const steps = path[0] === "fill" && !admin ? [] : path; // 🔒 التعبئة للأدمن بس (والسيرفر بيرفض غيره) - filling is for admins only (the server refuses the rest)
  const [one, two] = steps;
  const last = steps[steps.length - 1] ?? "";
  const summary = (g: WarehouseGroup) => summaryText(groupSummary(data, warehousesIn(data, g)));
  const all = groupSummary(data, data.warehouses);
  const todays = log?.moves.filter((m) => m.date === log.today && m.status === "ok") ?? [];
  const lastFill = log?.moves.find((m) => m.status === "ok" && ["fill", "receipt"].includes(m.kind));

  // شباك العملية على مخازن المجموعة بس - an operation's dialog, limited to the group's own warehouses
  const op = (key: string, icon: string, title: string, line: string, color: string, d: Dialog): Box => ({ key, icon, title, line, color, onOpen: () => setDialog(d) });
  const fixedOf = (g: "main" | "retail" | "raw", title: string, note?: string): FixedStock => {
    const whs = warehousesIn(data, g).map((w) => w.name);
    const from = g === "retail" ? [RETAIL.warehouse] : whs;
    const kinds = from.length === 2 ? (g === "main" ? ["📦 التعبئة (باكتات)", "🛍️ الإنتاج (شكاير)"] : ["📦 خامات التعبئة (أكياس وكراتين)", "🪵 خامات الإنتاج (خشب)"]) : undefined;
    return { title, from, note, ...(kinds ? { kinds } : {}), groups: (x) => (g === "raw" ? /^خامات/.test(x) : x === "منتج تام") };
  };
  const issue = (g: "main" | "retail" | "raw", name: string) => op("issue", "➖", "صرف / شيل", "تالف، عينات، هدايا، استخدام داخلي", "#EF4444", { kind: "issue", fixed: fixedOf(g, `➖ صرف / شيل من ${name}`) });
  const reco = (g: "main" | "retail" | "raw", name: string) => op("reco", "⚖️", "تظبيط الجرد", "اكتب العدد الفعلي والفرق بيتظبط", "#FACC15", { kind: "reco", fixed: fixedOf(g, `⚖️ تظبيط جرد ${name}`) });
  const oldTeeth = data.bins.find((b) => b.code === FACTORY_SPLIT.from && b.warehouse === FACTORY_SPLIT.warehouse)?.qty ?? 0;
  const OPS: Record<string, () => Box[]> = {
    main: () => [
      op("receipt", "➕", "إضافة رصيد", "باكتات أو شكاير دخلت المخزن", "#22C55E", { kind: "receipt", fixed: fixedOf("main", "➕ إضافة رصيد للمخزن الرئيسي") }),
      op("pack", "🏭", "تعبئة إنتاج", "المنتج يطلع والخامات تتصرف لوحدها", "#FF7A00", { kind: "pack" }),
      reco("main", "المخزن الرئيسي"), issue("main", "المخزن الرئيسي"),
      // 🦷 طول ما القديم ليه رصيد - while the old item has stock
      ...(oldTeeth > 0 ? [op("split", "✂️", "تقسيم الضرس", `القديم ${qtyText(oldTeeth)} شيكارة ← ناعم / خشن`, "#94A3B8", { kind: "split", fixed: { title: "✂️ تقسيم الضرس: ناعم / خشن", from: [FACTORY_SPLIT.warehouse], lines: FACTORY_SPLIT.into, reasons: ["تقسيم الضرس ناعم وخشن"], note: `اكتب كام شيكارة ناعم وكام خشن، ومجموعهم بيتخصم من «${FACTORY_SPLIT.from}» (الموجود ${qtyText(oldTeeth)})` } })] : []),
    ],
    retail: () => [
      op("fill", "🔁", "تعبئة القطاعي", "باكتات وشكاير من الرئيسي، وخشب من الخامات", "#22C55E", { retail: "fill" }),
      op("opening", "📋", "رصيد افتتاحي", "لأول مرة بس لكل صنف", "#38BDF8", { retail: "opening" }),
      issue("retail", "القطاعي"), reco("retail", "القطاعي"),
    ],
    raw: () => [
      op("receipt", "📥", "استلام خامات", "خشب، شكاير فاضية، أكياس، كراتين…", "#22C55E", { kind: "receipt", fixed: fixedOf("raw", "📥 استلام خامات") }),
      issue("raw", "الخامات"), reco("raw", "الخامات"),
    ],
    any: () => [
      op("receipt", "➕", "إضافة رصيد", "لأي مخزن", "#22C55E", { kind: "receipt" }),
      op("issue", "➖", "صرف / شيل", "من أي مخزن", "#EF4444", { kind: "issue" }),
      op("reco", "⚖️", "تظبيط الجرد", "في أي مخزن", "#FACC15", { kind: "reco" }),
    ],
  };
  const missing = [!data.can.reco && "تظبيط الجرد (دور Stock Manager)", !data.can.item && "منتج جديد (دور Item Manager)"].filter(Boolean);
  const viewGroups = GROUPS.filter((g) => warehousesIn(data, g.id).length > 0);
  const openLog = (wh?: string) => go([...steps, wh ? `log:${wh}` : "log"]);

  return (
    <div className="flex flex-col gap-4" data-stock-steps={steps.join("/")}>
      <div className="flex min-h-[46px] flex-wrap items-center gap-2">
        {steps.length > 0 && <button type="button" onClick={() => up(steps.length - 1)} className={`${btnPlain} min-h-[44px] !text-[16px]`}>↩️ رجوع</button>}
        <nav aria-label="المكان" className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[16px] font-extrabold max-[1023px]:order-last max-[1023px]:w-full max-[1023px]:text-[15px]">
          {["📦 المخزن والإنتاج", ...steps.map((s) => NAMES[s.replace(/^log:.*/, "log")])].map((name, i, list) =>
            i === list.length - 1 ? (
              <span key={i} aria-current="page" className="text-white">{name}</span>
            ) : (
              <span key={i} className="flex items-center gap-1.5"><button type="button" onClick={() => up(i)} className="min-h-[36px] text-sky-300 hover:underline max-[1023px]:min-h-[44px]">{name}</button><span aria-hidden className="text-gray-500">‹</span></span>
            )
          )}
        </nav>
        <a href="/?page=production" className={`${btnPlain} ms-auto min-h-[44px] !border-brandOrange/50 !text-[16px] !text-brandOrange`}>🔥 الإنتاج والأفران ↗</a>
      </div>
      {one === "fill" && missing.length > 0 && (
        <p className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] text-statusAmber">
          🔑 مستني صلاحية في ERPNext ليوزر <bdi className="font-bold">{data.erpUser}</bdi>: {missing.join("، ")}. أول ما تتدّي الزرار بيشتغل لوحده.
        </p>
      )}

      {last.startsWith("log") ? (
        <StockLog key={last} data={data} admin={admin} active={active} first={last.slice(4)} />
      ) : !one ? (
        <Boxes size="big" cols={admin ? 3 : 2} mcols={1} boxes={[
          ...(admin ? [{ key: "fill", icon: "📥", title: "تعبئة المخازن", color: "#22C55E", onOpen: () => go(["fill"]), line: lastFill ? `آخر عملية: ${KIND_TEXT[lastFill.kind]} ${lastFill.lines.find((l) => l.to)?.name ?? ""} · ${lastFill.date === log!.today ? "النهارده" : lastFill.date.split("-").reverse().slice(0, 2).map(Number).join("/")} ${lastFill.time}` : log ? "مفيش تعبئة في آخر 7 أيام" : "…" }] : []),
          { key: "view", icon: "👁️", title: "عرض المخازن", color: "#38BDF8", onOpen: () => go(["view"]), line: `${data.warehouses.length} مخزن · ${all.items} صنف · ${moneyText(all.value)}` },
          { key: "log", icon: "🧾", title: "سجل العمليات", color: "#A78BFA", onOpen: () => openLog(), line: log ? `${todays.length.toLocaleString("en-US")} حركة النهارده${todays[0] ? ` · آخرها ${todays[0].time}` : ""}` : "…" },
        ]} />
      ) : one === "fill" && !two ? (
        <>
          <Boxes size="big" cols={3} mcols={1} boxes={GROUPS.slice(0, 3).map((g) => ({ key: g.id, icon: g.icon, title: g.title, color: g.color, line: summary(g.id), onOpen: () => go(["fill", g.id]) }))} />
          <Boxes size="small" cols={3} mcols={2} boxes={[
            op("transfer", "🔁", "تحويل بين مخازن", "من أي مخزن لأي مخزن", "#FF7A00", { kind: "transfer" }),
            op("item", "🆕", "منتج جديد", "صنف جديد في ERPNext", "#F472B6", { kind: "item" }),
            { key: "any", icon: "⚙️", title: "أي مخزن تاني", line: "إضافة / صرف / جرد للعربيات والباقي", color: "#94A3B8", onOpen: () => go(["fill", "any"]) },
          ]} />
        </>
      ) : one === "fill" && OPS[two] ? (
        <Boxes size="op" cols={Math.max(3, OPS[two]().length)} mcols={2} boxes={OPS[two]()} />
      ) : one === "view" && !two ? (
        <Boxes size="op" cols={3} mcols={2} boxes={[
          ...viewGroups.map((g) => ({ key: g.id, icon: g.icon, title: g.title, color: g.color, line: `${warehousesIn(data, g.id).length > 1 ? `${warehousesIn(data, g.id).length} مخازن · ` : ""}${summary(g.id)}`, onOpen: () => go(["view", g.id]) })),
          { key: "all", icon: "📋", title: "كل المخازن", color: "#FF7A00", line: "الجدول الكبير", onOpen: () => go(["view", "all"]) },
        ]} />
      ) : (
        <StockView key={two} data={data} group={two === "all" ? null : (two as WarehouseGroup)} onLog={openLog} onRetailLog={() => setDialog({ retail: "log" })} />
      )}

      {dialog && ("retail" in dialog
        ? dialog.retail === "log" ? <RetailLog onClose={() => setDialog(null)} /> : <RetailDialog action={dialog.retail} onClose={() => setDialog(null)} />
        : <StockDialog kind={dialog.kind} data={data} fixed={dialog.fixed} onClose={() => setDialog(null)} />)}
    </div>
  );
}
