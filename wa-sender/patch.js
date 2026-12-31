// 🩹 بيزود سطر واحد في ملفات برنامج الواتساب القديم اللي بتستخدم whatsapp-web.js (بعد نسخة احتياطية)، أو بيشيله بـ --undo
// Adds one line to the old program's files that use whatsapp-web.js (after a backup), or takes it out with --undo.  node patch.js <root> [--undo]
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { pathToFileURL } = require("url");

const root = path.resolve(process.argv[2]);
const undo = process.argv.includes("--undo");
const MARK = "/* elsafwa-invoices */";
const SKIP = /^(node_modules|\.git|\.wwebjs.*|session.*|elsafwa-invoices|elsafwa-backup.*|logs?|media)$/i;
const USES = /(?:require\s*\(\s*|from\s*|import\s*\(?\s*)["'`]whatsapp-web\.js["'`]/;

const files = [];
(function walk(dir, depth) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    if (f.isDirectory()) {
      if (depth && !SKIP.test(f.name)) walk(path.join(dir, f.name), depth - 1);
    } else if (/\.(js|cjs|mjs)$/i.test(f.name) && fs.statSync(path.join(dir, f.name)).size < 3e6) {
      const p = path.join(dir, f.name);
      const text = fs.readFileSync(p, "utf8");
      if (USES.test(text) || text.includes(MARK)) files.push([p, text]);
    }
  }
})(root, 4);

function isModule(p, text) {
  if (/\.mjs$/i.test(p)) return true;
  if (/\.cjs$/i.test(p)) return false;
  for (let d = path.dirname(p); ; d = path.dirname(d)) {
    const pkg = path.join(d, "package.json");
    if (fs.existsSync(pkg)) {
      const type = JSON.parse(fs.readFileSync(pkg, "utf8").replace(/^\uFEFF/, "")).type;
      if (type) return type === "module";
      break;
    }
    if (d === path.dirname(d)) break;
  }
  return /^\s*import\s[^(]*["']/m.test(text) && !/\brequire\s*\(/.test(text);
}

let done = 0;
for (const [p, text] of files) {
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const clean = text.slice(bom.length).split(/(?<=\n)/).filter((l) => !l.includes(MARK)).join("");
  let next = clean;
  if (!undo) {
    // بعد #! و "use strict" (لازم يفضلوا الأول) - after #! and "use strict" (they must stay first)
    const head = (clean.match(/^(?:#![^\n]*\n)?(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use strict["'];?[^\n]*\n/) ?? clean.match(/^(?:#![^\n]*\n)?/))[0];
    const target = path.join(__dirname, "attach.js");
    const line = isModule(p, clean)
      ? `try { (await import(${JSON.stringify(pathToFileURL(target).href)})).default.attach(import.meta.url); } catch {} ${MARK}`
      : `try { require(${JSON.stringify(target)}).attach(__filename); } catch {} ${MARK}`;
    next = head + line + nl + clean.slice(head.length);
  }
  if (bom + next === text) {
    done++;
    continue;
  }
  if (!text.includes(MARK)) {
    const copy = path.join(__dirname, "elsafwa-backup", path.relative(root, p));
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    fs.writeFileSync(copy, text);
  }
  fs.writeFileSync(p, bom + next);
  try {
    if (!undo) execFileSync(process.execPath, ["--check", p], { stdio: "pipe" });
    done++;
    console.log(`    ${undo ? "restored" : "updated"}: ${p}`);
  } catch {
    fs.writeFileSync(p, text); // زي ما كان بالظبط - exactly as it was
    console.log(`    left as it was (could not be changed safely): ${p}`);
  }
}
process.exit(done ? 0 : 4);
