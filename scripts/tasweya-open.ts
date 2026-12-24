// 🧾 مرة واحدة (وينفع يتعاد): خزن المناديب تبدأ من صفر يوم tasweya.start، والقديم / اللي مش من فاتورة تطبيق ولا تحصيل يتنقل
// للتسوية. من غير --post = معاينة بس (مفيش كتابة). كل قيد بمفتاح ثابت (tsw-open-<rep> / tsw-mv-<doc> / tsw-old-<doc>)
// فالإعادة بتعدّي اللي اتعمل. عمره ما بيلغي / يعدّل / يمسح
// node --env-file=.env.local scripts/run-ts.cjs scripts/tasweya-open.ts [--post]
// One-off (re-runnable): the reps' boxes start from zero on tasweya.start; old money and anything not from an app invoice or
// a collection moves to the تسوية. Without --post = a preview only (no writes). Every JE has a fixed key, so a re-run skips
// what's done. Never cancels / edits / deletes
import { dashboardConfig } from "@/config/dashboard.config";
import { erpBalanceOn, erpCreateTasweyaAccount, erpPost } from "@/lib/erp";
import { logOperation } from "@/lib/ops-log";
import { classify, Gl, MOVED_REMARK, OLD_OUT_REMARK, OPENING_REMARK, postTasweyaJe, tasweyaConfig, tasweyaNote } from "@/lib/rep-tasweya";
import { treasuryAccounts } from "@/lib/rep-treasury";
import { addDays } from "@/lib/cairo-day";

const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const list = async <T,>(b: Record<string, unknown>) => ((await erpPost<{ message: T[] }>("/api/method/frappe.client.get_list", { limit_page_length: 0, ...b })).message ?? []);

export async function main() {
  const post = process.argv.includes("--post");
  const cfg = tasweyaConfig();
  if (!cfg) throw new Error("مفيش repApp.tasweya في الكونفج");
  const { main: mainBox, reps } = await treasuryAccounts();
  const app = dashboardConfig.sales.repApp;
  console.log(post ? "🟠 POST — بيكتب في ERPNext" : "🔍 معاينة بس (من غير --post)");

  // (A) الحسابات - the accounts
  const existing = new Set((await list<{ name: string }>({ doctype: "Account", filters: [["name", "in", Object.values(cfg.accounts)]], fields: ["name"] })).map((a) => a.name));
  for (const r of reps) {
    const acc = cfg.accounts[r.repId];
    if (!acc) throw new Error(`مفيش حساب تسوية لـ ${r.repName}`);
    if (existing.has(acc)) {
      console.log(`✔ موجود: ${acc}`);
      continue;
    }
    const accountName = acc.replace(/ - AC$/, "");
    if (!post) {
      console.log(`➕ هيتعمل: ${acc} (تحت ${cfg.parent})`);
      continue;
    }
    const made = await erpCreateTasweyaAccount(cfg.parent, { doctype: "Account", account_name: accountName, parent_account: cfg.parent, company: app.company, is_group: 0, account_type: "Cash", root_type: "Asset", account_currency: "EGP" });
    if (made !== acc) throw new Error(`الحساب اتعمل باسم ${made} مش ${acc} — صلّح الكونفج`);
    console.log(`➕ اتعمل: ${made}`);
    await logOperation({ actor: "script", actorKind: "user", source: "dashboard", action: "tasweya_open", status: "ok", summary: `حساب جديد: ${made}`, request: { account: made, parent: cfg.parent } });
  }

  const report: Record<string, unknown>[] = [];
  for (const r of reps) {
    if (!r.account) throw new Error(`${r.repName}: ${r.problem}`);
    const box = r.account;
    const tasweya = cfg.accounts[r.repId];
    const lines: string[] = [];
    // (B) الافتتاحي: رصيد الخزنة آخر اليوم اللي قبل البداية (من غير قيود التسوية) - the opening: the box at the end of the day before start (without the تسوية JEs)
    const dayBefore = addDays(cfg.start, -1);
    const tswBefore = await list<{ debit: number; credit: number; remarks: string | null; voucher_no: string }>({
      doctype: "GL Entry",
      filters: [["account", "=", box], ["is_cancelled", "=", 0], ["posting_date", "<=", dayBefore], ["voucher_type", "=", "Journal Entry"], ["remarks", "like", "%للتسوية%"]],
      fields: ["debit", "credit", "remarks", "voucher_no"],
    });
    const opening = r2(num(await erpBalanceOn(box, dayBefore)) - tswBefore.reduce((s, g) => s + num(g.debit) - num(g.credit), 0));
    const plan: { key: string; date: string; toTasweya: number; remark: string; what: string; action: string; doc?: string }[] = [];
    if (Math.abs(opening) > 0.009) plan.push({ key: `tsw-open-${r.repId}`, date: dayBefore, toTasweya: opening, remark: OPENING_REMARK(cfg.start), what: `📦 رصيد افتتاحي آخر ${dayBefore}`, action: "tasweya_open" });

    // (C) من البداية: كل سطر في الخزنة - from start: every box row
    const rows = (await list<Gl>({
      doctype: "GL Entry",
      filters: [["account", "=", box], ["is_cancelled", "=", 0], ["posting_date", ">=", cfg.start]],
      fields: ["voucher_type", "voucher_no", "debit", "credit", "posting_date", "creation", "remarks", "owner"],
      order_by: "posting_date asc, creation asc",
    })).map((g) => ({ ...g, posting_date: String(g.posting_date).slice(0, 10) }));
    const verdicts = await classify(rows, mainBox.account);
    let pool = opening; // الفلوس القديمة اللي لسه في الإيد (الأقدم بيطلع الأول) - old money still held (oldest leaves first)
    for (const g of rows) {
      const v = verdicts.get(g.voucher_no)!;
      const net = r2(num(g.debit) - num(g.credit));
      if (v.stay) {
        if (v.kind === "withdrawal" && net < 0 && pool > 0.009) {
          const old = r2(Math.min(-net, pool));
          pool = r2(pool - old);
          plan.push({ key: `tsw-old-${g.voucher_no}`, date: g.posting_date, toTasweya: -old, remark: OLD_OUT_REMARK(g.voucher_no), what: `⬆️ توريد ${g.voucher_no} (${-net}) — منه ${old} فلوس قديمة`, action: "tasweya_move", doc: g.voucher_no });
        }
        // ↩️ رجوع من التسوية للخزنة: الفلوس القديمة قلّت - a return from the تسوية: less old money held
        if (v.kind === "tasweya" && tasweyaNote(g.remarks)?.kind === "return") pool = r2(pool - net);
        continue;
      }
      pool = r2(pool + v.move);
      plan.push({ key: `tsw-mv-${g.voucher_no}`, date: g.posting_date, toTasweya: v.move, remark: MOVED_REMARK(g.voucher_no), what: `🔀 ${g.voucher_no} ${v.why} (${v.move})`, action: "tasweya_move", doc: g.voucher_no });
    }

    for (const p of plan) {
      if (!post) {
        lines.push(`  ${p.date}  ${p.key}  ${p.toTasweya > 0 ? "خزنة ← تسوية" : "تسوية ← خزنة"} ${Math.abs(p.toTasweya)}  ${p.what}`);
        continue;
      }
      const je = await postTasweyaJe({ key: p.key, treasury: box, tasweya, date: p.date, toTasweya: p.toTasweya, remark: p.remark });
      lines.push(`  ${p.date}  ${je.name}${je.created ? "" : " (موجود)"}  ${p.toTasweya > 0 ? "خزنة ← تسوية" : "تسوية ← خزنة"} ${Math.abs(p.toTasweya)}  ${p.what}`);
      if (je.created)
        await logOperation({
          actor: "script",
          actorKind: "user",
          source: "dashboard",
          action: p.action,
          status: "ok",
          summary: `🧾 ${r.repName}: ${p.what} → ${je.name}`,
          amount: Math.abs(p.toTasweya),
          docs: [{ doctype: "Journal Entry", name: je.name }, ...(p.doc ? [{ doctype: "Payment Entry", name: p.doc }] : [])],
          request: { key: p.key, rep: r.repId, date: p.date, toTasweya: p.toTasweya },
        });
    }
    console.log(`\n=== ${r.repName} — ${box} → ${tasweya}\n  افتتاحي (آخر ${dayBefore}): ${opening}\n${lines.join("\n") || "  (مفيش)"}`);
    report.push({ rep: r.repName, opening, moves: plan.length, oldLeft: pool });
  }
  console.log("\n" + JSON.stringify(report));
}
