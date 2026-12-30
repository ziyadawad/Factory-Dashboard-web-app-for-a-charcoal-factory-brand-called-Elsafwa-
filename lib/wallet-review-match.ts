// 🔍 مطابقة سطور الإكسل بحركات المحفظة: نفس الاتجاه، ±2 يوم. الأول سطر بسطر، وبعده المتجمّع (سطر إكسل = كذا حركة، أو العكس)،
// واللي اسمه راكب قبل اللي مش باين. مفيش أي قراية ولا كتابة هنا
// Matching Excel lines to wallet movements: same direction, ±2 days. One to one first, then groups (one Excel line = several
// movements, or the opposite); a matching name goes before an unknown one. Pure: no reads or writes here
import type { ExcelLine, MatchRow, SystemLine } from "./wallet-review-types";

export const WINDOW_DAYS = 2;
const MAX_REP_GROUP = 15; // نفس المندوب: يوم كامل ممكن يبقى سطر واحد - same rep: a whole day may be one line
const MAX_GROUP = 6;
const cents = (n: number) => Math.round(n * 100);
const dayNo = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
export const plain = (s: string) =>
  s.replace(/[\u0640\u064B-\u0652]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/\s+/g, " ").trim();
const COMMON = new Set(["وارد", "المندوب", "حساب", "مشتريات", "تحويل", "مصاريف", "المكنه", "ماكينه", "سلفه", "شراء", "فوري", "الفوري", "كاش", "خشب", "للدوار", "الخزنه", "للخزينه", "مصنع", "باقي", "طلبات"].map(plain));
const words = (s: string) => plain(s).split(/[^\u0621-\u064A0-9]+/).filter((w) => w.length >= 4 && !COMMON.has(w));

export interface MatchOutput { matched: MatchRow[]; excelOnly: ExcelLine[]; systemOnly: SystemLine[] }
export function matchLines(excel: ExcelLine[], system: SystemLine[], repNames: string[], from: string, to: string): MatchOutput {
  const reps = repNames.map(plain);
  const repIn = (s: string) => reps.find((r) => plain(s).includes(r)) ?? null;
  const E = excel.map((line) => ({ line, rep: repIn(line.text), retail: /قطاعي/.test(plain(line.text)), words: words(line.text), day: dayNo(line.date), cents: cents(line.amount), used: false }));
  const S = system.map((line) => ({ line, rep: line.rep ? plain(line.rep) : null, retail: /قطاعي/.test(plain(line.text)), words: words(line.text), day: dayNo(line.date), cents: cents(line.amount), used: false }));
  type EN = (typeof E)[number];
  type SN = (typeof S)[number];
  // 0 = الاسم راكب، 1 = مش باين، 2 = مندوب تاني - 0 = the name fits, 1 = unknown, 2 = somebody else
  const score = (e: EN, s: SN): 0 | 1 | 2 => {
    if (e.retail || s.retail) return e.retail && s.retail ? 0 : e.rep || s.rep ? 2 : 1;
    if (e.rep && s.rep) return e.rep === s.rep ? 0 : 2;
    return e.words.some((w) => s.words.includes(w)) ? 0 : 1;
  };
  const inside = (d: string) => d >= from && d <= to;
  const matched: MatchRow[] = [];
  const take = (es: EN[], ss: SN[]) => {
    for (const x of [...es, ...ss]) x.used = true;
    const row: MatchRow = { excel: es.map((e) => e.line), system: ss.map((s) => s.line), kind: es.length > 1 ? "excelGroup" : ss.length > 1 ? "systemGroup" : "single" };
    const flags = [...row.excel, ...row.system].map((l) => inside(l.date));
    if (!flags.includes(true)) return; // كلها برّه الفترة - entirely outside the period
    if (flags.includes(false)) row.edge = true;
    if (es.some((e) => ss.some((s) => score(e, s) === 2))) row.rep = true;
    matched.push(row);
  };

  const singles = (level: number, spare: boolean) => {
    for (let gap = 0; gap <= WINDOW_DAYS; gap++)
      for (const e of E) {
        if (e.used) continue;
        const s = S.find((x) => !x.used && !!x.line.spare === spare && x.line.dir === e.line.dir && x.cents === e.cents && Math.abs(x.day - e.day) === gap && score(e, x) === level);
        if (s) take([e], [s]);
      }
  };
  // أقل مجموعة بتجمّع المبلغ بالظبط (الأقرب في اليوم، وبعده الأقل عدد) - the closest set adding up exactly (nearest days, then fewest lines)
  const subset = <T extends { cents: number; day: number }>(target: { cents: number; day: number }, pool: T[], max: number): T[] | null => {
    let best = new Map<number, { cost: number; list: T[] }>([[0, { cost: 0, list: [] }]]);
    for (const x of pool) {
      const next = new Map(best);
      for (const [sum, had] of Array.from(best)) {
        const total = sum + x.cents;
        if (total > target.cents || had.list.length >= max) continue;
        const cost = had.cost + 1 + 20 * Math.abs(x.day - target.day);
        const old = next.get(total);
        if (!old || cost < old.cost) next.set(total, { cost, list: [...had.list, x] });
      }
      best = next;
    }
    const hit = best.get(target.cents);
    return hit && hit.list.length > 1 ? hit.list : null;
  };
  const groups = (level: number) => {
    const max = level === 0 ? MAX_REP_GROUP : MAX_GROUP;
    for (let gap = 0; gap <= WINDOW_DAYS; gap++) {
      for (const e of [...E].sort((a, b) => b.cents - a.cents)) {
        if (e.used) continue;
        const pool = S.filter((s) => !s.used && !s.line.spare && s.line.dir === e.line.dir && s.cents < e.cents && Math.abs(s.day - e.day) <= gap && score(e, s) <= level);
        const hit = subset(e, pool, max);
        if (hit) take([e], hit);
      }
      for (const s of [...S].sort((a, b) => b.cents - a.cents)) {
        if (s.used || s.line.spare) continue;
        const pool = E.filter((e) => !e.used && e.line.dir === s.line.dir && e.cents < s.cents && Math.abs(s.day - e.day) <= gap && score(e, s) <= level);
        const hit = subset(s, pool, max);
        if (hit) take(hit, [s]);
      }
    }
  };
  // يوم المندوب كله الأول (سطر الإكسل بيتكتب كده)، وإلا مبالغ من يومين كانت بتتخلط وتسيب سطر سليم من غير مطابقة
  // A rep's whole day first (that is how an Excel line is written); otherwise two days got mixed and a good line was left unmatched
  const wholeDays = () => {
    for (let gap = 0; gap <= WINDOW_DAYS; gap++)
      for (const e of E) {
        if (e.used || (!e.rep && !e.retail)) continue;
        for (const day of gap ? [e.day - gap, e.day + gap] : [e.day]) {
          const all = S.filter((s) => !s.used && !s.line.spare && s.line.dir === e.line.dir && s.day === day && score(e, s) === 0);
          if (all.length < 2 || all.reduce((t, s) => t + s.cents, 0) !== e.cents) continue;
          take([e], all);
          break;
        }
      }
  };
  wholeDays();
  singles(0, false);
  groups(0);
  singles(1, false);
  groups(1);
  singles(2, false);
  singles(0, true);
  singles(1, true);

  // 🔎 اللي فاضل وشبه بعض (نفس الاسم، وفرق صغير): غالبًا رقم اتكتب غلط - leftovers that look alike (same name, a small gap): likely a typo
  for (const e of E) {
    if (e.used) continue;
    const near = S.filter((s) => !s.used && !s.line.hint && s.line.dir === e.line.dir && Math.abs(s.day - e.day) <= WINDOW_DAYS && score(e, s) === 0 && Math.abs(s.cents - e.cents) <= e.cents * 0.1)
      .sort((a, b) => Math.abs(a.cents - e.cents) - Math.abs(b.cents - e.cents))[0];
    if (!near) continue;
    const gap = (Math.abs(near.cents - e.cents) / 100).toLocaleString("en-US");
    e.line = { ...e.line, hint: `شبه ${near.line.voucher} في السيستم (${near.line.amount.toLocaleString("en-US")}) — فرق ${gap}` };
    near.line = { ...near.line, hint: `شبه سطر الإكسل ${e.line.sheet} صف ${e.line.row} (${e.line.amount.toLocaleString("en-US")}) — فرق ${gap}` };
  }

  const byDate = <T extends { date: string }>(a: T, b: T) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  return {
    matched: matched.sort((a, b) => byDate((a.excel[0]), (b.excel[0]))),
    excelOnly: E.filter((e) => !e.used && inside(e.line.date)).map((e) => e.line).sort(byDate),
    systemOnly: S.filter((s) => !s.used && inside(s.line.date)).map((s) => s.line).sort(byDate),
  };
}
