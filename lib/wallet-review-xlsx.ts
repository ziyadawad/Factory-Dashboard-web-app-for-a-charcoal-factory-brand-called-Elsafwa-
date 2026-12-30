// 📄 قراية إكسل الخزنة في الذاكرة بس (مبيتخزنش): وارد | منصرف | بيان | الرصيد | التاريخ. التواريخ مخلوطة: نص "13/12"، أو تاريخ
// إكسل باليوم والشهر مقلوبين (2026-12-11 = 12/11). فبنمشي من آخر سطر لفوق وكل سطر بياخد أقرب تاريخ للي بعده
// Reading a cash workbook in memory only (never stored): in | out | note | balance | date. Dates are mixed: text "13/12", or
// Excel dates with day and month swapped (2026-12-11 = 12/11). So we walk up from the last line; each takes the date nearest the next one
import ExcelJS from "exceljs";
import { plain } from "./wallet-review-match";
import type { Dir, ExcelLine, SheetInfo } from "./wallet-review-types";

export interface ParsedSheet extends SheetInfo { opening: number; list: ExcelLine[]; warnings: string[] }
const r2 = (n: number) => Math.round(n * 100) / 100;

// قيمة الخلية (معادلة = نتيجتها، والنتيجة صفر بتيجي فاضية) - a cell's value (a formula = its result; a zero result comes back empty)
function valueOf(cell: ExcelJS.Cell): unknown {
  const v = cell.value;
  if (v && typeof v === "object" && !(v instanceof Date)) {
    if ("formula" in v || "sharedFormula" in v) return (v as { result?: unknown }).result ?? 0;
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    if ("text" in v) return (v as { text: unknown }).text;
    return null;
  }
  return v;
}
function numberOf(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[,٬\s]/g, "");
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}
const real = (y: number, m: number, d: number): number | null => {
  const t = Date.UTC(y, m - 1, d);
  const x = new Date(t);
  return x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? t : null;
};
// كل التواريخ اللي الخلية ممكن تقصدها، والأقرب لليوم اللي بعدها يكسب - every date the cell may mean; the nearest to the next line wins
function nearestDate(v: unknown, next: number): number | null {
  let pairs: [number, number][] = [];
  if (v instanceof Date) pairs = [[v.getUTCMonth() + 1, v.getUTCDate()], [v.getUTCDate(), v.getUTCMonth() + 1]]; // [يوم، شهر] مقلوب الأول - [day, month], swapped first
  else if (typeof v === "string") {
    const m = /^\s*(\d{1,2})\s*[/\-.\\]\s*(\d{1,2})/.exec(v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))));
    if (m) pairs = [[Number(m[1]), Number(m[2])]];
  }
  const year = new Date(next).getUTCFullYear();
  let best: number | null = null;
  for (const [d, m] of pairs)
    for (const y of [year - 1, year, year + 1]) {
      const t = real(y, m, d);
      if (t !== null && (best === null || Math.abs(t - next) < Math.abs(best - next))) best = t;
    }
  return best;
}

export async function parseWorkbook(data: ArrayBuffer, today: string): Promise<ParsedSheet[]> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(data);
  const out: ParsedSheet[] = [];
  for (const sheet of book.worksheets) {
    // سطر العناوين - the header row
    const col: Record<"in" | "out" | "text" | "balance" | "date", number> = { in: 0, out: 0, text: 0, balance: 0, date: 0 };
    let head = 0;
    for (let r = 1; r <= Math.min(sheet.rowCount, 12) && !head; r++) {
      sheet.getRow(r).eachCell((cell, c) => {
        const t = plain(String(valueOf(cell) ?? ""));
        if (t === "وارد") col.in = c;
        else if (t === "منصرف" || t === "صادر") col.out = c;
        else if (/^بي+ان$/.test(t)) col.text = c;
        else if (t === "الرصيد") col.balance = c;
        else if (t === "التاريخ") col.date = c;
      });
      if (col.in && col.out && col.date) head = r;
    }
    if (!head) continue;
    const name = sheet.name.trim();
    const warnings: string[] = [];
    let opening = 0;
    const raw: { row: number; dir: Dir; amount: number; text: string; date: unknown }[] = [];
    let running = 0;
    let wrong = 0;
    for (let r = head + 1; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const text = col.text ? String(valueOf(row.getCell(col.text)) ?? "").trim() : "";
      const balance = col.balance ? numberOf(valueOf(row.getCell(col.balance))) : null;
      // «رصيد اول» = رصيد البداية من عمود الرصيد بس، واللي في الوارد مش بيتحسب - the opening row: its balance column only, never its وارد
      if (/رصيد اول/.test(plain(text)) && !raw.length) {
        opening = running = balance ?? 0;
        continue;
      }
      const date = valueOf(row.getCell(col.date));
      const amounts: [Dir, number | null][] = [["in", numberOf(valueOf(row.getCell(col.in)))], ["out", numberOf(valueOf(row.getCell(col.out)))]];
      let any = false;
      for (const [dir, n] of amounts) {
        if (!n) continue;
        const real2: Dir = n > 0 ? dir : dir === "in" ? "out" : "in";
        raw.push({ row: r, dir: real2, amount: r2(Math.abs(n)), text, date });
        running = r2(running + (real2 === "in" ? 1 : -1) * Math.abs(n));
        any = true;
      }
      if (any && balance !== null && Math.abs(balance - running) > 0.01 && !wrong) wrong = r;
    }
    if (wrong) warnings.push(`شيت «${name}»: عمود الرصيد مش راكب على المجموع من صف ${wrong}`);
    // التواريخ من تحت لفوق - the dates, bottom up
    let next = Date.parse(`${today}T00:00:00Z`);
    const dates = new Array<string>(raw.length);
    let missing = 0;
    for (let i = raw.length - 1; i >= 0; i--) {
      const t = nearestDate(raw[i].date, next);
      if (t === null) missing++;
      else next = t;
      dates[i] = new Date(next).toISOString().slice(0, 10);
    }
    if (missing) warnings.push(`شيت «${name}»: ${missing} سطر من غير تاريخ (خدوا تاريخ السطر اللي بعدهم)`);
    const seen = new Map<string, number>();
    const list = raw.map((l, i): ExcelLine => {
      const base = `${name}|${dates[i]}|${l.dir}|${l.amount}|${plain(l.text)}`;
      const nth = (seen.get(base) ?? 0) + 1;
      seen.set(base, nth);
      return { key: `x:${base}|${nth}`, sheet: name, row: l.row, date: dates[i], dir: l.dir, amount: l.amount, text: l.text };
    });
    const days = [...dates].sort();
    out.push({ name, opening, list, warnings, lines: list.length, from: days[0] ?? null, to: days[days.length - 1] ?? null, closing: running });
  }
  return out;
}
