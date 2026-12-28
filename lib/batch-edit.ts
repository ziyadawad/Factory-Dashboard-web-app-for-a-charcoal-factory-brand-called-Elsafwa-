// تعديل طرحة من شاشة الأوبريتر: الفرن والنوع والغرفة والوقت وعدد الترولات، ووزن كل ترول (تعديل / إضافة / شيل)
// الطرحات متسجلة في ERPNext (Kiln Exit مسودة، سجل لكل ترول) فالتعديل بيتكتب على نفس السجلات في مكانها:
//  - عمره ما بيلغي / يعمل amend / يمسح (erpEditKilnExit بيرفض أي سجل مش مسودة)
//  - الترول اللي اتشال: الوزن 0 والـ batch_id بيبقى REMOVED:<الطرحة> (lib/batches.ts) ومش بيتعد في أي حتة
//  - الترول الجديد: Kiln Exit جديد بنفس batch_id
// وكل تغيير بيتسجل في Neon (kiln_exit_edit_log): مين وامتى ومن إيه لإيه
// A batch edit from the operator screen: kiln, type, room, time and trolley count, and each trolley's weight (edit /
// add / remove). Batches live in ERPNext (draft Kiln Exit records, one per trolley), so the edit is written onto the
// same records in place: never cancels / amends / deletes (erpEditKilnExit refuses anything but a draft); a removed
// trolley gets weight 0 and batch_id REMOVED:<batch> and never counts; a new trolley is a new Kiln Exit with the same
// batch_id. Every change is logged in Neon (kiln_exit_edit_log): who, when, old → new
import { neon, NeonQueryFunction } from "./neon-db";
import { dashboardConfig } from "@/config/dashboard.config";
import { ErpError, ErpWriteBlocked, erpEditKilnExit, erpInsert, erpPost, erpToday } from "./erp";
import { basketDatabaseUrl } from "./customer-store";
import { doctypeInfo, invalidateProduction } from "./production";
import { invalidateActivity } from "./activity";
import { makeBatchId, minutesOf, REMOVED_PREFIX } from "./batches";
import { batchExits, erpType, mapping, OperatorError, trolleys, typesFrom } from "./operator";
import { fixCasuarina } from "./casuarina";
import { OperatorBatchEditLog, OperatorBatchEditRequest } from "./types";

const cfg = dashboardConfig.operator;
const MAX_TROLLEYS = dashboardConfig.production.maxTrolleysPerBatch;

// ===== سجل التعديلات (Neon) - the audit log =====
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS kiln_exit_edit_log (
     id bigserial PRIMARY KEY, batch_id text NOT NULL DEFAULT '', exit_name text NOT NULL, action text NOT NULL,
     changes jsonb NOT NULL DEFAULT '{}'::jsonb, edited_by text NOT NULL DEFAULT '', ip text NOT NULL DEFAULT '',
     at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS kiln_exit_edit_log_batch ON kiln_exit_edit_log (batch_id, at DESC)`,
  `CREATE INDEX IF NOT EXISTS kiln_exit_edit_log_exit ON kiln_exit_edit_log (exit_name, at DESC)`,
];
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
async function db(): Promise<NeonQueryFunction<false, false> | null> {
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

type Changes = Record<string, { from: unknown; to: unknown }>;

async function logEdit(sql: NeonQueryFunction<false, false>, row: { batchId: string; exitName: string; action: string; changes: Changes; by: string; ip: string }) {
  try {
    await sql.query(`INSERT INTO kiln_exit_edit_log (batch_id, exit_name, action, changes, edited_by, ip) VALUES ($1, $2, $3, $4::jsonb, $5, $6)`, [
      row.batchId,
      row.exitName,
      row.action,
      JSON.stringify(row.changes),
      row.by,
      row.ip,
    ]);
  } catch (error) {
    // ERPNext اتعدّل خلاص، السجل بس اللي فشل - ERPNext already changed; only the log failed
    console.error("[batch-edit] audit log failed:", row.exitName, error instanceof Error ? error.message : error);
  }
}

// سجل تعديلات طرحة (الأحدث الأول) - a batch's edit history, newest first
export async function batchEditHistory(batchId: string, names: string[]): Promise<OperatorBatchEditLog[] | null> {
  const sql = await db();
  if (!sql) return null;
  const rows = (await sql.query(
    `SELECT id, batch_id, exit_name, action, changes, edited_by, at FROM kiln_exit_edit_log
      WHERE ($1 <> '' AND batch_id = $1) OR exit_name = ANY($2::text[]) ORDER BY at DESC, id DESC LIMIT 100`,
    [batchId, names],
  )) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: Number(r.id),
    batchId: String(r.batch_id ?? ""),
    exitName: String(r.exit_name),
    action: String(r.action) as OperatorBatchEditLog["action"],
    changes: JSON.parse(fixCasuarina(typeof r.changes === "string" ? r.changes : JSON.stringify(r.changes ?? {}))) as Changes,
    by: String(r.edited_by ?? ""),
    at: new Date(String(r.at)).toISOString(),
  }));
}

// ===== الوقت - time =====
// "YYYY-MM-DD HH:mm:ss" + دقايق (من غير منطقة زمنية، زي ما ERPNext كاتبه) - naive datetime + minutes
function shiftStamp(stamp: string, minutes: number): string {
  const at = Date.parse(`${stamp.slice(0, 10)}T${stamp.slice(11, 19) || "00:00:00"}Z`) + minutes * 60_000;
  return new Date(at).toISOString().slice(0, 19).replace("T", " ");
}
const round1 = (n: number) => Math.round(n * 10) / 10;
const num = (v: unknown): number | null => {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n;
};
// نفس القيمة؟ (الأرقام بتتقارن كأرقام) - same value? (numbers compared as numbers)
function same(a: unknown, b: unknown): boolean {
  const x = num(a);
  const y = num(b);
  if (x !== null || y !== null) return x !== null && y !== null ? Math.abs(x - y) < 0.001 : (x ?? 0) === (y ?? 0);
  return String(a ?? "").trim() === String(b ?? "").trim();
}

// ===== الحفظ - saving =====
export async function saveBatchEdit(input: OperatorBatchEditRequest, ip: string): Promise<{ batchId: string; updated: number; added: number; removed: number }> {
  const m = mapping();
  const by = input.by.trim().slice(0, 60);
  if (by.length < 2) throw new OperatorError("اكتب اسمك (عشان سجل التعديلات)");

  // سجل التعديلات لازم يبقى شغال قبل أي تعديل - the audit log must work before any change
  let sql: NeonQueryFunction<false, false> | null = null;
  try {
    sql = await db();
  } catch (error) {
    console.error("[batch-edit] neon failed:", error instanceof Error ? error.message : error);
  }
  if (!sql) throw new OperatorError("سجل التعديلات (Neon) مش متاح دلوقتي — التعديل متحفظش، جرب تاني", 503);

  const ids = Array.from(new Set(input.ids.map(String).filter(Boolean)));
  if (ids.length === 0 || ids.length > 10) throw new OperatorError("الطرحة دي مش موجودة");
  const [info, known] = await Promise.all([doctypeInfo(m), trolleys(true)]);
  const has = (f: string) => info.fields.includes(f);
  const field = {
    weight: m.weightField,
    gross: m.fullWeightField,
    tare: m.emptyWeightField,
    trolley: m.trolleyField,
    room: m.roomField,
    type: m.typeField,
    batchId: m.batchIdField,
    batchSize: m.batchSizeField,
  };

  // السجلات زي ما هي في ERPNext دلوقتي (ومسودة بس) - the records as they are in ERPNext now (drafts only)
  const wanted = ["name", "docstatus", "kiln", "exit_time", field.weight, ...[field.gross, field.tare, field.trolley, field.room, field.type, field.batchId, field.batchSize].filter(has)];
  const { message: rows } = await erpPost<{ message: Record<string, unknown>[] }>("/api/method/frappe.client.get_list", {
    doctype: m.exitsDoctype,
    fields: wanted,
    filters: [["name", "in", ids]],
    limit_page_length: 0,
  });
  if (rows.length !== ids.length) throw new OperatorError("الطرحة اتغيرت من جهاز تاني — افتحها تاني", 409, { stale: true });
  if (rows.some((r) => Number(r.docstatus) !== 0)) {
    throw new OperatorError("🔒 الطرحة دي فيها سجل معتمد أو ملغي في ERPNext — مش بتتعدل من هنا", 409);
  }
  const current = new Map(rows.map((r) => [String(r.name), r]));
  const oldBatchId = String(rows[0][field.batchId] ?? "").trim();
  if (rows.some((r) => String(r[field.batchId] ?? "").trim() !== oldBatchId) || oldBatchId !== input.batchId.trim()) {
    throw new OperatorError("الطرحة اتغيرت من جهاز تاني — افتحها تاني", 409, { stale: true });
  }
  if (oldBatchId.startsWith(REMOVED_PREFIX)) throw new OperatorError("الترول ده متشال من طرحته");

  // التحقق - validation
  if (!cfg.kilns.includes(input.kiln)) throw new OperatorError("اختار الفرن");
  if (input.room && !cfg.rooms.includes(input.room)) throw new OperatorError("اختار الغرفة");
  if (!input.room && rows.some((r) => String(r[field.room] ?? "").trim())) throw new OperatorError("اختار الغرفة");
  input = { ...input, type: fixCasuarina(input.type) };
  if (!typesFrom(info.options, m).some((t) => t.label === input.type)) throw new OperatorError("اختار النوع");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || input.date > erpToday()) throw new OperatorError("التاريخ غلط");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) throw new OperatorError("الوقت غلط");

  for (const t of input.trolleys) if (t.id && !current.has(t.id)) throw new OperatorError("الطرحة اتغيرت من جهاز تاني — افتحها تاني", 409, { stale: true });
  if (ids.some((id) => !input.trolleys.some((t) => t.id === id))) throw new OperatorError("الطرحة اتغيرت من جهاز تاني — افتحها تاني", 409, { stale: true });
  const active = input.trolleys.filter((t) => !t.removed);
  if (active.length === 0) throw new OperatorError("لازم يفضل ترول واحد على الأقل في الطرحة");
  if (active.length > MAX_TROLLEYS) throw new OperatorError(`الطرحة بحد أقصى ${MAX_TROLLEYS} ترول`);
  const size = Number(input.size);
  if (!Number.isInteger(size) || size < active.length || size > MAX_TROLLEYS) throw new OperatorError(`عدد ترولات الطرحة لازم يبقى بين ${active.length} و${MAX_TROLLEYS}`);

  // الأوزان: الصافي = ممتلئ - فاضي لو الاتنين موجودين، وإلا الصافي اللي اتكتب - net = gross - tare when both, else the typed net
  type Weights = { trolley: string; gross: number | null; tare: number | null; net: number };
  const weightsOf = (t: OperatorBatchEditRequest["trolleys"][number], n: number): Weights => {
    const label = `ترول ${t.trolley || n}`;
    let trolley = String(t.trolley ?? "").trim();
    if (trolley) {
      const no = Number(trolley);
      if (!Number.isInteger(no) || no <= 0) throw new OperatorError(`رقم ${label} غلط`);
      if (!known.some((k) => k.no === no)) throw new OperatorError(`الترول ${no} مش متسجل — سجله من فورم الطرحة الأول أو سيب الرقم فاضي`);
      trolley = String(no);
    }
    const gross = num(t.grossKg);
    const tare = num(t.tareKg);
    for (const [v, name] of [[gross, "الممتلئ"], [tare, "الفاضي"]] as const) {
      if (v !== null && (v <= 0 || v > cfg.maxKg)) throw new OperatorError(`الوزن ${name} في ${label} غلط`);
    }
    const net = gross !== null && tare !== null ? round1(gross - tare) : num(t.netKg);
    if (net === null || net <= 0 || net > cfg.maxKg) throw new OperatorError(`الصافي في ${label} لازم يبقى أكبر من صفر — راجع الوزن`);
    return { trolley, gross, tare, net };
  };

  // الوقت: كل الترولات بتتحرك بنفس الفرق عن أول ترول - time: every trolley moves by the same offset as the first one
  const stamps = rows.map((r) => String(r.exit_time ?? ""));
  const first = stamps.reduce((a, b) => (minutesOf(b.slice(0, 10), b.slice(11, 16)) < minutesOf(a.slice(0, 10), a.slice(11, 16)) ? b : a));
  const delta = minutesOf(input.date, input.time) - minutesOf(first.slice(0, 10), first.slice(11, 16));
  const shifted = new Map(rows.map((r) => [String(r.name), delta ? shiftStamp(String(r.exit_time ?? ""), delta) : String(r.exit_time ?? "")]));
  const lastStamp = Array.from(shifted.values()).sort().pop() ?? `${input.date} ${input.time}:00`;

  // batch_id: الطرحة المتجمعة بالقاعدة بتاخد batch_id عشان ترولاتها تفضل مع بعض - a rule-grouped batch gets a batch_id
  let batchId = oldBatchId;
  if (!batchId && has(field.batchId)) {
    const base = makeBatchId(input.kiln, input.date, input.time);
    batchId = base;
    for (let n = 2; n < 10 && (await batchExits(batchId)).length > 0; n++) batchId = `${base}-${n}`;
  }

  // التغييرات لكل سجل - the changes per record
  type Plan = { kind: "update" | "remove"; name: string; values: Record<string, unknown>; changes: Changes } | { kind: "add"; doc: Record<string, unknown>; changes: Changes };
  const plans: Plan[] = [];
  const diff = (row: Record<string, unknown>, next: Record<string, unknown>) => {
    const values: Record<string, unknown> = {};
    const changes: Changes = {};
    for (const [f, to] of Object.entries(next)) {
      if (f !== "kiln" && f !== "exit_time" && !has(f)) continue;
      if (!same(row[f], to)) {
        values[f] = to;
        changes[f] = { from: row[f] ?? null, to };
      }
    }
    return { values, changes };
  };
  let added = 0;
  input.trolleys.forEach((t, i) => {
    const row = t.id ? current.get(t.id)! : null;
    if (t.removed) {
      if (!row) return; // ترول جديد اتشال قبل الحفظ - a new trolley removed before saving
      const { values, changes } = diff(row, { [field.weight]: 0, [field.gross]: 0, [field.batchId]: `${REMOVED_PREFIX}${batchId || row.name}` });
      plans.push({ kind: "remove", name: String(row.name), values, changes });
      return;
    }
    const w = weightsOf(t, i + 1);
    const next: Record<string, unknown> = {
      kiln: input.kiln,
      [field.room]: input.room,
      [field.type]: input.type,
      [field.weight]: w.net,
      [field.trolley]: w.trolley,
      [field.batchId]: batchId,
      [field.batchSize]: size,
    };
    if (w.gross !== null) next[field.gross] = w.gross;
    if (w.tare !== null) next[field.tare] = w.tare;
    if (row) {
      next.exit_time = shifted.get(String(row.name));
      const { values, changes } = diff(row, next);
      if (Object.keys(values).length) plans.push({ kind: "update", name: String(row.name), values, changes });
    } else {
      added += 1;
      const doc: Record<string, unknown> = { ...next, exit_time: shiftStamp(lastStamp, added) };
      for (const f of Object.keys(doc)) if (f !== "kiln" && f !== "exit_time" && !has(f)) delete doc[f];
      if (!w.trolley) delete doc[field.trolley];
      if (has(cfg.manualField)) doc[cfg.manualField] = 1;
      const changes: Changes = Object.fromEntries(Object.entries(doc).map(([f, to]) => [f, { from: null, to }]));
      plans.push({ kind: "add", doc, changes });
    }
  });

  // الترولات اللي مش اتغيرت بس الطرحة كلها اتغيرت (batch_size مثلا) اتغطت فوق - unchanged rows are already covered above
  let done = 0;
  const counts = { updated: 0, added: 0, removed: 0 };
  try {
    // الحفظ بخيار ERPNext بالظبط - saved as the exact ERPNext option
    const forErp = (v: Record<string, unknown>) => (typeof v[field.type] === "string" ? { ...v, [field.type]: erpType(info.options, v[field.type] as string) } : v);
    for (const plan of plans) {
      if (plan.kind === "add") {
        const saved = await erpInsert<{ name: string }>(m.exitsDoctype, forErp(plan.doc));
        await logEdit(sql, { batchId, exitName: saved.name, action: "add", changes: plan.changes, by, ip });
        counts.added += 1;
      } else {
        await erpEditKilnExit(plan.name, forErp(plan.values));
        await logEdit(sql, { batchId: batchId || oldBatchId, exitName: plan.name, action: plan.kind, changes: plan.changes, by, ip });
        counts[plan.kind === "remove" ? "removed" : "updated"] += 1;
      }
      done += 1;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[batch-edit] save failed:", message);
    if (done > 0) {
      invalidateProduction();
      invalidateActivity();
    }
    const partial = done > 0 ? ` (اتحفظ ${done} من ${plans.length} — افتح الطرحة وكمّل)` : "";
    if (error instanceof ErpWriteBlocked) throw new OperatorError(`${message}${partial}`, 403);
    if (/HTTP 403|PermissionError|Not permitted|Insufficient Permission/i.test(message))
      throw new OperatorError(`ERPNext رفض التعديل (صلاحية Write على Kiln Exit)${partial}`, 403);
    throw new OperatorError(`الحفظ في ERPNext فشل — جرب تاني${partial} (${error instanceof ErpError ? message : "خطأ"})`, 502);
  }
  if (plans.length) {
    invalidateProduction();
    invalidateActivity();
  }
  console.log(`[batch-edit] ${batchId || oldBatchId}: ${counts.updated} updated, ${counts.added} added, ${counts.removed} removed by ${by}`);
  return { batchId: batchId || oldBatchId, ...counts };
}
