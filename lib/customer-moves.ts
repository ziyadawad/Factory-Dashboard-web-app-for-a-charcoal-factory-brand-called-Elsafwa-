// 🚫 شيل عميل من خط ← عملاء المصنع على طول (قاعدة واحدة لكل المناديب وللداشبورد). «عملاء المصنع» = تثبيت __factory__ عندنا (زي
// كل اللي في كارت عملاء المصنع) + Sales Team فاضي في ERPNext. 🔒 مجموعة العميل مش بتتغير: ERPNext بينسخها على فواتيره القديمة.
// عليه مديونية مفتوحة واللي بيشيله مش أدمن = طلب بيستنى موافقة الأدمن، والعميل بيفضل على خطه لحد ما يوافق
// Taking a customer off a route → the factory customers at once (one rule for every rep and the dashboard). "Factory customers" =
// our __factory__ pin (as everyone on the factory card) + an empty Sales Team in ERPNext. The Customer Group is never changed:
// ERPNext copies it onto his old invoices. An open debt and a non-admin remover = a request waiting for the admin; he stays on the route
import { addChange, lastRemoval, noteChange, pendingRemoval, reopenChange, setChangeStatus } from "./customer-changes";
import { OPEN_DEBT, reasonText, REMOVE_REASONS, type CustomerChange, type FieldChange } from "./customer-changes-types";
import { isMisfit } from "./customer-insights";
import { customerStore } from "./customer-store";
import { syncCustomers, type CustomerResult } from "./customer-sync";
import { MOVE_FACTORY, type CustomerRow } from "./customer-types";
import { customerRows } from "./customers";
import { customerBalance, forgetRoutes, RepError } from "./rep-sales";

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
// السبب إجباري، و«تاني» لازم يتكتب معاه - the reason is required; "other" must be written
export function removalReason(raw: { reason?: unknown; note?: unknown }): { reason: string; note: string } {
  const reason = clean(raw.reason, 20);
  const note = clean(raw.note, 200);
  if (!REMOVE_REASONS.some((r) => r.id === reason)) throw new RepError("اختار سبب الشيل", 422);
  if (reason === "other" && note.length < 2) throw new RepError("اكتب السبب", 422);
  return { reason, note };
}
// الخط اللي العميل عليه (null = مش على خط مندوب) - the route he is on (null = no rep's route)
export const routeRepOf = (r: CustomerRow | undefined): string | null => (r && !r.isDistributor && !isMisfit(r) ? r.repId : null);

const FIELD_AR: Record<string, string> = { name: "الاسم", mobile: "الموبايل", area: "المنطقة", city: "المنطقة", address: "العنوان", governorate: "المحافظة", segment: "النوع" };
// اللي اتكتب فعلا في ERPNext بالقديم والجديد (المنطقة مرة واحدة) - what was really written, old and new (the area once)
export function fieldChanges(res: Pick<CustomerResult, "changes"> | undefined): FieldChange[] {
  const out = new Map<string, FieldChange>();
  for (const c of res?.changes ?? []) {
    const field = FIELD_AR[c.field];
    if (field && c.from !== c.to && !out.has(field)) out.set(field, { field, from: c.from, to: c.to });
  }
  return Array.from(out.values());
}

type Actor = { by: string; byKind: "rep" | "user"; admin: boolean };
// النقل نفسه: التثبيت الأول (العميل بيختفي من الخط على كل الأجهزة على طول) وبعدين ERPNext - the move: the pin first (he leaves the route
// on every device at once), then ERPNext
async function pinToFactory(id: string, by: string): Promise<string | null> {
  const store = customerStore();
  if (!store) throw new RepError("مش متاح دلوقتي (DATABASE_URL)", 503);
  await store.pin(id, MOVE_FACTORY, by);
  await store.repUnremove([id]);
  forgetRoutes();
  await store.setDraft(id, { rep: MOVE_FACTORY }, by);
  const run = await syncCustomers({ ids: [id], by, limit: 1 }).catch((e) => ({ results: [], failed: e instanceof Error ? e.message : String(e) }));
  const res = (run.results as CustomerResult[]).find((r) => r.id === id);
  return "failed" in run ? String(run.failed) : res?.errors.length ? res.errors.join(" · ") : null;
}

export type RemovalResult = { status: "moved" | "pending"; debt: number; change: CustomerChange; summary: string; warning: string | null };
export async function removeFromRoute(id: string, raw: { reason?: unknown; note?: unknown }, actor: Actor, expectedRep?: string): Promise<RemovalResult> {
  const { reason, note } = removalReason(raw);
  const row = (await customerRows()).rows.find((r) => r.id === id);
  const repId = expectedRep ?? routeRepOf(row);
  if (!repId) throw new RepError("العميل ده مش على خط مندوب", 409);
  const name = row?.name ?? id;
  const open = await pendingRemoval(id);
  if (open && !actor.admin) throw new RepError("فيه طلب شيل للعميل ده مستني موافقة الإدارة", 409);
  // الرصيد من الحسابات دلوقتي؛ لو مش عارفينه مبننقلش - the live ledger balance; unknown = no move
  const debt = await customerBalance(id).catch(() => {
    throw new RepError("مش قادرين نتأكد من مديونية العميل دلوقتي — جرب تاني", 503);
  });
  const why = reasonText(reason, note);
  if (debt > OPEN_DEBT && !actor.admin) {
    const change = await addChange({ customerId: id, name, kind: "remove", status: "pending", repId, by: actor.by, byKind: actor.byKind, reason, note, debt }).catch((e) => {
      if (/duplicate key/i.test(e instanceof Error ? e.message : "")) throw new RepError("فيه طلب شيل للعميل ده مستني موافقة الإدارة", 409);
      throw e;
    });
    return { status: "pending", debt, change, warning: null, summary: `⏳ طلب شيل من الخط: 👤 ${name} — عليه ${debt.toLocaleString("en-US")} ج.م — السبب: ${why}` };
  }
  const warning = await pinToFactory(id, actor.by);
  // أدمن نقله وفيه طلب مفتوح = موافقة عليه - an admin moving him while a request is open approves it
  const change = (open && (await setChangeStatus(open.id, "pending", "approved", actor.by, why))) || (await addChange({ customerId: id, name, kind: "remove", repId, by: actor.by, byKind: actor.byKind, reason, note, debt: Math.max(0, debt) }));
  await customerStore()?.log([{ route: repId, customerId: id, action: "🚫 اتشال من الخط ← عملاء المصنع", detail: why, by: actor.by }]).catch(() => {});
  return { status: "moved", debt, change, warning, summary: `🚫 اتشال من الخط ← عملاء المصنع: 👤 ${name} — السبب: ${why}${debt > OPEN_DEBT ? ` — عليه ${debt.toLocaleString("en-US")} ج.م` : ""}` };
}

// ✅ / ❌ قرار الأدمن في طلب عليه مديونية - the admin's decision on a request with a debt
export async function decideRemoval(change: CustomerChange, approve: boolean, by: string, noteRaw: unknown): Promise<{ change: CustomerChange; warning: string | null; summary: string }> {
  const note = clean(noteRaw, 200);
  if (!approve && !note) throw new RepError("اكتب سبب الرفض", 422);
  const amount = change.debt.toLocaleString("en-US");
  if (approve) {
    // اتنقل لخط تاني من ساعة الطلب: الموافقة القديمة متنقلوش من خط حد تاني - moved to another route since: an old request can't take him off it
    const now = routeRepOf((await customerRows()).rows.find((r) => r.id === change.customerId));
    if (now && now !== change.repId) throw new RepError("العميل اتنقل لخط تاني بعد الطلب — ارفض الطلب", 409);
  }
  const done = await setChangeStatus(change.id, "pending", approve ? "approved" : "rejected", by, note);
  if (!done) throw new RepError("الطلب اتقرر فيه خلاص — حدّث الصفحة", 409);
  let warning: string | null = null;
  if (approve) {
    warning = await pinToFactory(change.customerId, by).catch(async (e) => {
      await reopenChange(change.id).catch(() => {});
      throw e;
    });
  }
  await customerStore()
    ?.log([{ route: change.repId ?? "", customerId: change.customerId, action: approve ? "✅ موافقة على شيله من الخط ← عملاء المصنع" : "❌ رفض شيله من الخط", detail: note || reasonText(change.reason, change.note), by }])
    .catch(() => {});
  return {
    change: done,
    warning,
    summary: `${approve ? "✅ موافقة على شيل" : "❌ رفض شيل"} 👤 ${change.name} من الخط — عليه ${amount} ج.م — طلب ${change.by}${note ? ` — ${note}` : ""}`,
  };
}

// ↶ المندوب بيسحب طلبه، أو بيرجّع اللي لسه شايله (10 دقايق) - the rep withdraws his request, or takes back who he just removed (10 min)
const UNDO_MS = 10 * 60_000;
export async function undoRemoval(id: string, repId: string, by: string): Promise<{ change: CustomerChange; summary: string } | null> {
  const last = await lastRemoval(id);
  if (!last || last.repId !== repId || last.by !== by) return null;
  if (last.status === "pending") {
    const change = await setChangeStatus(last.id, "pending", "cancelled", by);
    return change && { change, summary: `↶ سحب طلب الشيل: 👤 ${last.name}` };
  }
  const store = customerStore();
  if (last.status !== "done" || Date.now() - Date.parse(last.at) > UNDO_MS || (await store?.pins())?.get(id) !== MOVE_FACTORY) return null;
  const change = await setChangeStatus(last.id, "done", "undone", by);
  if (!change || !store) return null;
  await store.pin(id, repId, by);
  await store.setDraft(id, { rep: repId }, by);
  await syncCustomers({ ids: [id], by, limit: 1 }).catch((e) => console.error("[customer-moves] undo sync failed:", e instanceof Error ? e.message : e));
  forgetRoutes();
  await store.log([{ route: repId, customerId: id, action: "↶ رجع لخط المندوب", detail: "", by }]).catch(() => {});
  return { change, summary: `↶ رجع لخط المندوب: 👤 ${last.name}` };
}

// ✏️ تعديل اتكتب: إشعار بالقديم والجديد + سطر السجل - a written edit: the notification with old and new + the log line
export async function recordEdit(input: { id: string; name: string; repId: string | null; by: string; byKind: "rep" | "user"; res: CustomerResult | undefined }): Promise<string | null> {
  const changes = fieldChanges(input.res);
  if (!changes.length) return null;
  await noteChange({ customerId: input.id, name: input.name, kind: "edit", repId: input.repId, by: input.by, byKind: input.byKind, changes });
  return `✏️ 👤 ${input.name} — ${changes.map((c) => `${c.field}: من ${c.from || "—"} لـ ${c.to || "—"}`).join(" · ")}`;
}
