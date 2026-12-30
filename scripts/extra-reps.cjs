// ➕ وقت الـ build على Vercel: المناديب اللي اتضافوا من الداشبورد (control_kv / extra_reps) بيتكتبوا في config/extra-reps.ts. قراية بس.
// قاعدة البيانات مردتش = الـ build بيقف (النسخة الشغالة بتفضل زي ما هي)، عشان مندوب شغال ميختفيش
// During the Vercel build: reps added from the dashboard are written into config/extra-reps.ts. Reads only. No answer from the
// database = the build stops (the running version stays), so a working rep never disappears
const fs = require("fs");
const path = require("path");
const FILE = path.join(__dirname, "..", "config", "extra-reps.ts");
const text = (v, max) => (typeof v === "string" ? v.replace(/[\r\n<>`\\]/g, " ").trim().slice(0, max) : "");
function clean(raw) {
  const seen = new Set(["factory", "ibrahim", "karim", "islam", "mostafa"]);
  return (Array.isArray(raw) ? raw : []).flatMap((r) => {
    const rep = { id: text(r?.id, 20), name: text(r?.name, 60), van: text(r?.van, 60), warehouse: text(r?.warehouse, 120), employee: text(r?.employee, 140), modeOfPayment: text(r?.modeOfPayment, 120), line: Number(r?.line), color: text(r?.color, 9) };
    if (!/^[a-z][a-z0-9]{2,19}$/.test(rep.id) || seen.has(rep.id) || !rep.name || !rep.van || !rep.warehouse || !Number.isInteger(rep.line) || !/^#[0-9A-Fa-f]{6}$/.test(rep.color)) return [];
    seen.add(rep.id);
    return [rep];
  });
}
async function main() {
  if (!process.env.VERCEL && !process.argv.includes("--print")) return console.log("[extra-reps] not on Vercel — skipped");
  const ending = (s) => Object.entries(process.env).find(([k, v]) => k.endsWith(s) && v)?.[1];
  const url = (process.env.DATABASE_URL || process.env.POSTGRES_URL || ending("_DATABASE_URL") || ending("POSTGRES_URL") || "").trim();
  if (!url) return console.log("[extra-reps] no database — none");
  const { neon } = require("@neondatabase/serverless");
  const sql = neon(url);
  for (let i = 0; ; i++) {
    try {
      const has = (await sql.query("SELECT to_regclass('control_kv') AS t"))[0]?.t;
      const reps = clean(has ? (await sql.query("SELECT value FROM control_kv WHERE key = 'extra_reps'"))[0]?.value : []);
      if (process.argv.includes("--print")) return console.log("[extra-reps]", reps.length, "rep(s):", reps.map((r) => r.id).join(", "));
      const file = fs.readFileSync(FILE, "utf8").replace(/export const EXTRA_REPS: ExtraRep\[\] = .*;/, () => `export const EXTRA_REPS: ExtraRep[] = ${JSON.stringify(reps)};`);
      fs.writeFileSync(FILE, file);
      return console.log("[extra-reps]", reps.length, "rep(s):", reps.map((r) => r.id).join(", "));
    } catch (e) {
      if (i >= 5) throw e;
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
}
main().catch((e) => {
  console.error("[extra-reps] the database did not answer, stopping the build:", e instanceof Error ? e.message : e);
  process.exit(1);
});
