// 👤 «سجّلها» لأي مستند ERPNext: يوزر الداشبورد = «Dashboard · aya»، يوزر المناديب = «Sales App · المندوب»، الأوبريتر =
// «Operator · …»، وأي يوزر ERPNext تاني = اسمه الكامل. اليوزر من: ختم الملاحظة «[aya]» (من دلوقتي) ← سجلاتنا في Neon (تأكيد
// المحافظ / التوريد / الصرف) ← أول عملية ناجحة في سجل العمليات فيها المستند ← ملاحظات قديمة («— aya» / «(ziyad)») ← «؟».
// قراية بس. "Recorded by" for any ERPNext document: the dashboard user = «Dashboard · aya», the reps' user = «Sales App ·
// <rep>», the operator = «Operator · …», any other ERPNext user = their full name. The username comes from: the remark
// stamp «[aya]» (from now on) ← our Neon records (wallet confirmations / deposits / expenses) ← the first successful operation
// in the operations log naming the document ← old remark endings («— aya» / «(ziyad)») ← «؟». Read only
import { neon } from "./neon-db";
import { basketDatabaseUrl } from "./customer-store";
import { actorInRemark } from "./actor-context";
import { fullNames } from "./account-details";
import { erpPost } from "./erp";

export type DocRow = { name: string; owner: string; remarks?: string | null; rep?: string | null };
type Who = { user: string; kind: string };

const DASH = /^dashboard@/i;
const SALES = /^sales@/i;
const clean = (s: string) => s.replace(/^مندوب\s+/, "").trim();

// ملاحظات قديمة قبل الختم - old remark endings (before the stamp)
function legacyUser(remarks: string): string | null {
  const first = remarks.split("\n")[0];
  return / - \[([A-Za-z][\w.]{1,30})\]/.exec(first)?.[1] ?? /— ([A-Za-z][\w.]{1,30})\s*$/.exec(first)?.[1] ?? /\(([A-Za-z][\w.]{1,30})\)\s*(?:—|$)/.exec(first)?.[1] ?? /بواسطة ([A-Za-z][\w.]{1,30})/.exec(first)?.[1] ?? null;
}
// المندوب من ملاحظة تطبيق المناديب («تطبيق المناديب — اسلام عوض (سوزوكي 3)») - the rep from a rep-app remark
const repInRemark = (remarks: string) => /تطبيق المناديب — ([^(\n—]+?)\s*(?:\(|—|$)/.exec(remarks)?.[1]?.trim() ?? null;

// سجلاتنا: المستند ← مين عمله (Neon) - our records: document → who made it (Neon)
async function fromOurLogs(names: string[]): Promise<Map<string, Who>> {
  const out = new Map<string, Who>();
  const url = basketDatabaseUrl();
  if (!url || !names.length) return out;
  const sql = neon(url);
  const q = async (text: string): Promise<Record<string, unknown>[]> => {
    try {
      return (await sql.query(text, [names])) as Record<string, unknown>[];
    } catch {
      return []; // جدول مش موجود لسه - a table not created yet
    }
  };
  const [wallet, settle, expense, ops] = await Promise.all([
    q(`SELECT transfer_pe AS name, confirmed_by AS who FROM wallet_confirmations WHERE transfer_pe = ANY($1::text[])`),
    q(`SELECT pe AS name, COALESCE(NULLIF(created_by, ''), decided_by) AS who FROM rep_treasury_settlements WHERE pe = ANY($1::text[])`),
    q(`SELECT je AS name, down_by AS who FROM rep_expenses WHERE je = ANY($1::text[]) AND down_by IS NOT NULL`),
    q(`SELECT DISTINCT ON (d->>'name') d->>'name' AS name, actor AS who, actor_kind AS kind
         FROM ops_log, jsonb_array_elements(docs) d
        WHERE at >= '2026-12-20' AND d->>'name' = ANY($1::text[]) AND status = 'ok' AND method <> 'GET'
        ORDER BY d->>'name', at ASC`),
  ]);
  for (const rows of [wallet, settle, expense]) for (const r of rows) if (r.name && r.who && !out.has(String(r.name))) out.set(String(r.name), { user: String(r.who), kind: "user" });
  for (const r of ops) if (r.name && r.who && !out.has(String(r.name))) out.set(String(r.name), { user: String(r.who), kind: String(r.kind ?? "user") });
  return out;
}

async function repByBox(pes: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!pes.length) return out;
  const { treasuryAccounts } = await import("./rep-treasury");
  const { reps } = await treasuryAccounts();
  const byAcc = new Map(reps.filter((r) => r.account).map((r) => [r.account!, r.repName]));
  const rows = (await erpPost<{ message: { name: string; paid_to: string }[] }>("/api/method/frappe.client.get_list", { doctype: "Payment Entry", filters: [["name", "in", pes]], fields: ["name", "paid_to"], limit_page_length: 0 })).message ?? [];
  for (const r of rows) if (byAcc.has(r.paid_to)) out.set(r.name, byAcc.get(r.paid_to)!);
  return out;
}

const labelOf = (who: Who | null, repFallback: string | null): string => {
  if (!who) return "Dashboard · ؟";
  if (who.kind === "rep") return `Sales App · ${clean(who.user)}`;
  if (who.kind === "operator") return who.user && who.user !== "الأوبريتر" ? `Operator · ${who.user}` : "Operator";
  if (who.kind === "script") return "Dashboard · script";
  if (who.kind === "share") return `Dashboard · لينك ${who.user.replace(/^share:/, "")}`;
  return `Dashboard · ${who.user || repFallback || "؟"}`;
};

// 🗂️ كاش: اللي سجّل مستند عمره ما بيتغير — المعروف بيفضل، و«؟» بيتعاد بعد 10 دقايق (Neon مايتسألش كل مرة)
// A cache: who recorded a document never changes — known ones stay, «؟» is retried after 10 minutes (Neon is not asked each time)
const memo = new Map<string, { label: string; at: number }>();
const UNKNOWN_TTL = 10 * 60_000;
const memoKey = (r: DocRow) => `${r.name}|${r.owner}|${r.rep ?? ""}`;

// 🏷️ المستندات ← «سجّلها» - documents → "recorded by"
export async function docActors(rows: DocRow[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const uniq = new Map(rows.filter((r) => r.name).map((r) => [r.name, r]));
  const todo: DocRow[] = [];
  for (const r of Array.from(uniq.values())) {
    const hit = memo.get(memoKey(r));
    if (hit && (!hit.label.endsWith("؟") || Date.now() - hit.at < UNKNOWN_TTL) && !actorInRemark(r.remarks)) out.set(r.name, hit.label);
    else todo.push(r);
  }
  if (!todo.length) return out;
  const fresh = await resolve(todo);
  for (const r of todo) {
    const label = fresh.get(r.name);
    if (!label) continue;
    out.set(r.name, label);
    if (memo.size > 50_000) memo.clear();
    memo.set(memoKey(r), { label, at: Date.now() });
  }
  return out;
}

async function resolve(all: DocRow[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const appDocs = all.filter((r) => DASH.test(r.owner) || SALES.test(r.owner));
  // دفعة من تطبيق المناديب من غير اسم المندوب: من الخزنة اللي دخلت فيها - a rep-app payment without the rep: from the box it went into
  const salesPes = all.filter((r) => SALES.test(r.owner) && !r.rep && !repInRemark(String(r.remarks ?? "")) && /^ACC-PAY-/.test(r.name)).map((r) => r.name);
  const [logs, boxRep, names] = await Promise.all([
    fromOurLogs(appDocs.filter((r) => !actorInRemark(r.remarks)).map((r) => r.name)).catch(() => new Map<string, Who>()),
    repByBox(salesPes).catch(() => new Map<string, string>()),
    fullNames(Array.from(new Set(all.filter((r) => !DASH.test(r.owner) && !SALES.test(r.owner)).map((r) => r.owner).filter(Boolean)))).catch(() => new Map<string, string>()),
  ]);
  for (const r of all) {
    const remarks = String(r.remarks ?? "");
    if (SALES.test(r.owner)) {
      const rep = r.rep ?? repInRemark(remarks) ?? boxRep.get(r.name) ?? (logs.get(r.name)?.kind === "rep" ? logs.get(r.name)!.user : null);
      out.set(r.name, rep ? `Sales App · ${clean(rep)}` : "Sales App");
      continue;
    }
    if (DASH.test(r.owner)) {
      const stamped = actorInRemark(remarks);
      if (stamped) {
        out.set(r.name, stamped === "script" ? "Dashboard · script" : `Dashboard · ${stamped}`);
        continue;
      }
      const logged = logs.get(r.name) ?? null;
      // 🧾 قيود التسوية اللي مش في السجل اتعملت من سكريبت التسوية - تسوية JEs missing from the log came from the تسوية script
      if (!logged && /للتسوية|على التسوية/.test(remarks)) {
        out.set(r.name, "Dashboard · script");
        continue;
      }
      const legacy = logged ? null : legacyUser(remarks);
      out.set(r.name, labelOf(logged ?? (legacy ? { user: legacy, kind: "user" } : null), null));
      continue;
    }
    out.set(r.name, names.get(r.owner) ?? r.owner.replace(/@.*/, ""));
  }
  return out;
}
