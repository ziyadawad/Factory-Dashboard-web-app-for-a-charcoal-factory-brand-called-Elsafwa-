// بيشغّل سكريبت TypeScript بيستخدم كود lib/ (اللي فيه imports بـ "@/") - runs a TS script that uses lib/ code ("@/" imports)
// node --env-file=.env.local scripts/run-ts.cjs scripts/<file>.ts [args...]
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const jiti = require("jiti")(__filename, { alias: { "@": root }, interopDefault: true, cache: false });
const file = process.argv[2];
if (!file) {
  console.error("usage: node scripts/run-ts.cjs <script.ts> [args...]");
  process.exit(1);
}
process.argv.splice(2, 1);
Promise.resolve(jiti(path.resolve(file)))
  .then((mod) => (typeof mod?.main === "function" ? mod.main() : undefined))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
