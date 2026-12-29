// 👤 مين عمل الكتابة دي (على السيرفر، طول الطلب): logged() بيحطه، وكل مستند جديد في ERPNext بيتختم بيه — الملاحظة بتبدأ
// بـ «[اليوزر]» (وحقل app_user لو اتعمل في ERPNext). مفيش أسرار هنا
// Who made this write (server side, for the whole request): logged() sets it, and every NEW ERPNext document is stamped
// with it — its remark starts with «[username]» (and the app_user field once it exists in ERPNext). No secrets here
import { AsyncLocalStorage } from "node:async_hooks";
import { dashboardConfig } from "@/config/dashboard.config";
import { currentName } from "./user-names";

export type ActorKind = "user" | "rep" | "operator" | "share" | "customer" | "device" | "script";
// neonQueued: كتابة Neon اتحطت في الطابور خلال الطلب ده (Neon واقف) - a Neon write was queued during this request (Neon down)
export type Actor = { user: string; kind: ActorKind; neonQueued?: boolean; by?: string | null }; // by = فتحه من الداشبورد من غير رقم - opened it from the dashboard with no PIN
const store = new AsyncLocalStorage<Actor>();
export const runAsActor = <T>(actor: Actor, fn: () => T): T => store.run(actor, fn);
export const currentActor = (): Actor | null => store.getStore() ?? null;

// «[aya] …» في أول الملاحظة (وفي الـ GL بتبقى «Note: [aya] …») - at the start of a remark (in the GL: «Note: [aya] …»)
const PREFIX = /^(Note:\s*)?\[([^\]\n]{1,40})\]\s*/i;
export const actorInRemark = (remarks: string | null | undefined): string | null => currentName(PREFIX.exec(String(remarks ?? "").trimStart())?.[2]?.trim() ?? "") || null;
// الملاحظة من غير «[اليوزر]» (للي بيقرا أول الملاحظة) - the remark without the stamp (for readers that match its start)
export const stripActor = (remarks: string | null | undefined): string => String(remarks ?? "").replace(PREFIX, "$1");

// الحقل اللي بيتملي في كل مستند (لو موجود في ERPNext) - the field filled on every document (when it exists in ERPNext)
const fieldName = (): string | null => (dashboardConfig.erp as { appUserField?: string | null }).appUserField ?? null;
// أنهي حقل ملاحظة لكل نوع - which remark field per doctype
const REMARK_FIELD: Record<string, string> = { "Payment Entry": "remarks", "Journal Entry": "user_remark", "Stock Entry": "remarks", "Sales Invoice": "remarks", "Delivery Note": "remarks" };
const FIELD_DOCTYPES = new Set(Object.keys(REMARK_FIELD));
const STAMP_KINDS: ActorKind[] = ["user", "operator", "script"];

// 🏷️ ختم مستند جديد (نسخة جديدة، الأصل زي ما هو) - stamp a NEW document (a copy; the original is untouched)
export function stampDoc(doctype: string, body: Record<string, unknown>, actor: Actor | null = currentActor()): Record<string, unknown> {
  if (!actor || !actor.user || !FIELD_DOCTYPES.has(doctype)) return body;
  const out = { ...body };
  const field = fieldName();
  if (field && out[field] == null) out[field] = actor.kind === "rep" ? `rep:${actor.user}` : actor.kind === "operator" ? `operator:${actor.user}` : actor.user;
  if (!STAMP_KINDS.includes(actor.kind)) return out;
  const key = REMARK_FIELD[doctype];
  // الدفعة: ERPNext بيكتب ملاحظته لوحده لو custom_remarks مش متعلّمة — منلمسهاش (الحقل + سجلنا بيكفوا)
  // A Payment Entry writes its own remark unless custom_remarks is set — left alone then (the field + our log cover it)
  if (doctype === "Payment Entry" && !out.custom_remarks) return out;
  const current = typeof out[key] === "string" ? String(out[key]) : "";
  if (actorInRemark(current)) return out; // نسخة amend بتفضل بختمها - an amend copy keeps its stamp
  if (current.includes(`[${actor.user}]`)) return out; // اليوزر مكتوب في الملاحظة نفسها (التوريد) - the username is already in the remark (a deposit)
  out[key] = current ? `[${actor.user}] ${current}` : `[${actor.user}]`;
  return out;
}
