// 💲 تاب الأسعار: كل سعر بيع بمكانه الحقيقي — شرايح الكمية وأسعار الأصناف (نسخ price-book: المناديب والمصنع و/prices)، والشكاير
// (/prices)، وباقي أصناف قايمة ERPNext. التغيير = نسخة جديدة بـ «يبدأ من» + صف Item Price جديد لكل صنف سعره الأساسي اتغير
// The prices tab: every selling price from where it really lives — quantity tiers and item prices (price-book versions: reps,
// factory and /prices), the sacks (/prices), and the rest of the ERPNext list. A change = a new dated version + a new Item
// Price row for every item whose base price changed
import { dashboardConfig } from "@/config/dashboard.config";
import { loadPriceVersions, readControl, saveControl } from "./control-store";
import type { PriceCard, PricePreview, PricesPayload, PriceTarget } from "./control-types";
import { erpAddSellingPrice, erpPost, erpToday } from "./erp";
import { allPriceVersions, publicPriceVersion, type PriceVersion } from "./price-book";
import { tierRange, type Tier } from "./price-tiers";
import { retailBagItems, unitFactor, unitsOf } from "./factory-retail";
import { sackItems, woodItems } from "./factory-sacks";
import { FACTORY } from "./rep-auth";
import { erpItemUnits } from "./rep-sales";
import { isRetailBag, RETAIL, retailItem, UNIT_LABEL } from "./retail";

export class PriceError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
const cfg = dashboardConfig.prices;
const NAMES = new Map(cfg.products.map((p) => [p.itemCode, p.name]));
const nameOf = (code: string) => NAMES.get(code) ?? code;
const addDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

type ErpPrice = { item_code: string; price_list_rate: number; uom: string | null; valid_from: string | null; owner: string; creation: string };
type ErpItem = { name: string; stock_uom: string; item_group: string };
async function erpPrices(): Promise<{ rows: ErpPrice[]; units: Map<string, string>; groups: Map<string, string>; sold: string[] }> {
  const get = async <T,>(body: Record<string, unknown>) => (await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body })).message ?? [];
  const rows = await get<ErpPrice>({ doctype: "Item Price", filters: [["price_list", "=", dashboardConfig.sales.priceList], ["selling", "=", 1]], fields: ["item_code", "price_list_rate", "uom", "valid_from", "owner", "creation"], order_by: "valid_from asc, creation asc" });
  const codes = Array.from(new Set([...rows.map((r) => r.item_code), ...cfg.products.map((p) => p.itemCode)]));
  // 🗂️ وكل أصناف البيع في مجموعات الأقسام، حتى اللي مالوش سعر - plus every selling item of the categories' groups, priced or not
  const fields = ["name", "stock_uom", "item_group"];
  const groupsOf = Array.from(new Set(cfg.categories.flatMap((c) => c.groups)));
  const [named, sale] = await Promise.all([
    get<ErpItem>({ doctype: "Item", filters: [["name", "in", codes]], fields }),
    get<ErpItem>({ doctype: "Item", filters: [["item_group", "in", groupsOf], ["disabled", "=", 0], ["is_sales_item", "=", 1]], fields }),
  ]);
  const items = [...named, ...sale];
  const units = new Map(items.map((i) => [i.name, i.stock_uom]));
  // سعر بوحدة تانية (كيس جوه الباكت) مش سعر الصنف - a price in another unit is not the item's price
  return { rows: rows.filter((r) => units.has(r.item_code) && (!r.uom || r.uom === units.get(r.item_code))), units, groups: new Map(items.map((i) => [i.name, i.item_group])), sold: sale.map((i) => i.name) };
}
const erpAt = (rows: ErpPrice[], code: string, day: string) => rows.filter((r) => r.item_code === code && (!r.valid_from || r.valid_from <= day)).pop() ?? null;

// سعر الهدف في نسخة (null = مش فيها) - the target's price in a version (null = not in it)
function tiersIn(v: PriceVersion, id: string): Tier[] | null {
  const [kind, key] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
  if (kind === "group") return v.tierGroups.find((g) => g.id === key)?.tiers ?? null;
  if (kind === "item") return v.fixed[key] ? [{ from: 1, price: v.fixed[key] }] : null;
  if (kind === "sack") {
    const price = v.sacks?.[key] ?? cfg.sacks.find((s) => s.name === key)?.price;
    return price ? [{ from: 1, price }] : null;
  }
  return null;
}
const same = (a: Tier[] | null, b: Tier[] | null) => JSON.stringify(a) === JSON.stringify(b);
const priceText = (t: Tier[]) => (t.length === 1 ? fmt(t[0].price) : t.map((x, i) => `${tierRange(t, i)}: ${fmt(x.price)}`).join(" · "));

function targetsOf(today: string, erp: Awaited<ReturnType<typeof erpPrices>>, mine: Set<string>, elsewhere = new Set<string>()): PriceTarget[] {
  const versions = allPriceVersions();
  const now = publicPriceVersion(today);
  const build = (id: string, title: string, codes: string[]): PriceTarget | null => {
    const tiers = tiersIn(now, id);
    if (!tiers) return null;
    const changes = versions.map((v) => ({ from: v.effectiveFrom, tiers: tiersIn(v, id) })).filter((v, i, all): v is { from: string; tiers: Tier[] } => !!v.tiers && (i === 0 || !same(v.tiers, all[i - 1].tiers)));
    const started = changes.filter((c) => c.from <= now.effectiveFrom);
    return {
      id, kind: tiers.length > 1 ? "tiers" : "single", title, tiers, since: started.at(-1)?.from ?? null, next: changes.filter((c) => c.from > now.effectiveFrom),
      items: codes.map((code) => ({ code, name: nameOf(code), erp: erpAt(erp.rows, code, today)?.price_list_rate ?? null, erpFrom: erpAt(erp.rows, code, today)?.valid_from ?? null })),
      history: [
        ...changes.map((c) => ({ from: c.from, prices: priceText(c.tiers), source: mine.has(c.from) ? "صفحة الإدارة" : "config" })),
        ...erp.rows.filter((r) => codes.includes(r.item_code)).map((r) => ({ from: r.valid_from ?? r.creation.slice(0, 10), prices: `${nameOf(r.item_code)}: ${fmt(r.price_list_rate)}`, source: "ERPNext" })),
      ].sort((a, b) => b.from.localeCompare(a.from)),
    };
  };
  const covered = new Set([...now.tierGroups.flatMap((g) => g.itemCodes), ...Object.keys(now.fixed)]);
  const rest = Array.from(new Set([...erp.rows.map((r) => r.item_code), ...erp.sold])).filter((c) => !covered.has(c) && !elsewhere.has(c)).sort((a, b) => a.localeCompare(b, "ar"));
  return [
    ...now.tierGroups.map((g) => build(`group:${g.id}`, g.name, g.itemCodes)),
    ...Object.keys(now.fixed).map((code) => build(`item:${code}`, nameOf(code), [code])),
    ...cfg.sacks.map((s) => build(`sack:${s.name}`, s.name, [])),
    ...rest.map((code): PriceTarget => {
      const at = erpAt(erp.rows, code, today);
      const all = erp.rows.filter((r) => r.item_code === code);
      return {
        id: `erp:${code}`, kind: "single", title: nameOf(code), items: [{ code, name: nameOf(code), erp: at?.price_list_rate ?? null, erpFrom: at?.valid_from ?? null }],
        tiers: [{ from: 1, price: at?.price_list_rate ?? 0 }], since: at?.valid_from ?? null,
        next: all.filter((r) => r.valid_from && r.valid_from > today).map((r) => ({ from: r.valid_from!, tiers: [{ from: 1, price: r.price_list_rate }] })),
        history: all.map((r) => ({ from: r.valid_from ?? r.creation.slice(0, 10), prices: fmt(r.price_list_rate), source: "ERPNext" })).reverse(),
      };
    }),
  ].filter((t): t is PriceTarget => !!t);
}

// 🏪 اللي بيتحط من هنا على قايمة البيع العادية: سعر كل كيس قطاعي (اللي مالوش سعر ثابت فوق)، وسعر كل شيكارة، وسعر الكيلو والطن للشكاير والضرس والخشب
// (البيع بالوزن، القطاعي والرئيسي). سعر ناقص = 0 (مش بيتباع). اللي سعره بيتكتب في الفاتورة (askPrice) بيفضل في «باقي الأصناف»
// What is set here on the normal selling list: each retail bag's price (those without a fixed one above), each sack's price, and the kilo / ton
// prices of the sacks, ضرس and wood (sold by weight, retail and main). A missing price = 0 (not sold). Sacks whose price is typed on the invoice (askPrice) stay under "the rest"
type RetailRow = ErpPrice & { valid_upto?: string | null };
type RetailTarget = PriceTarget & { code: string; uom: string; rows: RetailRow[] };
async function retailTargets(today: string): Promise<RetailTarget[]> {
  const get = async <T,>(body: Record<string, unknown>) => (await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...body })).message ?? [];
  const [all, wood] = await Promise.all([sackItems(), woodItems()]);
  const sacks = [...all, ...wood].filter((s) => !FACTORY.sacks.askPrice.includes(s.code));
  const fixed = publicPriceVersion(today).fixed;
  const bags = retailBagItems().filter((b) => !(b.code in fixed));
  const codes = [...bags.map((b) => b.code), ...sacks.map((s) => s.code)];
  const [rows, units] = await Promise.all([
    get<RetailRow>({ doctype: "Item Price", filters: [["price_list", "=", dashboardConfig.sales.priceList], ["item_code", "in", codes]], fields: ["item_code", "price_list_rate", "uom", "valid_from", "valid_upto", "owner", "creation"], order_by: "valid_from asc, creation asc" }),
    erpItemUnits(codes),
  ]);
  const build = (code: string, title: string, unit: "kg" | "ton" | null): RetailTarget => {
    const stock = units.get(code)?.stock ?? ""; // "" = الصنف لسه متعملش في ERPNext - the item isn't in ERPNext yet
    const uom = unit ? RETAIL.units[unit] : stock;
    // الكيلو والطن: من يوم pricesFrom بس (أسعار ERPNext القديمة بالطن غلط) - only from pricesFrom on (ERPNext's old per-طن prices are wrong)
    const own = rows.filter((r) => r.item_code === code && (r.uom || stock) === uom && (!unit || (r.valid_from ?? "") >= RETAIL.pricesFrom));
    const at = erpAt(own, code, today);
    return {
      unit: unit ? UNIT_LABEL[unit] : isRetailBag(code) ? "كيس" : "شيكارة", id: `retail:${unit ?? (isRetailBag(code) ? "bag" : "unit")}:${code}`, kind: "single", title, items: [], code, uom, rows: own, blocked: stock ? unitFactor(code, unit, units).problem : "لسه متعملش في ERPNext",
      tiers: [{ from: 1, price: at?.price_list_rate ?? 0 }], since: at?.valid_from ?? null,
      next: own.filter((r) => r.valid_from && r.valid_from > today).map((r) => ({ from: r.valid_from!, tiers: [{ from: 1, price: r.price_list_rate }] })),
      history: own.map((r) => ({ from: r.valid_from ?? r.creation.slice(0, 10), prices: fmt(r.price_list_rate), source: "ERPNext" })).reverse(),
    };
  };
  return [
    ...bags.map((b) => build(b.code, b.name, null)),
    ...sacks.flatMap((s) => unitsOf(s.code).map((unit) => build(s.code, `${s.name} — ${unit ? UNIT_LABEL[unit] : "شيكارة"}`, unit))),
  ];
}

// ===== 🗂️ الكروت والأقسام - the cards and categories =====
const MOVES = "price_categories"; // كود الصنف ← القسم اللي اتنقل له - the item code → the category it was moved to
const LAST = cfg.categories.at(-1)!.id;
const homeOf = (code: string, group: string | undefined) => cfg.categories.find((c) => (!group || c.groups.includes(group)) && (c.names.some((n) => code.startsWith(n)) || (!!group && !c.names.length)))?.id ?? LAST;
// اسم وحدة الصنف للسعر - an item's unit, as shown beside its price
const unitName = (code: string, uom: string | undefined) =>
  /^باكت/.test(code) ? "باكت" : /^كيس/.test(code) ? "كيس" : /^كا?رتون/.test(code) ? "كرتونة" : !uom || /^(nos|unit)$/i.test(uom) ? "قطعة" : uom === RETAIL.units.kg ? "كيلو" : uom.split(/\s+/)[0];
function cardsOf(targets: PriceTarget[], retail: RetailTarget[], erp: Awaited<ReturnType<typeof erpPrices>>, moves: Record<string, string>): PriceCard[] {
  const cards = new Map<string, PriceCard>();
  const add = (key: string, title: string, unit: string, target: PriceTarget, home: string, note?: string) => {
    const moved = cfg.categories.some((c) => c.id === moves[key]) && moves[key] !== home;
    const card = cards.get(key) ?? { key, title, category: moved ? moves[key] : home, moved, missing: true, prices: [], ...(note ? { note } : {}) };
    card.prices.push({ unit, target });
    if (target.tiers.some((t) => t.price > 0)) card.missing = false;
    cards.set(key, card);
  };
  for (const { id, kind, title, items, tiers, since, next, history, blocked, unit, code } of retail) {
    const t: PriceTarget = { id, kind, title, items, tiers, since, next, history, blocked, unit };
    const label = retailItem(code)?.label;
    add(code, code, t.unit!, t, homeOf(code, erp.groups.get(code)), label && label !== code ? `في القطاعي: ${label}` : undefined);
  }
  for (const t of targets) {
    const one = t.items.length === 1 ? t.items[0].code : null;
    if (one) add(one, t.title, unitName(one, erp.units.get(one)), t, homeOf(one, erp.groups.get(one)), t.id.startsWith("erp:") && FACTORY.sacks.askPrice.includes(one) ? "سعره بيتكتب في الفاتورة" : undefined);
    else if (t.items.length) add(t.id, t.title, "باكت", t, homeOf(t.items[0].code, erp.groups.get(t.items[0].code)), t.items.map((i) => i.name).join(" · "));
    else add(t.id, t.title, "شيكارة", t, "sacks", "صفحة أسعار العملاء بس"); // 🧺 cfg.sacks
  }
  return Array.from(cards.values());
}
// 🗂️ نقل صنف لقسم تاني (null = يرجع لقسم مجموعته) - move an item to another category (null = back to its group's own)
export async function moveCard(key: unknown, category: unknown, by: string): Promise<{ title: string; before: string; after: string }> {
  const { cards } = await pricesPayload();
  const card = cards.find((c) => c.key === key);
  if (!card) throw new PriceError("الصنف ده مش في القايمة", 404);
  const label = (id: string) => cfg.categories.find((c) => c.id === id)!.label;
  if (category !== null && !cfg.categories.some((c) => c.id === category)) throw new PriceError("القسم ده مش موجود");
  const moves = { ...((await readControl<Record<string, string>>(MOVES)) ?? {}) };
  delete moves[card.key];
  if (category !== null) moves[card.key] = category as string;
  await saveControl(MOVES, moves, by);
  return { title: card.title, before: label(card.category), after: category === null ? "قسم المجموعة" : label(category as string) };
}
async function planRetail(targetId: string, day: string, today: string, prices: unknown): Promise<Plan> {
  const all = await retailTargets(today);
  const target = all.find((t) => t.id === targetId);
  if (!target) throw new PriceError("الصنف ده مش في القايمة", 404);
  const after = Array.isArray(prices) && prices.length === 1 ? Number(prices[0]) : NaN;
  if (!(after > 0) || after > 100_000 || Math.round(after * 100) / 100 !== after) throw new PriceError("اكتب سعر صح");
  const now = erpAt(target.rows, target.code, day);
  const before = now?.price_list_rate ?? 0;
  const warnings = target.next.some((n) => n.from > day) ? [`فيه سعر تاني متسجل يبدأ ${target.next.find((n) => n.from > day)!.from} وهيمشي من يومه`] : [];
  return {
    title: `${isRetailBag(target.code) ? "🏪 " : "🛍️ "}${target.title}`, from: day, warnings, version: null,
    inserts: [{ itemCode: target.code, uom: target.uom, rate: after }],
    erp: [{ code: target.title, before: now?.price_list_rate ?? null, after, state: "insert" }],
    rows: [{ label: "السعر", before, after }],
    problem: target.blocked ? target.blocked : before === after ? "السعر زي ما هو — مفيش تغيير" : now?.valid_from === day ? "فيه سعر متسجل بنفس تاريخ البداية والداشبورد مش مسموحله يعدّله — اختار يوم تاني أو عدّله من ERPNext" : null,
  };
}

export async function pricesPayload(): Promise<PricesPayload> {
  const today = erpToday();
  const [erp, mine, moves, retail] = await Promise.all([
    erpPrices(), loadPriceVersions(),
    readControl<Record<string, string>>(MOVES).catch(() => null),
    retailTargets(today).catch((e) => {
      console.error("[control-prices] retail failed:", e instanceof Error ? e.message : e);
      return undefined;
    }),
  ]);
  return {
    retailNote: retail === undefined ? "أسعار الأكياس وشكاير المصنع مش متاحة دلوقتي — حدّث الصفحة" : null,
    today, tomorrow: addDay(today), list: dashboardConfig.sales.priceList,
    categories: cfg.categories.map(({ id, icon, label }) => ({ id, icon, label })),
    cards: cardsOf(targetsOf(today, erp, new Set(mine.map((v) => v.effectiveFrom)), new Set((retail ?? []).map((t) => t.code))), retail ?? [], erp, moves ?? {}),
  };
}

type Plan = PricePreview & { inserts: { itemCode: string; uom: string; rate: number }[]; version: PriceVersion | null };
export async function planPrice(targetId: unknown, from: unknown, prices: unknown): Promise<Plan> {
  const today = erpToday();
  const day = typeof from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(from) && !Number.isNaN(Date.parse(from)) ? from : null;
  if (!day) throw new PriceError("تاريخ «يبدأ من» غلط");
  if (day < today) throw new PriceError("«يبدأ من» لازم يبقى النهارده أو بعده");
  if (typeof targetId === "string" && targetId.startsWith("retail:")) return planRetail(targetId, day, today, prices);
  const [erp, mine] = await Promise.all([erpPrices(), loadPriceVersions()]);
  const target = targetsOf(today, erp, new Set(mine.map((v) => v.effectiveFrom))).find((t) => t.id === targetId);
  if (!target) throw new PriceError("الصنف ده مش في القايمة", 404);
  const isErp = target.id.startsWith("erp:");
  const base = publicPriceVersion(day);
  const old = isErp ? [{ from: 1, price: erpAt(erp.rows, target.items[0].code, day)?.price_list_rate ?? 0 }] : tiersIn(base, target.id)!;
  const list = Array.isArray(prices) ? prices.map(Number) : [];
  if (list.length !== old.length || list.some((p) => !(p > 0) || p > 100_000 || Math.round(p * 100) / 100 !== p)) throw new PriceError("اكتب سعر صح في كل الخانات");
  if (list.some((p, i) => i > 0 && p > list[i - 1])) throw new PriceError("سعر الشريحة الأكبر لازم يبقى أقل من أو زي اللي قبلها");
  const tiers = old.map((t, i) => ({ from: t.from, price: list[i] }));
  const inserts: Plan["inserts"] = [];
  const rows: PricePreview["erp"] = target.items.map(({ code }) => {
    const current = erpAt(erp.rows, code, day);
    const after = tiers[0].price;
    // السعر الأساسي متغيرش: مفيش كتابة في ERPNext - the base price is unchanged: nothing to write in ERPNext
    if (current?.price_list_rate === after || old[0].price === after) return { code, before: current?.price_list_rate ?? null, after: current?.price_list_rate ?? after, state: "same" };
    if (current?.valid_from === day) return { code, before: current.price_list_rate, after, state: "conflict" };
    inserts.push({ itemCode: code, uom: erp.units.get(code)!, rate: after });
    return { code, before: current?.price_list_rate ?? null, after, state: "insert" };
  });
  const missing = rows.find((r) => r.state === "insert" && !erp.units.get(r.code));
  let version: PriceVersion | null = null;
  if (!isErp) {
    const key = target.id.slice(target.id.indexOf(":") + 1);
    version = {
      ...base, effectiveFrom: day,
      tierGroups: target.id.startsWith("group:") ? base.tierGroups.map((g) => (g.id === key ? { ...g, tiers } : g)) : base.tierGroups,
      fixed: target.id.startsWith("item:") ? { ...base.fixed, [key]: tiers[0].price } : base.fixed,
      ...(target.id.startsWith("sack:") ? { sacks: { ...(base.sacks ?? {}), [key]: tiers[0].price } } : base.sacks ? { sacks: base.sacks } : {}),
    };
  }
  const warnings: string[] = [];
  if (day === today && !target.id.startsWith("sack:")) warnings.push("هيشتغل فورًا: فاتورة اتطبعت من غير نت النهارده بالسعر القديم هتترفض لحد ما المندوب يراجعها");
  if (target.next.some((n) => n.from > day)) warnings.push(`فيه سعر تاني متسجل يبدأ ${target.next.find((n) => n.from > day)!.from} وهيمشي من يومه`);
  const conflict = rows.filter((r) => r.state === "conflict").map((r) => nameOf(r.code));
  return {
    title: target.title, from: day, warnings, inserts, version, erp: rows,
    rows: tiers.map((t, i) => ({ label: tiers.length > 1 ? `${tierRange(tiers, i)} باكت` : "السعر", before: old[i].price, after: t.price })),
    problem: same(old, tiers) ? "السعر زي ما هو — مفيش تغيير" : missing ? `${missing.code}: مش موجود في ERPNext` : conflict.length ? `فيه سعر متسجل في ERPNext بنفس تاريخ البداية (${conflict.join("، ")}) والداشبورد مش مسموحله يعدّله — اختار يوم تاني` : null,
  };
}

// الترتيب: صفوف ERPNext واحد واحد، وبعدين النسخة. لو وقف في النص: الإعادة بتكمل من مكانها (اللي اتكتب بيتشاف «زي ما هو»)
// Order: the ERPNext rows one by one, then the version. If it stops midway a retry continues (written rows are seen as "same")
export async function applyPrice(plan: Plan, by: string): Promise<{ docs: string[] }> {
  if (plan.problem) throw new PriceError(plan.problem, 409);
  const docs: string[] = [];
  for (const row of plan.inserts) {
    try {
      docs.push((await erpAddSellingPrice({ ...row, from: plan.from })).name);
    } catch (e) {
      const why = e instanceof Error ? e.message.slice(0, 200) : "";
      throw new PriceError(`ERPNext رفض سعر ${nameOf(row.itemCode)}${docs.length ? ` (بعد ما ${docs.length} صنف اتسجلوا)` : ""} والسعر على التطبيقات متغيرش: ${why}`, 502);
    }
  }
  if (plan.version) {
    const versions = ((await readControl<PriceVersion[]>("prices")) ?? []).filter((v) => v.effectiveFrom !== plan.from);
    await saveControl("prices", [...versions, plan.version].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)), by);
  }
  return { docs };
}
