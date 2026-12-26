// سلة العملاء وعلامة "تمت المراجعة" لكل خط: في Postgres بتاعنا (DATABASE_URL، نفس قاعدة واتساب)، مش في ERPNext.
// مشتركة لكل اللي فاتحين الداشبورد. من غير imports بـ @/ عشان تتجرب لوحدها
// The customers basket and the "reviewed" flag per route: in our Postgres (DATABASE_URL, the WhatsApp database),
// not in ERPNext. Shared by every viewer. No "@/" imports so it can be tested alone
import { NEW_CUSTOMERS_TABLE } from "./new-customers-types";
import { neon } from "./neon-db";
import type { BasketState } from "./customer-basket";

export type Query = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

export type BasketEntry = { id: string; route: string; reason: string; by: string; at: string };
export type ReviewEntry = { id: string; by: string; at: string };
// ✓ تمام لكل مشكلة لوحدها (العميل + المشكلة) - ✓ تمام per problem (customer + problem)
export type AckEntry = { id: string; problem: string; by: string; at: string };
// 📜 السجل: كل حاجة اتعملت في المراجعة - the log: every review action
export type LogEntry = { at: string; route: string; customerId: string; action: string; detail: string; by: string };
// governorate = المحافظة (Address → State)، rep = المندوب (في الداشبورد بس: بيتثبت بعد الرفع) - rep is dashboard-only (pinned after the upload)
export type DraftFields = { name?: string; mobile?: string; area?: string; address?: string; segment?: "جملة" | "قطاعي"; governorate?: string; rep?: string };
// sheet = الحقول اللي جت من شيتات المناديب (npm run customers:import-sheets) - the fields that came from the reps' sheets
// error = آخر محاولة كتابة في ERPNext فشلت ليه (فاضي = لسه متجربش / مستني تأكيد) - why the last ERPNext write failed
export type DraftEntry = { id: string; fields: DraftFields; by: string; at: string; mismatch?: Partial<Record<keyof DraftFields, string>>; sheet?: string[]; error?: string };
// من الشيتات: fill = حقل اتملا (عشان لو اتشال ميرجعش)، conflict = مختلف عن ERPNext، missing = مش لاقيينه في ERPNext
// status: "" مستني، taken = خد الشيت، kept = سيب السيستم، new = عميل جديد (بيتعمل في ERPNext على طول)، dismissed = اتشال بالإيد
// From the sheets: fill = a filled field (so a removed one never comes back), conflict = differs from ERPNext,
// missing = not found in ERPNext. status: "" pending, taken, kept, new (in the upload file), dismissed (removed by hand)
export type SheetItem = {
  key: string;
  kind: "fill" | "conflict" | "missing";
  route: string; // id المندوب، "" = عملاء المصنع - the rep id, "" = factory customers
  customerId: string | null;
  field: string | null;
  sheetValue: string;
  erpValue: string;
  data: Record<string, unknown>; // missing: name / mobiles / area / address / governorate / rep / first / last / candidates
  status: "" | "taken" | "kept" | "new" | "dismissed";
  by: string;
  at: string;
};

// 📊 مطابقة الشيت: كل عميل في شيتات المناديب (مش بس الفرق) وهو مين في ERPNext وقت آخر قراية
// Sheet coverage: every customer in the reps' sheets (not only the differences) and who he is in ERPNext at the last read
export type SheetRecordRow = {
  key: string; route: string; customerId: string | null; how: string; name: string; mobiles: string[];
  area: string; address: string; governorate: string; first: string; last: string; rows: number;
};

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS customer_basket (
     customer_id text PRIMARY KEY, route text NOT NULL DEFAULT '', reason text NOT NULL DEFAULT '',
     moved_by text NOT NULL DEFAULT '', moved_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS customer_reviewed (
     customer_id text PRIMARY KEY, reviewed_by text NOT NULL DEFAULT '', reviewed_at timestamptz NOT NULL DEFAULT now())`,
  // تعديلات لسه متسجلتش في ERPNext (بتتكتب على طول، واللي فشل بيفضل هنا ومعاه push_error) - edits not yet written to ERPNext
  `CREATE TABLE IF NOT EXISTS customer_drafts (
     customer_id text PRIMARY KEY, fields jsonb NOT NULL DEFAULT '{}'::jsonb, mismatch jsonb,
     edited_by text NOT NULL DEFAULT '', edited_at timestamptz NOT NULL DEFAULT now())`,
  `ALTER TABLE customer_drafts ADD COLUMN IF NOT EXISTS sheet_fields jsonb`,
  `ALTER TABLE customer_drafts ADD COLUMN IF NOT EXISTS push_error text`,
  // شيتات المناديب (npm run customers:import-sheets) - the reps' sheets
  `CREATE TABLE IF NOT EXISTS customer_sheet_items (
     key text PRIMARY KEY, kind text NOT NULL, route text NOT NULL DEFAULT '', customer_id text, field text,
     sheet_value text NOT NULL DEFAULT '', erp_value text NOT NULL DEFAULT '', data jsonb NOT NULL DEFAULT '{}'::jsonb,
     status text NOT NULL DEFAULT '', decided_by text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now())`,
  // ✓ تمام جوه مجموعة: بيحل المشكلة دي بس للعميل ده (sheet / address / mobile / area / inactive / conflict)
  // ✓ تمام inside a group: solves only that problem for that customer
  `CREATE TABLE IF NOT EXISTS customer_problem_ok (
     customer_id text NOT NULL, problem text NOT NULL, ok_by text NOT NULL DEFAULT '', ok_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (customer_id, problem))`,
  // 📜 سجل المراجعة لكل خط - the review log per route
  `CREATE TABLE IF NOT EXISTS customer_review_log (
     id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), route text NOT NULL DEFAULT '', customer_id text NOT NULL DEFAULT '',
     action text NOT NULL, detail text NOT NULL DEFAULT '', by text NOT NULL DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS customer_review_log_route ON customer_review_log (route, at DESC)`,
  // مندوب اتثبت من الشيت (بعد الرفع): زي customers.repOverrides بالظبط - a rep pinned from the sheet (after the upload)
  `CREATE TABLE IF NOT EXISTS customer_rep_pins (
     customer_id text PRIMARY KEY, rep_id text NOT NULL, pinned_by text NOT NULL DEFAULT '', pinned_at timestamptz NOT NULL DEFAULT now())`,
  // ربط عميل من الشيت بعميل موجود في ERPNext (للمراجعة: "مش لاقيهم" → "هو ده")
  // Linking a sheet customer to an existing ERPNext customer (for review: "not found" → "this is him")
  `CREATE TABLE IF NOT EXISTS customer_sheet_links (
     sheet_key text PRIMARY KEY, customer_id text NOT NULL, linked_by text NOT NULL DEFAULT '', linked_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS customer_sheet_links_customer ON customer_sheet_links (customer_id)`,
  // 🗑️ السلة بتتحسب من الداتا؛ هنا الحاجات اللي بالإيد بس: keep = «↩ استرجاع» للخط، delete = «❌ للحذف»
  // The basket is computed from the data; only the manual marks live here: keep = forced back, delete = to be deleted
  `CREATE TABLE IF NOT EXISTS customer_sheet_records (
     key text PRIMARY KEY, route text NOT NULL DEFAULT '', customer_id text, how text NOT NULL DEFAULT '', name text NOT NULL DEFAULT '',
     mobiles jsonb NOT NULL DEFAULT '[]'::jsonb, area text NOT NULL DEFAULT '', address text NOT NULL DEFAULT '', governorate text NOT NULL DEFAULT '',
     first_day text NOT NULL DEFAULT '', last_day text NOT NULL DEFAULT '', rows int NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now())`,
  // 👥 أسماء متكررة اتأكد إنهم محلات مختلفة (المفتاح = الأكواد مترتبة؛ لو حد جديد انضم بيظهروا تاني)
  // Repeated names confirmed as different shops (key = the sorted ids; a newcomer shows the group again)
  `CREATE TABLE IF NOT EXISTS customer_dup_ok (group_key text PRIMARY KEY, ok_by text NOT NULL DEFAULT '', ok_at timestamptz NOT NULL DEFAULT now())`,
  // 👥 قرار لكل عميل في الأسماء المتكررة: distinct = محل مختلف (بيطلع من المجموعة)، review = محتاج مراجعة، main = ⭐ الأساسي
  // A per-customer decision in repeated names: distinct = another shop (leaves the group), review = not sure yet, main = ⭐ the kept one
  `CREATE TABLE IF NOT EXISTS customer_dup_row (customer_id text PRIMARY KEY, decision text NOT NULL, set_by text NOT NULL DEFAULT '', set_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS customer_basket_state (
     customer_id text PRIMARY KEY, state text NOT NULL, set_by text NOT NULL DEFAULT '', set_at timestamptz NOT NULL DEFAULT now())`,
  `ALTER TABLE customer_basket_state ADD COLUMN IF NOT EXISTS tabs text NOT NULL DEFAULT ''`,
  // 🗑️ محذوف من المندوب: المندوب شاله من قايمته (التطبيق بس — ERPNext مش بيتغير)، وبيظهر في مراجعة الخط لحد ما يتقرر
  // Removed by the rep: gone from his app only (ERPNext untouched); shown in the route's review until decided
  `CREATE TABLE IF NOT EXISTS customer_rep_removed (
     customer_id text PRIMARY KEY, rep_id text NOT NULL, reason text NOT NULL DEFAULT '', removed_by text NOT NULL DEFAULT '',
     removed_at timestamptz NOT NULL DEFAULT now())`,
];
export type RepRemoved = { id: string; rep: string; reason: string; by: string; at: string };
const SHEET_STATUS = new Set(["", "taken", "kept", "new", "dismissed"]);

const iso = (v: unknown) => {
  const d = v instanceof Date ? v : new Date(String(v ?? ""));
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
};
const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const obj = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v ?? undefined);

export function makeStore(query: Query) {
  let ready: Promise<void> | null = null;
  const q: Query = async (sql, params = []) => {
    ready ??= (async () => {
      for (const statement of SCHEMA) await query(statement);
    })().catch((error) => {
      ready = null;
      throw error;
    });
    await ready;
    return query(sql, params);
  };
  // الحقول دي مبقتش "من الشيت" (اتعدّلت أو اتشالت بالإيد) - these fields are no longer "from the sheet" (edited / removed by hand)
  async function dropSheetFields(id: string, keys: string[], by = "") {
    if (keys.length === 0) return;
    await q(
      `UPDATE customer_drafts SET sheet_fields = (SELECT coalesce(jsonb_agg(f), '[]'::jsonb) FROM jsonb_array_elements_text(sheet_fields) f WHERE f <> ALL($2::text[]))
       WHERE customer_id = $1 AND sheet_fields IS NOT NULL`,
      [id, keys]
    );
    await q(
      `UPDATE customer_sheet_items SET status = 'dismissed', decided_by = $3, updated_at = now()
       WHERE kind = 'fill' AND customer_id = $1 AND field = ANY($2::text[]) AND status = ''`,
      [id, keys, by]
    );
  }
  return {
    async list(): Promise<{ basket: BasketEntry[]; reviewed: ReviewEntry[]; acks: AckEntry[]; states: BasketState[]; dupOk: string[]; dupRows: { id: string; decision: string }[] }> {
      const [b, r, a, st, dk, dr] = await Promise.all([
        q(`SELECT customer_id, route, reason, moved_by, moved_at FROM customer_basket ORDER BY moved_at DESC`),
        q(`SELECT customer_id, reviewed_by, reviewed_at FROM customer_reviewed`),
        q(`SELECT customer_id, problem, ok_by, ok_at FROM customer_problem_ok`),
        q(`SELECT customer_id, state, set_by, set_at, tabs FROM customer_basket_state`),
        q(`SELECT group_key FROM customer_dup_ok`),
        q(`SELECT customer_id, decision FROM customer_dup_row`),
      ]);
      return {
        dupRows: dr.map((x) => ({ id: text(x.customer_id), decision: text(x.decision) })),
        dupOk: dk.map((x) => text(x.group_key)),
        states: st
          .filter((x) => x.state === "keep" || x.state === "delete" || x.state === "hold")
          .map((x) => ({
            id: text(x.customer_id), state: x.state as BasketState["state"], by: text(x.set_by), at: iso(x.set_at),
            ...(text(x.tabs) ? { tabs: text(x.tabs).split(",") as BasketState["tabs"] } : {}),
          })),
        acks: a.map((x) => ({ id: text(x.customer_id), problem: text(x.problem), by: text(x.ok_by), at: iso(x.ok_at) })),
        basket: b.map((x) => ({ id: text(x.customer_id), route: text(x.route), reason: text(x.reason), by: text(x.moved_by), at: iso(x.moved_at) })),
        reviewed: r.map((x) => ({ id: text(x.customer_id), by: text(x.reviewed_by), at: iso(x.reviewed_at) })),
      };
    },
    // للسلة (لو موجود: السبب والخط بيتحدثوا) - to the basket (if already there: reason and route update)
    async add(ids: string[], route: string, reason: string, by: string) {
      if (ids.length === 0) return;
      await q(
        `INSERT INTO customer_basket (customer_id, route, reason, moved_by, moved_at)
         SELECT unnest($1::text[]), $2, $3, $4, now()
         ON CONFLICT (customer_id) DO UPDATE SET route = EXCLUDED.route, reason = EXCLUDED.reason,
           moved_by = EXCLUDED.moved_by, moved_at = now()`,
        [ids, route, reason, by]
      );
    },
    // سبب اختياري بعد النقل ("" = شيله) - an optional reason after the move ("" removes it)
    async setReason(id: string, reason: string) {
      await q(`UPDATE customer_basket SET reason = $2 WHERE customer_id = $1`, [id, reason]);
    },
    // 📊 سجلات الشيت: كل قراية جديدة بتبدّلهم كلهم - sheet records: every new read replaces them all
    async replaceSheetRecords(records: SheetRecordRow[]) {
      await q(`DELETE FROM customer_sheet_records`);
      for (let i = 0; i < records.length; i += 300) {
        const chunk = records.slice(i, i + 300).map((r) => ({
          key: r.key, route: r.route, customer_id: r.customerId, how: r.how, name: r.name, mobiles: r.mobiles, area: r.area, address: r.address,
          governorate: r.governorate, first_day: r.first, last_day: r.last, rows: r.rows,
        }));
        await q(
          `INSERT INTO customer_sheet_records (key, route, customer_id, how, name, mobiles, area, address, governorate, first_day, last_day, rows)
           SELECT x.key, x.route, x.customer_id, x.how, x.name, coalesce(x.mobiles, '[]'::jsonb), x.area, x.address, x.governorate, x.first_day, x.last_day, x.rows
           FROM jsonb_to_recordset($1::jsonb) AS x(key text, route text, customer_id text, how text, name text, mobiles jsonb, area text, address text,
             governorate text, first_day text, last_day text, rows int)
           ON CONFLICT (key) DO NOTHING`,
          [JSON.stringify(chunk)]
        );
      }
    },
    // «✓ سيب السيستم» من "📊 مطابقة الشيت": قرار على خانة (بيتسجل زي "مختلف عن الشيت" اتحسم) - a decision on one field
    async keepSystemValue(customerId: string, field: string, sheetValue: string, erpValue: string, route: string, by: string) {
      await q(
        `INSERT INTO customer_sheet_items (key, kind, route, customer_id, field, sheet_value, erp_value, data, status, decided_by, updated_at)
         VALUES ($1, 'conflict', $2, $3, $4, $5, $6, '{}'::jsonb, 'kept', $7, now())
         ON CONFLICT (key) DO UPDATE SET status = 'kept', decided_by = EXCLUDED.decided_by, updated_at = now()`,
        [`conflict:${customerId}:${field}`, route, customerId, field, sheetValue, erpValue, by]
      );
    },
    async sheetRecords(): Promise<SheetRecordRow[]> {
      const rows = await q(`SELECT key, route, customer_id, how, name, mobiles, area, address, governorate, first_day, last_day, rows FROM customer_sheet_records`);
      return rows.map((x) => ({
        key: text(x.key), route: text(x.route), customerId: x.customer_id === null ? null : text(x.customer_id), how: text(x.how), name: text(x.name),
        mobiles: (obj(x.mobiles) ?? []) as string[], area: text(x.area), address: text(x.address), governorate: text(x.governorate),
        first: text(x.first_day), last: text(x.last_day), rows: Number(x.rows ?? 0),
      }));
    },
    // قرار لعميل (أو "" = شيله). main: الأساسي واحد بس في المجموعة - a decision for customers ("" clears); one main per group
    async setDupRow(ids: string[], decision: string, by: string, group: string[] = []) {
      if (ids.length === 0) return;
      if (decision === "main" && group.length) await q(`DELETE FROM customer_dup_row WHERE customer_id = ANY($1::text[]) AND decision = 'main'`, [group]);
      if (!decision) {
        await q(`DELETE FROM customer_dup_row WHERE customer_id = ANY($1::text[])`, [ids]);
        return;
      }
      await q(
        `INSERT INTO customer_dup_row (customer_id, decision, set_by, set_at) SELECT unnest($1::text[]), $2, $3, now()
         ON CONFLICT (customer_id) DO UPDATE SET decision = EXCLUDED.decision, set_by = EXCLUDED.set_by, set_at = now()`,
        [ids, decision, by]
      );
    },
    async dupOk(groupKey: string, by: string, on = true) {
      if (on) await q(`INSERT INTO customer_dup_ok (group_key, ok_by) VALUES ($1, $2) ON CONFLICT (group_key) DO NOTHING`, [groupKey, by]);
      else await q(`DELETE FROM customer_dup_ok WHERE group_key = $1`, [groupKey]);
    },
    // بعد الدمج: كل حاجة عندنا بتاعة المكرر بتروح للأساسي - after a merge: everything of ours for the duplicate goes to the kept one
    async mergedInto(drop: string, keep: string) {
      await q(`UPDATE customer_sheet_links SET customer_id = $2 WHERE customer_id = $1`, [drop, keep]);
      await q(`UPDATE customer_sheet_records SET customer_id = $2 WHERE customer_id = $1`, [drop, keep]);
      for (const t of ["customer_drafts", "customer_basket_state", "customer_rep_pins", "customer_problem_ok", "customer_basket", "customer_reviewed", "customer_dup_row"])
        await q(`DELETE FROM ${t} WHERE customer_id = $1`, [drop]);
    },
    // 🗑️ محذوف من المندوب - removed by the rep
    async repRemoved(): Promise<RepRemoved[]> {
      const rows = await q(`SELECT customer_id, rep_id, reason, removed_by, removed_at FROM customer_rep_removed ORDER BY removed_at DESC`);
      return rows.map((r) => ({ id: String(r.customer_id), rep: String(r.rep_id), reason: String(r.reason ?? ""), by: String(r.removed_by ?? ""), at: iso(r.removed_at) }));
    },
    async repRemove(id: string, rep: string, reason: string, by: string) {
      await q(
        `INSERT INTO customer_rep_removed (customer_id, rep_id, reason, removed_by) VALUES ($1, $2, $3, $4)
         ON CONFLICT (customer_id) DO UPDATE SET rep_id = EXCLUDED.rep_id, reason = EXCLUDED.reason, removed_by = EXCLUDED.removed_by, removed_at = now()`,
        [id, rep, reason, by]
      );
    },
    async repUnremove(ids: string[]) {
      if (ids.length) await q(`DELETE FROM customer_rep_removed WHERE customer_id = ANY($1::text[])`, [ids]);
    },
    // ✏️ العميل اتغير كوده (rename_doc): كل حاجة عندنا بتنتقل للكود الجديد - the customer's ID changed: everything moves to the new ID
    async renamed(from: string, to: string) {
      if (!from || !to || from === to) return;
      // 🆕 طلب «عميل جديد» كمان (الجدول ممكن يكون لسه متعملش) - his new-customer request too (the table may not exist yet)
      await q(`UPDATE ${NEW_CUSTOMERS_TABLE} SET customer_id = $2, name = $2 WHERE customer_id = $1`, [from, to]).catch(() => {});
      for (const t of ["customer_sheet_links", "customer_sheet_records", "customer_sheet_items", "customer_review_log", "customer_rep_removed"])
        await q(`UPDATE ${t} SET customer_id = $2 WHERE customer_id = $1`, [from, to]);
      for (const t of ["customer_drafts", "customer_basket_state", "customer_rep_pins", "customer_basket", "customer_reviewed", "customer_dup_row"])
        await q(`UPDATE ${t} SET customer_id = $2 WHERE customer_id = $1 AND NOT EXISTS (SELECT 1 FROM ${t} x WHERE x.customer_id = $2)`, [from, to]);
      await q(`UPDATE customer_problem_ok p SET customer_id = $2 WHERE customer_id = $1 AND NOT EXISTS (SELECT 1 FROM customer_problem_ok x WHERE x.customer_id = $2 AND x.problem = p.problem)`, [from, to]);
    },
    // «↩ استرجاع» لعميل لسه ناقصه بيانات: بيرجع للمراجعة (hold بالتابات الناقصة) - a restore of an incomplete customer: back to review (held)
    async unkeep(entries: { id: string; tabs: string[] }[]) {
      for (const e of entries)
        await q(`UPDATE customer_basket_state SET state = 'hold', tabs = $2, set_at = now() WHERE customer_id = $1 AND state = 'keep'`, [e.id, e.tabs.join(",")]);
    },
    // «↩ استرجاع» (keep) / «❌ للحذف» (delete) / null = شيل العلامة (يرجع زي ما الداتا بتقول) - null = back to what the data says
    // 🛠️ اللي ناقصه بيانات بيتمسك في المراجعة (hold) لحد «↩ استرجاع»؛ عمره ما بيغطي على keep / delete
    // Customers missing data are held in review until «↩ استرجاع»; never over a keep / delete mark
    async holdMissing(entries: { id: string; tabs: string[] }[]) {
      for (let i = 0; i < entries.length; i += 300) {
        const chunk = entries.slice(i, i + 300).map((e) => ({ customer_id: e.id, tabs: e.tabs.join(",") }));
        await q(
          `INSERT INTO customer_basket_state (customer_id, state, set_by, tabs)
           SELECT x.customer_id, 'hold', 'المراجعة', x.tabs FROM jsonb_to_recordset($1::jsonb) AS x(customer_id text, tabs text)
           ON CONFLICT (customer_id) DO UPDATE SET tabs = (SELECT string_agg(DISTINCT t, ',') FROM unnest(string_to_array(customer_basket_state.tabs || ',' || EXCLUDED.tabs, ',')) t WHERE t <> '')
           WHERE customer_basket_state.state = 'hold'`,
          [JSON.stringify(chunk)]
        );
      }
    },
    async setBasketState(ids: string[], state: BasketState["state"] | null, by: string) {
      if (ids.length === 0) return;
      if (state === null) {
        await q(`DELETE FROM customer_basket_state WHERE customer_id = ANY($1::text[])`, [ids]);
        return;
      }
      await q(
        `INSERT INTO customer_basket_state (customer_id, state, set_by, set_at) SELECT unnest($1::text[]), $2, $3, now()
         ON CONFLICT (customer_id) DO UPDATE SET state = EXCLUDED.state, set_by = EXCLUDED.set_by, set_at = now()`,
        [ids, state, by]
      );
    },
    async restore(ids: string[]) {
      if (ids.length === 0) return;
      await q(`DELETE FROM customer_basket WHERE customer_id = ANY($1::text[])`, [ids]);
    },
    async review(ids: string[], by: string) {
      if (ids.length === 0) return;
      await q(
        `INSERT INTO customer_reviewed (customer_id, reviewed_by, reviewed_at)
         SELECT unnest($1::text[]), $2, now()
         ON CONFLICT (customer_id) DO UPDATE SET reviewed_by = EXCLUDED.reviewed_by, reviewed_at = now()`,
        [ids, by]
      );
    },
    async drafts(): Promise<DraftEntry[]> {
      const rows = await q(`SELECT customer_id, fields, mismatch, sheet_fields, push_error, edited_by, edited_at FROM customer_drafts ORDER BY edited_at DESC`);
      return rows.map((x) => {
        const fields = (obj(x.fields) ?? {}) as DraftFields;
        const sheet = ((obj(x.sheet_fields) ?? []) as string[]).filter((k) => k in fields);
        const error = text(x.push_error);
        return { id: text(x.customer_id), fields, mismatch: obj(x.mismatch) ?? undefined, by: text(x.edited_by), at: iso(x.edited_at), ...(sheet.length ? { sheet } : {}), ...(error ? { error } : {}) };
      });
    },
    // الحقول الجديدة بتتدمج مع القديمة (حقل فاضي = اتشال)، وأي فرق قديم بيتمسح - new fields merge into old ones (empty = removed)
    async setDraft(id: string, fields: DraftFields, by: string) {
      const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => typeof v === "string"));
      // حقل من الشيت واتعدّل بالإيد = بقى تعديلك، والشيت مش هيرجّعه تاني - a sheet field edited by hand becomes yours
      await dropSheetFields(id, Object.keys(clean), by);
      await q(
        `INSERT INTO customer_drafts (customer_id, fields, mismatch, edited_by, edited_at) VALUES ($1, $2::jsonb, NULL, $3, now())
         ON CONFLICT (customer_id) DO UPDATE SET fields = customer_drafts.fields || EXCLUDED.fields, mismatch = NULL, push_error = NULL,
           edited_by = EXCLUDED.edited_by, edited_at = now()`,
        [id, JSON.stringify(clean), by]
      );
      // الحقول اللي اتبعتت فاضية بتتشال، والمسودة الفاضية بتتمسح - fields sent empty are removed; an empty draft is deleted
      await q(
        `UPDATE customer_drafts SET fields = (SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(fields) WHERE value <> '""'::jsonb)
         WHERE customer_id = $1`,
        [id]
      );
      await q(`DELETE FROM customer_drafts WHERE customer_id = $1 AND fields = '{}'::jsonb`, [id]);
    },
    // بعد المراجعة على ERPNext: اللي فضل (ومعاه الفرق) أو مسح - after the ERPNext re-check: what remains (+ the difference) or delete
    async settleDraft(id: string, fields: DraftFields, mismatch: Partial<Record<keyof DraftFields, string>>) {
      if (Object.keys(fields).length === 0) {
        await q(`DELETE FROM customer_drafts WHERE customer_id = $1`, [id]);
        return;
      }
      await q(`UPDATE customer_drafts SET fields = $2::jsonb, mismatch = $3::jsonb WHERE customer_id = $1`, [id, JSON.stringify(fields), JSON.stringify(mismatch)]);
    },
    // بعد الكتابة في ERPNext: الحقول اللي اتكتبت (أو كانت متطابقة) بتتشال، والباقي بيفضل ومعاه سبب الفشل
    // After the ERPNext write: written (or already matching) fields leave; the rest stay with the failure reason
    async finishDraft(id: string, done: string[], error: string) {
      if (done.length > 0) {
        await q(
          `UPDATE customer_drafts SET fields = fields - $2::text[], mismatch = CASE WHEN mismatch IS NULL THEN NULL ELSE mismatch - $2::text[] END,
             sheet_fields = CASE WHEN sheet_fields IS NULL THEN NULL ELSE (SELECT coalesce(jsonb_agg(f), '[]'::jsonb) FROM jsonb_array_elements_text(sheet_fields) f WHERE f <> ALL($2::text[])) END
           WHERE customer_id = $1`,
          [id, done]
        );
      }
      await q(`UPDATE customer_drafts SET push_error = $2 WHERE customer_id = $1`, [id, error || null]);
      await q(`DELETE FROM customer_drafts WHERE customer_id = $1 AND fields = '{}'::jsonb`, [id]);
    },
    async undraft(ids: string[], by = "") {
      if (ids.length === 0) return;
      // اللي جه من الشيت واتشال مش بيرجع لو الأمر اشتغل تاني - sheet fields removed here don't come back on a re-run
      await q(
        `UPDATE customer_sheet_items SET status = 'dismissed', decided_by = $2, updated_at = now()
         WHERE kind = 'fill' AND customer_id = ANY($1::text[]) AND status = ''`,
        [ids, by]
      );
      await q(`DELETE FROM customer_drafts WHERE customer_id = ANY($1::text[])`, [ids]);
    },
    dropSheetFields,
    // ===== شيتات المناديب - the reps' sheets =====
    // حقول من الشيت: بتتحط بس لو الحقل مش متعدّل بالإيد (تعديلك عمره ما بيتمسح). بيرجع الحقول اللي اتحطت
    // Sheet fields: only where you haven't edited the field (your edit is never replaced). Returns the fields written
    async sheetDraft(id: string, fields: DraftFields, by: string): Promise<string[]> {
      const [cur] = await q(`SELECT fields, sheet_fields FROM customer_drafts WHERE customer_id = $1`, [id]);
      const have = (obj(cur?.fields) ?? {}) as Record<string, string>;
      const fromSheet = new Set((obj(cur?.sheet_fields) ?? []) as string[]);
      const put = Object.fromEntries(Object.entries(fields).filter(([k, v]) => v && (!(k in have) || fromSheet.has(k))));
      const keys = Object.keys(put);
      if (keys.length === 0) return [];
      await q(
        `INSERT INTO customer_drafts (customer_id, fields, mismatch, sheet_fields, edited_by, edited_at) VALUES ($1, $2::jsonb, NULL, $3::jsonb, $4, now())
         ON CONFLICT (customer_id) DO UPDATE SET fields = customer_drafts.fields || EXCLUDED.fields,
           sheet_fields = (SELECT jsonb_agg(DISTINCT f) FROM jsonb_array_elements_text(coalesce(customer_drafts.sheet_fields, '[]'::jsonb) || EXCLUDED.sheet_fields) f),
           edited_at = now()`,
        [id, JSON.stringify(put), JSON.stringify(keys), by]
      );
      return keys;
    },
    async sheetItems(): Promise<SheetItem[]> {
      const rows = await q(`SELECT key, kind, route, customer_id, field, sheet_value, erp_value, data, status, decided_by, updated_at FROM customer_sheet_items ORDER BY key`);
      return rows.map((x) => ({
        key: text(x.key),
        kind: text(x.kind) as SheetItem["kind"],
        route: text(x.route),
        customerId: x.customer_id === null ? null : text(x.customer_id),
        field: x.field === null ? null : text(x.field),
        sheetValue: text(x.sheet_value),
        erpValue: text(x.erp_value),
        data: (obj(x.data) ?? {}) as Record<string, unknown>,
        status: text(x.status) as SheetItem["status"],
        by: text(x.decided_by),
        at: iso(x.updated_at),
      }));
    },
    // تشغيل جديد: القيم بتتحدث والقرار (خد الشيت / سيب السيستم / عميل جديد) بيفضل. المختلف / المش لاقيينه اللي مبقاش
    // موجود (اترفع واتطابق، أو اتلاقى) بيتشال. "fill" بيفضل عشان اللي اتشال بالإيد ميرجعش
    // A new run: values update, decisions stay. Conflicts / missing the run no longer produced (uploaded and matching,
    // or found) are removed. "fill" rows stay so what you removed by hand never comes back
    async replaceSheetItems(items: Omit<SheetItem, "status" | "by" | "at">[]) {
      // 300 في المرة (طلب واحد لكل دفعة) - 300 per request
      for (let i = 0; i < items.length; i += 300) {
        const chunk = items.slice(i, i + 300).map((it) => ({
          key: it.key, kind: it.kind, route: it.route, customer_id: it.customerId, field: it.field,
          sheet_value: it.sheetValue, erp_value: it.erpValue, data: it.data,
        }));
        await q(
          `INSERT INTO customer_sheet_items (key, kind, route, customer_id, field, sheet_value, erp_value, data, updated_at)
           SELECT x.key, x.kind, x.route, x.customer_id, x.field, x.sheet_value, x.erp_value, coalesce(x.data, '{}'::jsonb), now()
           FROM jsonb_to_recordset($1::jsonb) AS x(key text, kind text, route text, customer_id text, field text, sheet_value text, erp_value text, data jsonb)
           ON CONFLICT (key) DO UPDATE SET kind = EXCLUDED.kind, route = EXCLUDED.route, customer_id = EXCLUDED.customer_id, field = EXCLUDED.field,
             sheet_value = EXCLUDED.sheet_value, erp_value = EXCLUDED.erp_value, data = EXCLUDED.data`,
          [JSON.stringify(chunk)]
        );
      }
      await q(`DELETE FROM customer_sheet_items WHERE kind <> 'fill' AND NOT (key = ANY($1::text[]))`, [items.map((i) => i.key)]);
    },
    async setSheetStatus(key: string, status: SheetItem["status"], by: string): Promise<SheetItem | null> {
      if (!SHEET_STATUS.has(status)) return null;
      await q(`UPDATE customer_sheet_items SET status = $2, decided_by = $3, updated_at = now() WHERE key = $1`, [key, status, by]);
      return (await this.sheetItems()).find((i) => i.key === key) ?? null;
    },
    async pins(): Promise<Map<string, string>> {
      const rows = await q(`SELECT customer_id, rep_id FROM customer_rep_pins`);
      return new Map(rows.map((x) => [text(x.customer_id), text(x.rep_id)]));
    },
    // + إمتى اتثبت (الفواتير القديمة قبله مش بتعمل "أكتر من مندوب") - + when (older invoices never make "several reps")
    async pinsAt(): Promise<Map<string, { rep: string; at: string }>> {
      const rows = await q(`SELECT customer_id, rep_id, pinned_at FROM customer_rep_pins`);
      return new Map(rows.map((x) => [text(x.customer_id), { rep: text(x.rep_id), at: iso(x.pinned_at) }]));
    },
    async pin(id: string, rep: string, by = "") {
      await q(
        `INSERT INTO customer_rep_pins (customer_id, rep_id, pinned_by) VALUES ($1, $2, $3)
         ON CONFLICT (customer_id) DO UPDATE SET rep_id = EXCLUDED.rep_id, pinned_by = EXCLUDED.pinned_by, pinned_at = now()`,
        [id, rep, by]
      );
    },
    async ack(ids: string[], problem: string, by: string) {
      if (ids.length === 0) return;
      await q(
        `INSERT INTO customer_problem_ok (customer_id, problem, ok_by, ok_at) SELECT unnest($1::text[]), $2, $3, now()
         ON CONFLICT (customer_id, problem) DO UPDATE SET ok_by = EXCLUDED.ok_by, ok_at = now()`,
        [ids, problem, by]
      );
    },
    // ✓ تمام بوقته الأصلي (نقل العلامات القديمة) - ✓ تمام at its original time (migrating the old marks)
    async ackAt(id: string, problem: string, by: string, at: string) {
      await q(
        `INSERT INTO customer_problem_ok (customer_id, problem, ok_by, ok_at) VALUES ($1, $2, $3, $4::timestamptz)
         ON CONFLICT (customer_id, problem) DO NOTHING`,
        [id, problem, by, at || new Date().toISOString()]
      );
    },
    async log(entries: (Omit<LogEntry, "at"> & { at?: string })[]) {
      if (entries.length === 0) return;
      await q(
        `INSERT INTO customer_review_log (at, route, customer_id, action, detail, by)
         SELECT coalesce(x.at, now()), x.route, x.customer_id, x.action, x.detail, x.by
         FROM jsonb_to_recordset($1::jsonb) AS x(at timestamptz, route text, customer_id text, action text, detail text, by text)`,
        [JSON.stringify(entries.map((e) => ({ at: e.at ?? null, route: e.route, customer_id: e.customerId, action: e.action, detail: e.detail, by: e.by })))]
      );
    },
    // route "" = كله - "" = all routes
    async logList(route: string, limit = 1000): Promise<LogEntry[]> {
      const rows = route
        ? await q(`SELECT at, route, customer_id, action, detail, by FROM customer_review_log WHERE route = $1 ORDER BY at DESC, id DESC LIMIT $2`, [route, limit])
        : await q(`SELECT at, route, customer_id, action, detail, by FROM customer_review_log ORDER BY at DESC, id DESC LIMIT $1`, [limit]);
      return rows.map((x) => ({ at: iso(x.at), route: text(x.route), customerId: text(x.customer_id), action: text(x.action), detail: text(x.detail), by: text(x.by) }));
    },
    async logCount(): Promise<number> {
      const [r] = await q(`SELECT count(*)::int AS n FROM customer_review_log`);
      return Number(r?.n ?? 0);
    },
    // من غير problem = كل ✓ تمام بتاعته - without a problem = all his ✓ تمام
    async unack(ids: string[], problem = "") {
      if (ids.length === 0) return;
      if (problem) await q(`DELETE FROM customer_problem_ok WHERE customer_id = ANY($1::text[]) AND problem = $2`, [ids, problem]);
      else await q(`DELETE FROM customer_problem_ok WHERE customer_id = ANY($1::text[])`, [ids]);
    },
    async unreview(ids: string[]) {
      if (ids.length === 0) return;
      await q(`DELETE FROM customer_reviewed WHERE customer_id = ANY($1::text[])`, [ids]);
    },
    // ===== ربط عميل من الشيت بعميل موجود - linking a sheet customer to an existing customer =====
    async sheetLinks(): Promise<Map<string, string>> {
      const rows = await q(`SELECT sheet_key, customer_id FROM customer_sheet_links`);
      return new Map(rows.map((x) => [text(x.sheet_key), text(x.customer_id)]));
    },
    async linkSheetCustomer(sheetKey: string, customerId: string, by: string) {
      await q(
        `INSERT INTO customer_sheet_links (sheet_key, customer_id, linked_by, linked_at) VALUES ($1, $2, $3, now())
         ON CONFLICT (sheet_key) DO UPDATE SET customer_id = EXCLUDED.customer_id, linked_by = EXCLUDED.linked_by, linked_at = now()`,
        [sheetKey, customerId, by]
      );
    },
    async unlinkSheetCustomer(sheetKey: string) {
      await q(`DELETE FROM customer_sheet_links WHERE sheet_key = $1`, [sheetKey]);
    },
  };
}

// ===== كتابة نتيجة شيتات المناديب (السكريبت مباشرة، أو POST /api/customers/import-drafts) =====
// ===== Writing a reps'-sheets run (by the script directly, or via POST /api/customers/import-drafts) =====
// الحقول اللي اتشالت بالإيد (fill + dismissed) مش بترجع، وتعديلاتك عمرها ما بتتمسح (sheetDraft)
// Fields removed by hand (fill + dismissed) don't come back; your own edits are never replaced (sheetDraft)
export type SheetFill = { id: string; fields: DraftFields };
export async function applySheetImport(
  store: ReturnType<typeof makeStore>,
  items: Omit<SheetItem, "status" | "by" | "at">[],
  fills: SheetFill[],
  by: string
): Promise<{ id: string; keys: string[] }[]> {
  const before = await store.sheetItems();
  const dismissed = new Set(before.filter((i) => i.kind === "fill" && i.status === "dismissed").map((i) => i.key));
  await store.replaceSheetItems(items);
  const out: { id: string; keys: string[] }[] = [];
  // 8 عملاء في نفس الوقت (كل واحد صف لوحده) - 8 customers at a time (each is its own row)
  for (let i = 0; i < fills.length; i += 8) {
    const done = await Promise.all(
      fills.slice(i, i + 8).map(async (f) => {
        const want = Object.fromEntries(Object.entries(f.fields).filter(([k]) => !dismissed.has(`fill:${f.id}:${k}`))) as DraftFields;
        return { id: f.id, keys: await store.sheetDraft(f.id, want, by) };
      })
    );
    out.push(...done);
  }
  return out;
}

// ===== الاتصال الحقيقي (Neon) - the real connection (Neon) =====
function envEndingWith(suffix: string): string | undefined {
  const key = Object.keys(process.env).find((k) => k.endsWith(suffix) && process.env[k]);
  return key ? process.env[key] : undefined;
}
export function basketDatabaseUrl(): string | null {
  return (process.env.DATABASE_URL || process.env.POSTGRES_URL || envEndingWith("_DATABASE_URL") || envEndingWith("POSTGRES_URL") || "").trim() || null;
}

let store: ReturnType<typeof makeStore> | null = null;
export function customerStore(): ReturnType<typeof makeStore> | null {
  const url = basketDatabaseUrl();
  if (!url) return null;
  if (!store) {
    const sql = neon(url);
    store = makeStore(async (t, p = []) => (await sql.query(t, p)) as Record<string, unknown>[]);
  }
  return store;
}
