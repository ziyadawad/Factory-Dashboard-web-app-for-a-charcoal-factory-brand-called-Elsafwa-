// 👥 بنك الكلمات: حرف عشوائي، وقت، الكل بيكتب، تصويت، نقط. كلمة لوحدها 10، متكررة 5، غلط أو فاضية 0
// The word bank: a random letter, a timer, everyone writes, a vote, scores. A unique word 10, a repeated one 5, wrong or empty 0
import { GameError, WORD_COLUMNS, WORD_ROUNDS, type WordsState } from "./types";

export const WRITE_MS = 75_000;
const COLLECT_MS = 4_000;
const VOTE_MS = 60_000;
const LETTERS = "ابتجحخدرزسشصطعغفقكلمنهوي";
export const plain = (w: string) => w.trim().replace(/[\u064B-\u0652ـ]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/\s+/g, " ");
// «ال» مش بتتحسب: «الأسد» تنفع في الألف وفي حرف الكلمة - "ال" is forgiven
export const fits = (w: string, letter: string) => {
  const p = plain(w);
  return p.length >= 2 && (p.startsWith(letter) || (p.startsWith("ال") && p.length > 3 && p[2] === letter));
};
const here = (s: WordsState) => s.players.filter((p) => !p.left).map((p) => p.id);

export function startRound(s: WordsState, random: () => number, now: number) {
  const free = Array.from(LETTERS).filter((l) => !s.used.includes(l));
  s.letter = free[Math.floor(random() * free.length)];
  s.used += s.letter;
  s.round++;
  s.stage = "write";
  s.endsAt = now + WRITE_MS;
  s.answers = {};
  s.votes = {};
  s.ready = [];
  s.points = {};
  s.note = undefined;
}
export function submit(s: WordsState, me: string, raw: unknown) {
  if (s.stage !== "write" && s.stage !== "collect") throw new GameError("الوقت خلص");
  const list = Array.isArray(raw) ? raw : [];
  s.answers[me] = WORD_COLUMNS.map((_, i) => (typeof list[i] === "string" ? (list[i] as string).replace(/[<>]/g, "").trim().slice(0, 24) : ""));
}
export function stop(s: WordsState, me: string, raw: unknown, now: number) {
  if (s.stage !== "write") return;
  submit(s, me, raw);
  if (s.answers[me].some((w) => !fits(w, s.letter))) {
    delete s.answers[me];
    throw new GameError(`كمّل الخمس خانات بحرف «${s.letter}» الأول`);
  }
  s.stage = "collect";
  s.endsAt = now + COLLECT_MS;
  s.note = `✋ ${s.players.find((p) => p.id === me)?.name} خلّص!`;
}
// الوقت بيمشي بأول طلب ييجي بعده (مفيش حاجة شغالة على السيرفر) - time moves on with the first request after it (nothing runs on the server)
export function tick(s: WordsState, now: number): boolean {
  const all = here(s);
  if (s.stage === "write" && (now >= s.endsAt || all.every((p) => s.answers[p]))) {
    s.stage = "collect";
    s.endsAt = now + COLLECT_MS;
    return true;
  }
  if (s.stage === "collect" && (now >= s.endsAt || all.every((p) => s.answers[p]))) {
    s.stage = "vote";
    s.endsAt = now + VOTE_MS;
    return true;
  }
  if (s.stage === "vote" && (now >= s.endsAt || all.every((p) => s.ready.includes(p)))) {
    score(s);
    return true;
  }
  return false;
}
export function vote(s: WordsState, me: string, player: string, column: number) {
  if (s.stage !== "vote") throw new GameError("التصويت خلص");
  if (player === me || !s.answers[player]?.[column]) throw new GameError("مينفعش");
  const key = `${player}|${column}`;
  const now = s.votes[key] ?? [];
  s.votes[key] = now.includes(me) ? now.filter((x) => x !== me) : [...now, me];
}
// أغلبية الباقيين رفضوها - most of the others rejected it
export const rejected = (s: WordsState, player: string, column: number) => (s.votes[`${player}|${column}`]?.length ?? 0) * 2 > here(s).filter((p) => p !== player).length;
function score(s: WordsState) {
  const ids = here(s);
  const good = (p: string, c: number) => {
    const w = s.answers[p]?.[c] ?? "";
    return fits(w, s.letter) && !rejected(s, p, c) ? plain(w).replace(/^ال(?=...)/, "") : null;
  };
  for (const p of ids) {
    s.points[p] = WORD_COLUMNS.map((_, c) => {
      const w = good(p, c);
      return w === null ? 0 : ids.some((q) => q !== p && good(q, c) === w) ? 5 : 10;
    });
    s.scores[p] = (s.scores[p] ?? 0) + s.points[p].reduce((x, y) => x + y, 0);
  }
  s.stage = "scores";
  if (s.round >= WORD_ROUNDS) {
    s.phase = "over";
    const best = Math.max(...ids.map((p) => s.scores[p]));
    s.winners = ids.filter((p) => s.scores[p] === best);
  }
}
