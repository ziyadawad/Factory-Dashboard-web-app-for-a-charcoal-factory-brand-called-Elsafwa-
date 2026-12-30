"use client";

// 📦 المخزن والإنتاج: قايمة خطوة بخطوة — 📥 تعبئة المخازن (الأدمن بس) · 👁️ عرض المخازن · 🧾 سجل العمليات. كل خطوة جديدة بتتسجل في الـ history،
// فزرار الرجوع بتاع الموبايل / المتصفح بيرجّع خطوة. الأفران نفسها في صفحة الإنتاج
// Stock and production: a step-by-step menu — fill the warehouses (admins only), view them, the operations log. Every step is a history entry, so
// the phone's / browser's Back goes one step up. The kilns stay on the production page
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { ArrowRight } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import { useViewer } from "@/lib/share-context";
import { usePolling } from "@/lib/usePolling";
import type { StockKind, StockMoves, StockPayload, WarehouseGroup } from "@/lib/stock-admin-types";
import { RETAIL } from "@/lib/retail";
import { PressCard } from "../home/LauncherPage";
import { RetailDialog, RetailPull } from "./RetailFill";
import { StockDialog, TransferDialog, WarehouseDialog, type FixedStock } from "./StockDialogs";
import StockLog, { KIND_TEXT, movesUrl } from "./StockLog";
import StockSection from "../StockSection";
import VanLoadPanel from "../VanLoadPanel";
import StockDetailsPanel, { type StockPanelTarget } from "../StockDetailsPanel";
import { GROUPS, groupSummary, moneyText, summaryText, warehousesIn } from "./stock-shared";
import { btnPlain, errorText, getJson } from "./ui";

type Box = { key: string; icon: string; title: string; line?: string; color: string; onOpen: () => void };
function Boxes({ size, cols, mcols, boxes }: { size: "big" | "mid" | "op"; cols: number; mcols: number; boxes: Box[] }) {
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
  fill: "📥 تعبئة المخازن", view: "👁️ عرض المخازن", log: "🧾 سجل العمليات", new: "➕ جديد", vans: "🚚 تعبئة العربيات",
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

type Dialog = { kind: StockKind; fixed?: FixedStock } | { open: "fill" | "pull" | "transfer" | "warehouse" } | { van: string };
export default function StockTab({ admin, active }: { admin: boolean; active: boolean }) {
  const { data, error, mutate } = usePolling<StockPayload>("/api/control/stock", getJson, 60_000, active, { keepPreviousData: true });
  const { path, go, up } = useSteps(active);
  const { data: log } = usePolling<StockMoves>(movesUrl(), getJson, 120_000, active && path.length < 2, { keepPreviousData: true });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const { repNames } = useViewer();
  const [item, setItem] = useState<StockPanelTarget | null>(null);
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
  const fixedOf = (g: "main" | "raw", title: string, note?: string): FixedStock => {
    const from = warehousesIn(data, g).map((w) => w.name);
    const kinds = from.length === 2 ? (g === "main" ? ["📦 التعبئة (باكتات)", "🛍️ الإنتاج (شكاير)"] : ["📦 خامات التعبئة (أكياس وكراتين)", "🪵 خامات الإنتاج (خشب)"]) : undefined;
    return { title, from, note, ...(kinds ? { kinds } : {}), groups: (x) => (g === "raw" ? /^خامات/.test(x) : x === "منتج تام") };
  };
  const OPS: Record<string, () => Box[]> = {
    main: () => [
      op("pack", "🏭", "تعبئة إنتاج", "المنتج يطلع والخامات تتصرف لوحدها", "#FF7A00", { kind: "pack" }),
      op("receipt", "➕", "إضافة رصيد", "من برّه الإنتاج: افتتاحي أو من أي مكان", "#22C55E", { kind: "receipt", fixed: { ...fixedOf("main", "➕ إضافة رصيد للمخزن الرئيسي"), reasons: ["رصيد افتتاحي", "مرتجع للمخزن", "شراء من غير فاتورة"] } }),
      op("issue", "➖", "صرف / شيل", "تالف، عينات، هدايا، استخدام داخلي", "#EF4444", { kind: "issue", fixed: fixedOf("main", "➖ صرف / شيل من المخزن الرئيسي") }),
    ],
    retail: () => [
      op("fill", "➕", "زوّد منتج", "بيتحول من المخزن الرئيسي", "#22C55E", { open: "fill" }),
      op("pull", "➖", "اسحب منتج", "هدية · تالف / إهلاك · عينة · بيع", "#EF4444", { open: "pull" }),
    ],
    raw: () => [
      op("receipt", "➕", "إضافة", "خشب، شكاير فاضية، أكياس، كراتين…", "#22C55E", { kind: "receipt", fixed: fixedOf("raw", "➕ إضافة خامات") }),
      op("issue", "➖", "صرف", "تالف، استخدام داخلي…", "#EF4444", { kind: "issue", fixed: fixedOf("raw", "➖ صرف خامات") }),
    ],
    new: () => [
      op("item", "🆕", "منتج جديد", "صنف جديد في ERPNext", "#F472B6", { kind: "item" }),
      op("warehouse", "🏬", "مخزن جديد", "مخزن جديد في ERPNext", "#38BDF8", { open: "warehouse" }),
    ],
    // 🚚 نفس شباك تحميل العربية بتاع مبيعات المناديب، بنفس قواعده - the reps page's own van loading window, with its rules
    vans: () => dashboardConfig.sales.reps.map((r) => op(`van-${r.id}`, "🚚", repNames[r.id] ?? r.name, `${r.van} · ${summaryText(groupSummary(data, data.warehouses.filter((w) => w.name === r.warehouse)))}`, (dashboardConfig.customers.repColors as Record<string, string>)[r.id] ?? "#2F80ED", { van: r.id })),
  };
  // 🧾 سجل المخزن اللي احنا فيه - the log of the warehouse on screen
  const logOf: Record<string, string> = { main: "group:main", raw: "group:raw", retail: RETAIL.warehouse };
  const close = () => setDialog(null);
  const openLog = (wh?: string) => go([...steps, wh ? `log:${wh}` : "log"]);

  return (
    <div className="flex flex-col gap-4" data-stock-steps={steps.join("/")}>
      <div className="flex min-h-[46px] flex-wrap items-center gap-2">
        {steps.length > 0 && <button type="button" onClick={() => up(steps.length - 1)} className={`${btnPlain} min-h-[44px] !text-[16px]`}><ArrowRight aria-hidden strokeWidth={3} className="h-5 w-5" />رجوع</button>}
        <nav aria-label="المكان" className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[16px] font-extrabold max-[1023px]:order-last max-[1023px]:w-full max-[1023px]:text-[15px]">
          {["📦 المخزن والإنتاج", ...steps.map((s) => NAMES[s.replace(/^log:.*/, "log")])].map((name, i, list) =>
            i === list.length - 1 ? (
              <span key={i} aria-current="page" className="text-white">{name}</span>
            ) : (
              <span key={i} className="flex items-center gap-1.5"><button type="button" onClick={() => up(i)} className="min-h-[36px] text-sky-300 hover:underline max-[1023px]:min-h-[44px]">{name}</button><span aria-hidden className="text-gray-500">‹</span></span>
            )
          )}
        </nav>
        {one === "fill" && logOf[last] && <button type="button" data-box-log onClick={() => openLog(logOf[last])} className={`${btnPlain} ms-auto !text-[14px]`}>🧾 سجل العمليات</button>}
      </div>
      {last === "new" && !data.can.item && (
        <p className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] text-statusAmber">
          🔑 مستني صلاحية في ERPNext ليوزر <bdi className="font-bold">{data.erpUser}</bdi>: منتج جديد (دور Item Manager). أول ما تتدّي الزرار بيشتغل لوحده.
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
        <Boxes size="mid" cols={3} mcols={2} boxes={[
          ...GROUPS.slice(0, 3).map((g) => ({ key: g.id, icon: g.icon, title: g.title, color: g.color, line: summary(g.id), onOpen: () => go(["fill", g.id]) })),
          op("transfer", "🔁", "تحويل بين مخازن", "من أي مخزن لأي مخزن", "#FF7A00", { open: "transfer" }),
          { key: "new", icon: "➕", title: "جديد", line: "منتج جديد / مخزن جديد", color: "#F472B6", onOpen: () => go(["fill", "new"]) },
          { key: "vans", icon: "🚚", title: "تعبئة العربيات", line: summary("van"), color: "#2F80ED", onOpen: () => go(["fill", "vans"]) },
        ]} />
      ) : one === "fill" && OPS[two] ? (
        <Boxes size="op" cols={OPS[two]().length} mcols={2} boxes={OPS[two]()} />
      ) : (
        <StockSection fit={false} active={active} onOpenItem={setItem} />
      )}

      {item && <StockDetailsPanel key={`${item.group}|${item.name}|${item.at ?? ""}|${item.variant ?? ""}`} target={item} onClose={() => setItem(null)} />}
      {dialog && ("van" in dialog ? (
        <VanLoadPanel key={dialog.van} repId={dialog.van} onClose={close} onChanged={() => void mutate()} />
      ) : "kind" in dialog ? (
        <StockDialog kind={dialog.kind} data={data} fixed={dialog.fixed} onClose={close} />
      ) : dialog.open === "fill" ? (
        <RetailDialog onClose={close} />
      ) : dialog.open === "pull" ? (
        <RetailPull data={data} onClose={close} />
      ) : dialog.open === "transfer" ? (
        <TransferDialog data={data} onClose={close} />
      ) : (
        <WarehouseDialog onClose={close} onDone={() => void mutate()} />
      ))}
    </div>
  );
}
