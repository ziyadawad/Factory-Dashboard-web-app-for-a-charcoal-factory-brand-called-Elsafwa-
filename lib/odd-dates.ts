// 📅 المستندات اللي تاريخها غريب في ERPNext (قراية بس) + «التاريخ صح» في Neon. فاتورة واحدة بشهر غلط (30/12 بدل 30/11) سابت 6 باكتات
// وهمية في عربية أسبوعين
// ERPNext documents with an odd date (read only) + "the date is right" in Neon. One invoice with a wrong month left 6 phantom
// packets in a van for two weeks
import { docActors } from "./doc-actor";
import { oddDate, type OddDate } from "./doc-dates";
import { basketDatabaseUrl } from "./customer-store";
import { erpDocUrl, erpPost } from "./erp";
import { neon } from "./neon-db";
import { noCache } from "./no-cache";

export interface OddDoc extends OddDate { doctype: string; name: string; date: string; created: string; by: string; party: string; amount: number | null; url: string | null }
type Row = { name: string; posting_date: string; creation: string; owner: string; amended_from?: string | null; remarks?: string | null; customer_name?: string; party_name?: string; grand_total?: number; paid_amount?: number; from_warehouse?: string };
const list = async (doctype: string, filters: unknown[], fields: string[]) =>
  (await erpPost<{ message: Row[] }>("/api/method/frappe.client.get_list", { doctype, filters, fields, limit_page_length: 0 })).message ?? [];

// الدفعات والقيود القديمة بتتسجل متأخر عادي، فبنّبه على اللي تاريخه لسه مجاش بس - late payments / journals are normal: only future ones are flagged
const KINDS: { doctype: string; old: boolean; fields: string[] }[] = [
  { doctype: "Sales Invoice", old: true, fields: ["customer_name", "grand_total", "amended_from"] },
  { doctype: "Stock Entry", old: true, fields: ["amended_from"] },
  { doctype: "Payment Entry", old: false, fields: ["party_name", "paid_amount", "amended_from"] },
];
const LOOK_BACK_DAYS = 35;
const OK_TABLE = "odd_date_ok";
async function okDb(text: string, params: unknown[]): Promise<Record<string, unknown>[]> {
  const url = basketDatabaseUrl();
  if (!url) return [];
  const sql = neon(url);
  await sql.query(`CREATE TABLE IF NOT EXISTS ${OK_TABLE} (name text PRIMARY KEY, by text NOT NULL, at timestamptz NOT NULL DEFAULT now())`, []);
  return (await sql.query(text, params)) as Record<string, unknown>[];
}
export const dateIsRight = (name: string, by: string) => okDb(`INSERT INTO ${OK_TABLE} (name, by) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING RETURNING name`, [name, by]);

let cache: { at: number; docs: OddDoc[] } | null = null;
export async function oddDocs(): Promise<OddDoc[]> {
  if (!cache || noCache(cache.at) || Date.now() - cache.at > 5 * 60_000) {
    const at = Date.now();
    const since = new Date(at - LOOK_BACK_DAYS * 86_400_000).toISOString().slice(0, 10);
    const found = (
      await Promise.all(
        KINDS.map(async (k) =>
          (await list(k.doctype, [["docstatus", "=", 1], ["creation", ">=", since]], ["name", "posting_date", "creation", "owner", "remarks", ...k.fields])).flatMap((r) => {
            const odd = oddDate(String(r.posting_date), String(r.creation));
            // التعديل (amend) بيفضل بتاريخ الأصل: عادي - an amended copy keeps the original's date: normal
            return odd && (odd.kind === "future" || (k.old && !r.amended_from)) ? [{ k, r, odd }] : [];
          })
        )
      )
    ).flat();
    const by = await docActors(found.map(({ r }) => ({ name: r.name, owner: r.owner, remarks: r.remarks }))).catch(() => new Map<string, string>());
    cache = {
      at,
      docs: found
        .map(({ k, r, odd }) => ({ ...odd, doctype: k.doctype, name: r.name, date: String(r.posting_date).slice(0, 10), created: String(r.creation).slice(0, 16), by: by.get(r.name) ?? r.owner.replace(/@.*/, ""), party: r.customer_name ?? r.party_name ?? "", amount: r.grand_total ?? r.paid_amount ?? null, url: erpDocUrl(k.doctype, r.name) }))
        .sort((a, b) => (a.kind === b.kind ? (a.created < b.created ? 1 : -1) : a.kind === "future" ? -1 : 1)),
    };
  }
  const names = cache.docs.map((d) => d.name);
  const ok = new Set(names.length ? (await okDb(`SELECT name FROM ${OK_TABLE} WHERE name = ANY($1::text[])`, [names])).map((r) => String(r.name)) : []);
  return cache.docs.filter((d) => !ok.has(d.name));
}

// 🗑️ لكارت طلب الحذف: تاريخ الفاتورة، ويوم تسجيلها، ومين سجّلها - for the delete-request card: the invoice's date, when and by whom it was entered
export interface InvoiceOrigin { date: string; created: string; by: string; odd: OddDate | null }
export async function invoiceOrigins(names: string[]): Promise<Map<string, InvoiceOrigin>> {
  if (!names.length) return new Map();
  const rows = await list("Sales Invoice", [["name", "in", names]], ["name", "posting_date", "creation", "owner", "remarks", "amended_from"]);
  const by = await docActors(rows.map((r) => ({ name: r.name, owner: r.owner, remarks: r.remarks }))).catch(() => new Map<string, string>());
  return new Map(
    rows.map((r) => {
      const odd = oddDate(String(r.posting_date), String(r.creation));
      return [r.name, { date: String(r.posting_date).slice(0, 10), created: String(r.creation).slice(0, 16), by: by.get(r.name) ?? r.owner.replace(/@.*/, ""), odd: odd?.kind === "old" && r.amended_from ? null : odd }];
    })
  );
}
