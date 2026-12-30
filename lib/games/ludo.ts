// 🎲 لودو بالقواعد المعروفة: 6 عشان تطلع، 6 = رمية تانية، تالت 6 ورا بعض = الدور راح، الأكل برّه المربعات الآمنة، والوصول بالرقم المظبوط
// Ludo by the usual rules: a 6 to come out, a 6 rolls again, a third 6 in a row loses the turn, captures off the safe squares, an exact roll to finish
import { GameError, type LudoState } from "./types";

export const HOME = 56;
export const SAFE = [0, 8, 13, 21, 26, 34, 39, 47];
export const ringAt = (seat: number, p: number): number | null => (p >= 0 && p <= 50 ? (seat * 13 + p) % 52 : null);
export const movable = (s: LudoState, who = s.turn): number[] =>
  s.dice === null ? [] : s.tokens[who].flatMap((p, i) => ((p < 0 ? s.dice === 6 : p + s.dice! <= HOME) ? [i] : []));
const next = (s: LudoState) => {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const i = (s.turn + k) % n;
    if (!s.players[i].left && !s.tokens[i].every((p) => p === HOME)) {
      s.turn = i;
      break;
    }
  }
  s.dice = null;
  s.sixes = 0;
};
export function startLudo(s: LudoState) {
  s.seats = s.players.length === 2 ? [0, 2] : s.players.map((_, i) => i); // اتنين = قصاد بعض - two sit opposite
  s.tokens = s.players.map(() => [-1, -1, -1, -1]);
  s.dice = null;
  s.last = null;
  s.sixes = 0;
  s.winners = [];
}
export function rollLudo(s: LudoState, random: () => number) {
  if (s.dice !== null) throw new GameError("حرّك قطعة الأول");
  const d = 1 + Math.floor(random() * 6);
  s.last = { by: s.turn, dice: d };
  s.dice = d;
  s.note = undefined;
  s.sixes = d === 6 ? s.sixes + 1 : 0;
  const name = s.players[s.turn].name;
  if (s.sixes === 3) {
    s.note = `تالت 6 ورا بعض — دور ${name} راح`;
    return next(s);
  }
  const can = movable(s);
  if (!can.length) {
    s.note = `${name} رمى ${d} — مفيش حركة`;
    return next(s);
  }
  // حركة واحدة ممكنة (أو كلهم في البيت) = بتتلعب لوحدها - a single possible move (or all at home) plays itself
  if (can.length === 1 || can.every((i) => s.tokens[s.turn][i] === -1)) moveLudo(s, can[0]);
}
export function moveLudo(s: LudoState, token: number) {
  const [me, d] = [s.turn, s.dice];
  if (d === null) throw new GameError("ارمي النرد الأول");
  if (!movable(s).includes(token)) throw new GameError("القطعة دي مش بتتحرك بالرقم ده");
  const from = s.tokens[me][token];
  const to = from < 0 ? 0 : from + d;
  s.tokens[me][token] = to;
  const at = ringAt(s.seats[me], to);
  let ate = 0;
  if (at !== null && !SAFE.includes(at))
    s.tokens.forEach((list, i) => {
      if (i === me || s.players[i].left) return;
      list.forEach((p, k) => {
        if (ringAt(s.seats[i], p) !== at) return;
        list[k] = -1;
        ate++;
        s.note = `💥 ${s.players[me].name} أكل ${s.players[i].name}`;
      });
    });
  if (to === HOME) s.note = `🏠 ${s.players[me].name} وصّل قطعة`;
  if (s.tokens[me].every((p) => p === HOME)) {
    s.winners!.push(s.players[me].id);
    const playing = s.players.filter((p, i) => !p.left && !s.tokens[i].every((x) => x === HOME));
    if (playing.length < 2) {
      s.phase = "over";
      s.dice = null;
      return;
    }
    return next(s);
  }
  // 6 أو أكل أو وصول = رمية تانية - a 6, a capture or an arrival rolls again
  if (d === 6 || ate || to === HOME) s.dice = null;
  else next(s);
}
export const passLudo = next;
