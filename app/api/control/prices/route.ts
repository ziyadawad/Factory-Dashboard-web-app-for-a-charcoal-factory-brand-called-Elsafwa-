import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { controlManager, controlViewer, json } from "@/lib/control-gate";
import { addProduct, clearPreview, clearProduct, moveCard, PriceError, pricesPayload, productUse, removeProduct, setForSale, setPrices, setProductPhoto, trashCard } from "@/lib/control-prices";
import { ErpWriteBlocked, withErpTimeout } from "@/lib/erp";
import { clientIp } from "@/lib/login-limit";
import { logOperation } from "@/lib/ops-log";
import { runAsActor } from "@/lib/actor-context";
import { syncWrites } from "@/lib/last-write";
import { appUsers } from "@/lib/rep-auth";
import type { ClearInput } from "@/lib/stock-admin";
import { forgetRepOptions } from "@/lib/rep-sales";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60;

const failed = (e: unknown) => {
  if (e instanceof PriceError) return json({ error: e.message }, e.status);
  if (e instanceof ErpWriteBlocked) return json({ error: e.message }, 403);
  console.error("[control-prices] failed:", e instanceof Error ? e.message : e);
  return json({ error: "ERPNext أو قاعدة البيانات مش بترد — جرب تاني بعد شوية" }, 502);
};

// 💲 GET = الأسعار وتاريخها (الأدمن + المشاهدين) - prices and their history (the admin + the viewers)
export async function GET(request: NextRequest) {
  await syncWrites();
  const { viewer, error } = controlViewer(request, "control.prices");
  if (!viewer) return error;
  try {
    return json(await withErpTimeout(20_000, pricesPayload));
  } catch (e) {
    return failed(e);
  }
}

// POST (الأدمن بس - admins only): { action: "set", key, mode?, from, prices: { targetId: number[] } } | { action: "category", key, category | null }
// | { action: "trash", key, on } | { action: "sale", key, on } | { action: "add", product } | { action: "photo", code, image | null } | { action: "use" | "remove", code }
// | { action: "clear", preview?, clear: ClearInput } (الرصيد قبل الحذف - the stock before a delete)
export async function POST(request: NextRequest) {
  const { viewer, error } = controlManager(request, "control.prices");
  if (!viewer) return error;
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const entry = { actor: viewer.name, actorKind: "user" as const, source: "dashboard" as const, method: "POST", path: "/api/control/prices", ip: clientIp(request) };
  const run = <T,>(work: () => Promise<T>, ms = 25_000) => runAsActor({ user: viewer.name, kind: "user" }, () => withErpTimeout(ms, work));
  // عملية فشلت بتتسجل كمان - a failed one is logged too
  const logged = async <T,>(action: string, what: string, work: () => Promise<T>): Promise<T> => {
    try {
      return await run(work);
    } catch (e) {
      await logOperation({ ...entry, action, status: "failed", http: e instanceof PriceError ? e.status : 502, summary: `${what} ⚠ ${e instanceof Error ? e.message.slice(0, 250) : ""}` });
      throw e;
    }
  };
  // أبلكيشن المصنع وصفحة الأسعار بياخدوا الجديد على طول - the factory app and /prices get it at once
  const refresh = () => (revalidatePath("/prices"), appUsers().forEach((u) => forgetRepOptions(u)));
  const id = String(body.key ?? body.code ?? "").slice(0, 140);
  try {
    if (body.action === "use") return json(await run(() => productUse(body.code)));
    if (body.action === "category") {
      const m = await run(() => moveCard(body.key, body.category ?? null, viewer.name));
      await logOperation({ ...entry, action: "price_category", status: "ok", http: 200, request: { key: body.key, category: body.category ?? null }, summary: `${m.title}: ${m.before} ← ${m.after}`, before: { القسم: m.before }, after: { القسم: m.after } });
      return json({ ok: true });
    }
    if (body.action === "trash" || body.action === "sale") {
      if (typeof body.on !== "boolean") return json({ error: "طلب غلط" }, 400);
      const on = body.on;
      const sale = body.action === "sale";
      const action = sale ? "item_sale" : "item_trash";
      const { title } = await logged(action, id, () => (sale ? setForSale(body.key, on, viewer.name) : trashCard(body.key, on, viewer.name)));
      await logOperation({ ...entry, action, status: "ok", http: 200, request: { key: id, on }, summary: `${title} — ${sale ? (on ? "↩️ رجع للبيع" : "🚫 مش للبيع: اتشال من الأسعار والفواتير") : on ? "🗑️ اتنقل للمحذوف مؤقتاً" : "↩️ رجع للأسعار"}` });
      if (sale) refresh();
      return json({ ok: true });
    }
    if (body.action === "set") {
      const s = await logged("price_change", id, () => setPrices(body, viewer.name));
      await logOperation({ ...entry, action: "price_change", status: "ok", http: 200, summary: `${s.title} — يبدأ من ${s.from}`, request: { key: id, from: s.from }, before: s.before, after: s.after, docs: s.docs.map((name) => ({ doctype: "Item Price", name })) });
      refresh();
      return json({ ok: true, warnings: s.warnings });
    }
    if (body.action === "add") {
      const product = (body.product ?? {}) as Record<string, unknown>;
      const made = await logged("item_add", `منتج جديد: ${String(product.name ?? "").slice(0, 100)}`, () => addProduct(product, viewer.name));
      await logOperation({ ...entry, action: "item_add", status: "ok", http: 200, summary: `➕ منتج جديد: ${made.code}${made.note ? ` ${made.note}` : ""}`, docs: [{ doctype: "Item", name: made.code }] });
      refresh();
      return json({ ok: true, ...made });
    }
    if (body.action === "photo") {
      const p = await run(() => setProductPhoto(body.code, body.image, viewer.name));
      await logOperation({ ...entry, action: "item_photo", status: "ok", http: 200, summary: `🖼️ ${p.title} — ${p.removed ? "الصورة الأصلية رجعت" : "صورة جديدة"}` });
      return json({ ok: true });
    }
    if (body.action === "clear") {
      const input = (body.clear ?? {}) as ClearInput;
      if (body.preview === true) return json({ preview: await run(() => clearPreview(input)) });
      if (body.confirm !== true) return json({ error: "لازم تأكيد" }, 400);
      const what = `${input.how === "repack" ? `🔁 تحويل ${String(input.code)} لـ ${String(input.to)}` : `🗑️ تصفية رصيد ${String(input.code)}`} — ${String(input.reason ?? "").slice(0, 200)}`;
      const done = await logged("stock_clear", what, () => clearProduct(input));
      const side = (k: "before" | "after") => Object.fromEntries(done.preview.lines.map((l) => [`${l.code} — ${l.warehouse.replace(/ - AC$/, "")}`, l[k]]));
      await logOperation({ ...entry, action: "stock_clear", status: "ok", http: 200, summary: what, request: input, before: side("before"), after: side("after"), docs: [{ doctype: "Stock Entry", name: done.name }] });
      refresh();
      return json({ ok: true, name: done.name });
    }
    if (body.action === "remove") {
      const gone = await logged("item_remove", `حذف منتج: ${id}`, () => removeProduct(body.code, viewer.name));
      await logOperation({ ...entry, action: "item_remove", status: "ok", http: 200, summary: `🗑️ ${gone.code} — ${gone.how === "delete" ? "اتمسح من ERPNext" : gone.how === "disable" ? "عليه حركات: اتعطل في ERPNext واستخبى من كل مكان" : "اتشال من صفحة أسعار العملاء"}`, docs: gone.how === "hide" ? [] : [{ doctype: "Item", name: gone.code }] });
      refresh();
      return json({ ok: true, how: gone.how });
    }
    return json({ error: "طلب غلط" }, 400);
  } catch (e) {
    return failed(e);
  }
}
