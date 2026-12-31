// 🛡️ سجل العمليات (Neon: ops_log): كل عملية كتابة من أي حد — مستخدمين الداشبورد، المناديب (والمصنع)، الأوبريتر، لينكات
// المشاركة، وطلبات العملاء من الموقع — ومحاولات الدخول. بيسجل بس، عمره ما بيوقف حاجة (لو التسجيل فشل العملية بتكمل).
// إضافة بس: مفيش تعديل ولا مسح لصفوفه (حتى الأدمن: مسح / إلغاء أي حاجة بيتسجل هو كمان صف جديد)
// The operations log (Neon: ops_log): every write by anyone — dashboard users, reps (and the factory), the operator,
// share links, website order requests — and login attempts. It only records and never blocks (a failed insert lets the
// action go on). Append-only: rows are never edited or deleted (admin deletes / cancels are themselves new rows)
import { NextRequest } from "next/server";
import { neon, NeonQueryFunction } from "./neon-db";
import { markWrite } from "./last-write";
import { noteChangedDays } from "./changed-days";
import { basketDatabaseUrl } from "./customer-store";
import { clientIp } from "./login-limit";
import { shareScopeOf } from "./share";
import { realPath, viewerOf, viewAsRefused, writeRefused } from "./viewer";
import { repFromCookie, REP_COOKIE, repOpenedBy } from "./rep-auth";
import { OPERATOR_COOKIE, operatorSessionValid } from "./operator-auth";
import { erpDocUrl } from "./erp";
import { dashboardConfig } from "@/config/dashboard.config";
import { OP_LABELS } from "./ops-labels";
import { cairoBounds } from "./cairo-day";
import { currentActor, runAsActor, type Actor } from "./actor-context";
import { currentName, currentNames } from "./user-names";
import { NEON_DOWN_NOTICE, queueWrite, softWrite } from "./neon-db";
export { OP_LABELS };

export type ActorKind = "user" | "rep" | "operator" | "share" | "customer" | "device";
export type OpSource = "dashboard" | "rep" | "operator" | "share" | "website";
export interface OpDoc {
  doctype: string;
  name: string;
  url?: string | null;
}
// سجل ممكن يتمسح (Neon بس): طلبات - an app-only record that may be deleted (Neon only): requests
export type OpTarget = { kind: "order"; code: string } | { kind: "van_load"; id: number } | { kind: "cancel_request"; invoice: string } | { kind: "transfer"; invoice: string };
export interface OpInput {
  actor: string;
  actorKind: ActorKind;
  source: OpSource;
  action: string;
  status: "ok" | "failed";
  http?: number;
  method?: string;
  path?: string;
  summary?: string;
  amount?: number | null;
  qty?: number | null;
  invoice?: string | null;
  docs?: OpDoc[];
  before?: unknown;
  after?: unknown;
  request?: unknown;
  target?: OpTarget | null;
  flags?: string[];
  ip?: string;
  by?: string | null; // 🔑 فتح الأبلكيشن من الداشبورد من غير رقم وعمل ده باسم actor - opened the app from the dashboard (no PIN) and did this for the actor
}
// «· ziyad بالنيابة عن كريم» في آخر الملخص (سجل العمليات بيقراها) - ends the summary (the operations log reads it)
export const ON_BEHALF = " بالنيابة عن ";
const behalf = (op: OpInput) => (op.by && op.by !== op.actor ? ` · ${op.by}${ON_BEHALF}${op.actor}` : "");
export interface OpRow extends Required<Pick<OpInput, "actor" | "actorKind" | "source" | "action" | "status">> {
  id: number;
  at: string;
  http: number | null;
  method: string;
  path: string;
  summary: string;
  amount: number | null;
  qty: number | null;
  invoice: string | null;
  docs: OpDoc[];
  before: Record<string, number> | null;
  after: Record<string, number> | null;
  request: unknown;
  target: OpTarget | null;
  flags: string[];
  ip: string;
}

// اسم الجدول (التجارب بتستخدم جدول لوحدها) - the table name (tests use their own table)
export const OPS_TABLE = /^[a-z_]{3,40}$/.test(process.env.OPS_LOG_TABLE ?? "") ? process.env.OPS_LOG_TABLE! : "ops_log";
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ${OPS_TABLE} (
     id bigserial PRIMARY KEY,
     at timestamptz NOT NULL DEFAULT now(),
     actor text NOT NULL,
     actor_kind text NOT NULL,
     source text NOT NULL,
     action text NOT NULL,
     status text NOT NULL,
     http int,
     method text NOT NULL DEFAULT '',
     path text NOT NULL DEFAULT '',
     summary text NOT NULL DEFAULT '',
     amount numeric,
     qty numeric,
     invoice text,
     docs jsonb NOT NULL DEFAULT '[]'::jsonb,
     before jsonb,
     after jsonb,
     request jsonb,
     target jsonb,
     flags text[] NOT NULL DEFAULT '{}',
     ip text NOT NULL DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS ${OPS_TABLE}_at ON ${OPS_TABLE} (at DESC)`,
  `CREATE INDEX IF NOT EXISTS ${OPS_TABLE}_actor ON ${OPS_TABLE} (actor, at DESC)`,
];
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
export async function opsDb(): Promise<NeonQueryFunction<false, false> | null> {
  const url = basketDatabaseUrl();
  if (!url) return null;
  if (!client) client = neon(url);
  if (!ready) {
    const sql = client;
    ready = (async () => {
      for (const statement of SCHEMA) await sql.query(statement);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  await ready;
  return client;
}

const clip = (text: unknown, n: number) => (typeof text === "string" ? text.slice(0, n) : "");
const SECRET_KEY = /pin|pass|secret|token|otp|signature|photo|image|base64|file/i;
// الطلب من غير أسرار ولا صور (PIN / باسورد / صور مش بتتسجل أبدا) - the request without secrets or photos
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 5) return "…";
  if (Array.isArray(value)) return value.slice(0, 40).map((v) => redact(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 60)) out[k] = SECRET_KEY.test(k) ? "•••" : redact(v, depth + 1);
    return out;
  }
  if (typeof value === "string") return value.length > 300 ? `${value.slice(0, 60)}…(${value.length})` : value;
  return value;
}

// 🛡️ سجّل (عمره ما بيرمي ولا بيستنى أكتر من 2.5 ثانية) - record (never throws, never waits more than 2.5 s)
// اللي مبيغيّرش أرقام: مبيمسحش أي كاش - these change no figures: no cache is dropped
const NO_FIGURES = new Set([
  "login", "login_fail", "logout", "factory_open", "message_send", "message_reply", "control_photo", "control_order", "control_settings", "control_user", "control_profile",
  "wa_send", "wa_unlock", "addons_seen", "customer_export", "customer_location", "customer_note", "ready_report", "ready_report_edit", "hr_daily", "scale",
]);
// 🔄 أي عملية تانية نجحت (أو وقفت في النص: 5xx) = كل كاش الأرقام بيتجدد، من أي صفحة وأي سيرفر - any other action that succeeded (or stopped
// half-way: 5xx) refreshes every figures cache, whatever page or instance it came from
const changedFigures = (op: OpInput) => !NO_FIGURES.has(op.action) && !op.action.startsWith("view_as") && (op.status === "ok" || (op.http ?? 0) >= 500);

export async function logOperation(input: OpInput): Promise<void> {
  const op: OpInput = { ...input, by: input.by ?? (input.actorKind === "rep" ? currentActor()?.by : null) };
  if (changedFigures(op)) {
    await markWrite();
    noteChangedDays(op);
  }
  try {
    const work = (async () => {
      const text = `INSERT INTO ${OPS_TABLE} (actor, actor_kind, source, action, status, http, method, path, summary, amount, qty, invoice, docs, before, after, request, target, flags, ip)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14::jsonb, $15::jsonb, $16::jsonb, $17::jsonb, $18::text[], $19)`;
      const params = [
          clip(op.actor, 80) || "?",
          op.actorKind,
          op.source,
          op.action,
          op.status,
          op.http ?? null,
          clip(op.method, 10),
          clip(op.path, 200),
          // عمر ما سطر يتسجل فاضي - a row is never recorded empty
          (clip(op.summary, 500 - behalf(op).length).trim() || `${OP_LABELS[op.action] ?? op.action}${op.path ? ` — ${op.path}` : ""}`) + behalf(op),
          Number.isFinite(op.amount as number) ? op.amount : null,
          Number.isFinite(op.qty as number) ? op.qty : null,
          op.invoice ? clip(op.invoice, 60) : null,
          JSON.stringify((op.docs ?? []).slice(0, 20).map((d) => ({ doctype: d.doctype, name: d.name }))),
          op.before === undefined ? null : JSON.stringify(op.before),
          op.after === undefined ? null : JSON.stringify(op.after),
          op.request === undefined ? null : JSON.stringify(redact(op.request)).slice(0, 4000),
          op.target ? JSON.stringify(op.target) : null,
          op.flags ?? [],
          clip(op.ip, 64),
        ];
      // 🧯 Neon واقف: السطر بيستنى في الطابور (مبيضيعش) - Neon down: the row waits in the queue (never lost)
      const sql = await opsDb().catch(async (e) => {
        const url = basketDatabaseUrl();
        if (url) await queueWrite(url, text, params, `ops_log ${op.action}`);
        else throw e;
        return null;
      });
      if (sql) await softWrite(sql, text, params, `ops_log ${op.action}`);
    })();
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([work, new Promise<void>((resolve) => (timer = setTimeout(resolve, 2500)))]).finally(() => clearTimeout(timer));
    work.catch((error) => console.error("[ops-log] insert failed:", error instanceof Error ? error.message : error));
  } catch (error) {
    console.error("[ops-log] failed:", error instanceof Error ? error.message : error);
  }
}

// ===== مين عمل العملية ومنين - who did it, and from where =====
type Who = { actor: string; actorKind: ActorKind; source: OpSource };
function whoOf(request: NextRequest, path: string, body: Record<string, unknown> | null): Who {
  const scope = shareScopeOf(request);
  if (scope) return { actor: `share:${scope}`, actorKind: "share", source: "share" };
  if (path.startsWith("/api/order-requests")) {
    const name = clip(body?.name, 40);
    const phone = clip(body?.phone, 20);
    return { actor: [name, phone].filter(Boolean).join(" · ") || "عميل", actorKind: "customer", source: "website" };
  }
  if (path.startsWith("/api/rep/") && path !== "/api/rep/pins-status") {
    const rep = repFromCookie(request.cookies.get(REP_COOKIE)?.value);
    const id = clip(body?.rep, 20) || clip(body?.repId, 20);
    return { actor: rep?.name ?? (id ? `مندوب ${id}` : "مندوب"), actorKind: "rep", source: "rep" };
  }
  const viewer = viewerOf(request);
  if (path.startsWith("/api/operator/") || path === "/api/scale/pending" || (!viewer && operatorSessionValid(request.cookies.get(OPERATOR_COOKIE)?.value))) {
    return { actor: "الأوبريتر", actorKind: "operator", source: "operator" };
  }
  return { actor: viewer?.name ?? "?", actorKind: "user", source: "dashboard" };
}

// ===== نوع العملية من المسار والطلب - the action type from the path and the request =====
function actionOf(path: string, method: string, body: Record<string, unknown> | null): string {
  const a = String(body?.action ?? "");
  const kind = String(body?.kind ?? "");
  switch (path) {
    case "/api/factory-sell":
      return "factory_open";
    case "/api/rep/login":
    case "/api/operator/login":
      return method === "DELETE" ? "logout" : "login";
    case "/api/rep/invoice":
      return body?.addOnTo ? "add_on" : "invoice";
    case "/api/rep/invoice-wa":
      return "invoice_wa";
    case "/api/rep/cancel":
      return a === "delete" ? "invoice_delete" : "cancel_request";
    case "/api/rep/edit-request":
      return "edit_request";
    case "/api/rep/collection":
      return "collection";
    case "/api/rep/location":
      return "customer_location";
    case "/api/rep/loads":
      return "van_load";
    case "/api/rep/transfers":
      return "transfer_submit";
    case "/api/rep/customer":
      return method === "DELETE" ? "customer_hide" : body?.restore === true ? "customer_unhide" : method === "PATCH" ? "customer_edit" : "rep_customer";
    // 🗑️ حذف فاتورة / 🧷 إلغاء دفعة فضلت بعد فاتورة ملغية - deleting an invoice / cancelling a payment left by a cancelled one
    case "/api/sales/invoice-delete":
      return body?.onlyGone === true ? "leftover_payment" : "invoice_delete";
    case "/api/rep/invoice-amend":
    case "/api/sales/invoice-amend":
      return "invoice_amend";
    case "/api/rep/pending-payments":
    case "/api/sales/pending-payments":
      return "pending_payment";
    case "/api/customers/export":
      return "customer_export";
    case "/api/customers/review-migrate":
      return "customer";
    case "/api/wa/send/session":
      return "wa_unlock";
    case "/api/rep/invoice-edits":
    case "/api/sales/invoice-edits":
      return kind === "discount" ? "discount_edit" : kind === "return" ? "return" : kind === "method" ? "payment_change" : kind === "to_credit" ? "to_credit" : kind === "to_paid" ? "to_paid" : "other";
    case "/api/sales/invoice-payments":
      return "payment_change";
    case "/api/sales/collection-edits":
      return a === "preview" ? "other" : kind === "col_method" ? "collection_method" : kind === "col_amount" ? "collection_amount" : kind === "col_discount" ? "settlement_discount" : a === "restore" ? "collection_restore" : "other";
    case "/api/sales/treasuries/settle":
      return "settlement";
    case "/api/sales/treasuries/tasweya":
      return body?.action === "deposit" ? "tasweya_deposit" : body?.action === "return" ? "tasweya_return" : "other";
    case "/api/sales/debt-review":
      return a === "set" ? "debt_match" : a === "zero" ? "debt_zero" : a === "ok" ? "debt_ok" : "other";
    case "/api/debtors/action":
      return ["pay", "give", "edit", "cancel", "settle"].includes(a) ? `debtor_${a}` : "other";
    case "/api/wallets/receipts":
      return "wallet_confirm";
    case "/api/sales/transfers":
      return method === "DELETE" ? "transfer_delete" : "transfer_decision";
    case "/api/sales/cancel-requests":
      if (body?.action === "date_ok") return "date_ok";
      return "cancel_request_decision";
    case "/api/sales/van-loads":
      return "van_load_decision";
    case "/api/sales/addons":
      return "addons_seen";
    case "/api/sales/order-requests":
      return "order_status";
    case "/api/order-requests":
      return "order_request";
    case "/api/order-requests/cancel":
      return "order_cancel";
    case "/api/kiln-status":
      return "kiln_status";
    case "/api/operator/batch-edit":
      return "batch_edit";
    case "/api/operator/exit":
      return "operator_exit";
    case "/api/scale/pending":
      return "scale";
    case "/api/customers/basket":
      return a === "erpDelete" || a === "merge" ? "customer_delete" : a === "draft" ? "customer_edit" : a === "move" ? "customer_move" : a === "location" ? "customer_location" : "customer";
    case "/api/customers/changes":
      return "customer_removal_decision";
    case "/api/customers/notes":
      return "customer_note";
    case "/api/customers/link-sheet":
      return "customer_link";
    case "/api/wa/send":
      return "wa_send";
  }
  return "other";
}

// أسامي مستندات ERPNext في أي رد، بنسخها المعدلة (‎-1، ‎-2…) - ERPNext document names in any response, amended copies (-1, -2…) included
const DOC_PATTERNS: [RegExp, string][] = [
  [/\bACC-SINV-(?:RET-)?\d{4}-\d{3,6}(?:-\d{1,2})?\b/g, "Sales Invoice"],
  [/\bACC-PAY-\d{4}-\d{3,6}(?:-\d{1,2})?\b/g, "Payment Entry"],
  [/\bACC-JV-\d{4}-\d{3,6}(?:-\d{1,2})?\b/g, "Journal Entry"],
  [/(?<!ACC-)\bJV-\d{4}-\d{3,6}(?:-\d{1,2})?\b/g, "Journal Entry"],
  [/\bMAT-STE-\d{4}-\d{3,6}(?:-\d{1,2})?\b/g, "Stock Entry"],
  [/\bMAT-DN-\d{4}-\d{3,6}(?:-\d{1,2})?\b/g, "Delivery Note"],
];
export function docsIn(...values: unknown[]): OpDoc[] {
  const text = values.map((v) => (typeof v === "string" ? v : JSON.stringify(v ?? ""))).join(" ");
  const seen = new Map<string, OpDoc>();
  for (const [re, doctype] of DOC_PATTERNS) for (const m of text.match(re) ?? []) if (!seen.has(m)) seen.set(m, { doctype, name: m });
  return Array.from(seen.values());
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
function qtyOf(body: Record<string, unknown> | null): number | null {
  const items = Array.isArray(body?.items) ? (body!.items as unknown[]) : null;
  if (!items?.length) return null;
  const total = items.reduce<number>((s, it) => s + (num(obj(it)?.qty) ?? 0), 0);
  return total || null;
}
function summaryOf(action: string, body: Record<string, unknown> | null, res: Record<string, unknown> | null): string {
  const edit = obj(res?.edit);
  if (edit?.summary) return String(edit.summary);
  const parts: string[] = [];
  const a = body?.action;
  if (typeof a === "string" && a) parts.push(a);
  // الفاضي عمره ما بيتكتب («reason: » من غير حاجة) - an empty value is never written ("reason: " with nothing)
  for (const k of ["status", "reason", "note", "name", "customer", "id", "invoice", "collection", "line", "to", "target", "rep", "kiln"]) {
    const v = body?.[k];
    const text = typeof v === "string" || typeof v === "number" ? String(v).trim() : "";
    if (text && text.length <= 80) parts.push(`${k}: ${text}`);
  }
  const err = res?.error;
  if (typeof err === "string") parts.push(`⚠ ${err}`);
  return parts.join(" · ").slice(0, 500) || OP_LABELS[action] || action;
}
// الحاجات اللي تستاهل لون أحمر: خصم كبير، تعديل فاتورة قديمة - the unusual ones: a big discount, editing an old invoice
function flagsOf(action: string, amount: number | null, edit: Record<string, unknown> | null): string[] {
  const flags: string[] = [];
  if (action === "discount_edit" && amount !== null && Math.abs(amount) >= 1000) flags.push("big_discount");
  const date = typeof edit?.invoiceDate === "string" ? edit.invoiceDate : null;
  const days = Number(dashboardConfig.sales.repApp.editDays ?? 3);
  if (date && Date.now() - Date.parse(`${date}T00:00:00Z`) > (days + 1) * 86_400_000) flags.push("old_invoice");
  return flags;
}
function targetOf(path: string, method: string, body: Record<string, unknown> | null, res: Record<string, unknown> | null): OpTarget | null {
  if (path === "/api/order-requests" && typeof res?.code === "string") return { kind: "order", code: res.code };
  if (path === "/api/rep/loads" && method === "POST" && num(obj(res?.load)?.id) !== null) return { kind: "van_load", id: num(obj(res?.load)?.id)! };
  if (path === "/api/rep/cancel" && body?.action !== "delete" && typeof body?.name === "string") return { kind: "cancel_request", invoice: body.name };
  if (path === "/api/rep/transfers" && typeof body?.invoice === "string") return { kind: "transfer", invoice: body.invoice };
  return null;
}

// معاينات ومش كتابة: مش بتتسجل - previews and other non-writes: not logged
const isPreview = (body: Record<string, unknown> | null) => body?.action === "preview" || body?.preview === true || body?.dry === true;

// 🛡️ لفّة حوالين route كتابة: بتسجل العملية بعد ما تخلص (اتعملت / فشلت). الـ route نفسه مش بيتغير
// A wrapper around a write route: records the action after it finishes (done / failed). The route itself is unchanged
export function logged<C>(handler: (request: NextRequest, context: C) => Promise<Response> | Response) {
  return async (request: NextRequest, context: C): Promise<Response> => {
    const preview = viewAsRefused(request);
    if (preview) return preview;
    const path = realPath(request);
    const method = request.method;
    let body: Record<string, unknown> | null = null;
    const type = request.headers.get("content-type") ?? "";
    if (!type.includes("multipart")) {
      try {
        const text = await request.clone().text();
        if (text) body = obj(JSON.parse(text));
      } catch {
        body = null;
      }
    }
    let response: Response;
    // 👤 كل مستند ERPNext جديد في الطلب ده بيتختم باللي عمله - every new ERPNext document in this request is stamped with who did it
    const who = whoOf(request, path, body);
    try {
      const ctx: Actor = { user: who.actor, kind: who.actorKind, by: openedBy(request, who) };
      const refused = who.source === "dashboard" ? await writeRefused(request, path, typeof body?.action === "string" ? body.action : undefined) : null;
      response = refused ?? (await runAsActor(ctx, () => handler(request, context)));
      // 🧯 Neon واقف والعملية اتعملت في ERPNext: الرد بيقول كده - Neon down and the operation was done in ERPNext: the reply says so
      if (ctx.neonQueued && (response.headers.get("content-type") ?? "").includes("json")) {
        const data = obj(await response.clone().json().catch(() => null));
        if (data) {
          const headers = new Headers(response.headers);
          headers.delete("content-length");
          response = new Response(JSON.stringify({ ...data, neonNotice: NEON_DOWN_NOTICE }), { status: response.status, headers });
        }
      }
    } catch (error) {
      if (!isPreview(body)) await record(request, path, method, body, null, 500);
      throw error;
    }
    if (!isPreview(body)) {
      let res: Record<string, unknown> | null = null;
      if ((response.headers.get("content-type") ?? "").includes("json")) {
        try {
          res = obj(await response.clone().json());
        } catch {
          res = null;
        }
      }
      await record(request, path, method, body, res, response.status);
    }
    return response;
  };
}

const openedBy = (request: NextRequest, who: Who) => (who.source === "rep" ? repOpenedBy(request.cookies.get(REP_COOKIE)?.value) : null);
async function record(request: NextRequest, path: string, method: string, body: Record<string, unknown> | null, res: Record<string, unknown> | null, http: number) {
  const who = whoOf(request, path, body);
  const action = actionOf(path, method, body);
  const edit = obj(res?.edit) ?? obj(res?.change) ?? obj(res?.settlement);
  const failed = http >= 400 || res?.ok === false || (edit && (edit.status === "failed" || edit.status === "rejected"));
  // 🐘 قراية الميزان اللي نجحت مش بتتسجل في Neon (الطرحة نفسها بتتسجل لما الأوبريتر يخرّجها) — الفاشلة بس
  // A successful scale reading isn't written to Neon (the exit itself is logged when the operator posts it) — only failures
  if (action === "scale" && !failed) return;
  const amount = num(edit?.amount) ?? num(body?.amount) ?? num(body?.discount) ?? num(res?.total) ?? num(body?.total) ?? null;
  const invoice = (typeof body?.invoice === "string" && body.invoice) || (typeof body?.name === "string" && /^ACC-SINV-/.test(body.name) && body.name) || (typeof edit?.invoice === "string" && edit.invoice) || null;
  await logOperation({
    ...who,
    action: action === "login" && failed ? "login_fail" : action,
    status: failed ? "failed" : "ok",
    http,
    method,
    path,
    summary: action === "factory_open" ? `${who.actor} دخل كـ ${typeof res?.name === "string" ? res.name : String(body?.id ?? "")}${typeof res?.error === "string" ? ` ⚠ ${res.error}` : ""}` : summaryOf(action, body, res),
    by: action === "login" ? null : openedBy(request, who),
    amount,
    qty: qtyOf(body),
    invoice: invoice || null,
    docs: docsIn(res, invoice),
    before: edit?.before ?? undefined,
    after: edit?.after ?? undefined,
    request: body ?? undefined,
    target: failed ? null : targetOf(path, method, body, res),
    flags: flagsOf(action, amount, edit),
    ip: clientIp(request),
  });
}

// ===== صفحة الأدمن: القراية - the admin page: reading =====
// سطور قديمة اتسجلت «عملية» / «عميل» بس: النوع الحقيقي من الطلب نفسه - old rows logged as just "other" / "rep_customer": the
// real type, from the request itself
const realAction = (r: Record<string, unknown>): string => {
  const a = String(r.action);
  return a === "other" || a === "rep_customer" ? actionOf(String(r.path ?? ""), String(r.method ?? ""), obj(r.request)) : a;
};
const toRow = (r: Record<string, unknown>): OpRow => ({
  id: Number(r.id),
  at: new Date(String(r.at)).toISOString(),
  actor: r.actor_kind === "user" ? currentName(String(r.actor)) : String(r.actor),
  actorKind: String(r.actor_kind) as ActorKind,
  source: String(r.source) as OpSource,
  action: realAction(r),
  status: String(r.status) as "ok" | "failed",
  http: r.http === null ? null : Number(r.http),
  method: String(r.method ?? ""),
  path: String(r.path ?? ""),
  summary: currentNames(String(r.summary ?? "")),
  amount: r.amount === null ? null : Number(r.amount),
  qty: r.qty === null ? null : Number(r.qty),
  invoice: (r.invoice as string | null) ?? null,
  docs: ((r.docs as OpDoc[]) ?? []).map((d) => ({ ...d, url: erpDocUrl(d.doctype, d.name) })),
  before: (r.before as Record<string, number> | null) ?? null,
  after: (r.after as Record<string, number> | null) ?? null,
  request: r.request ?? null,
  target: (r.target as OpTarget | null) ?? null,
  flags: (r.flags as string[]) ?? [],
  ip: String(r.ip ?? ""),
});

// كل سطور الأيام دي (الأحدث الأول). الفلترة في الصفحة نفسها - every row of these days (newest first); filtering is the page's
export const OPS_LIMIT = 6000;
export async function listOperations(from: string, to: string): Promise<OpRow[]> {
  const sql = await opsDb();
  if (!sql) return [];
  // [from 00:00، to+1 00:00) بالقاهرة (lib/cairo-day) - [from 00:00, to+1 00:00) in Cairo (lib/cairo-day)
  const { start, end } = cairoBounds(from, to);
  const [rows, fails] = await Promise.all([
    sql.query(`SELECT * FROM ${OPS_TABLE} WHERE at >= $1::timestamptz AND at < $2::timestamptz ORDER BY at DESC, id DESC LIMIT ${OPS_LIMIT}`, [start, end]) as Promise<Record<string, unknown>[]>,
    // دخول غلط كتير (3+ في ساعة لنفس الاسم) - many failed logins (3+ within an hour for the same name)
    sql.query(`SELECT actor, count(*)::int AS n FROM ${OPS_TABLE} WHERE action = 'login_fail' AND at > now() - interval '1 hour' GROUP BY actor HAVING count(*) >= 3`) as Promise<Record<string, unknown>[]>,
  ]);
  const many = new Set(fails.map((r) => String(r.actor)));
  return rows.map(toRow).map((r) => (r.action === "login_fail" && many.has(r.actor) ? { ...r, flags: [...r.flags, "many_failed_logins"] } : r));
}

export async function operationById(id: number): Promise<OpRow | null> {
  const sql = await opsDb();
  if (!sql) return null;
  const rows = (await sql.query(`SELECT * FROM ${OPS_TABLE} WHERE id = $1`, [id])) as Record<string, unknown>[];
  return rows[0] ? toRow(rows[0]) : null;
}
