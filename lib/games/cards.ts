// 🃏 كوتشينة واحدة (52): الموزع بيوزّع وبعدين بيختار: بصرة / كومي / شايب
// One deck (52): the dealer deals, then picks: Basra / Komi / Shayeb
import { GameError, type CardGame, type CardsState } from "./types";

export const rankOf = (c: number) => (c % 13) + 1; // 1 = آس، 11 ولد، 12 بنت، 13 شايب - ace, jack, queen, king
export const suitOf = (c: number) => Math.floor(c / 13); // 0♠ 1♥ 2♦ 3♣
export const KOMI = 2 * 13 + 6; // 7♦
export const TARGET = 101;
const JACK = 11;
const number = (c: number) => rankOf(c) <= 10;
export function shuffle<T>(list: T[], random: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const active = (s: CardsState) => s.players.map((p, i) => (p.left ? -1 : i)).filter((i) => i >= 0);

export function readyDeck(s: CardsState, random: () => number) {
  const n = s.players.length;
  s.deck = shuffle(Array.from({ length: 52 }, (_, i) => i), random);
  s.hands = s.players.map(() => []);
  s.table = [];
  s.won = Array(n).fill(0);
  s.basras = Array(n).fill(0);
  s.komi = -1;
  s.lastTaker = -1;
  s.lastPlay = null;
  s.between = false;
}
// توزيع 4 لكل واحد (وش الكارت تحت لحد ما اللعبة تتختار) - four each (face down until the game is picked)
export function deal(s: CardsState, random: () => number) {
  readyDeck(s, random);
  for (const i of active(s)) s.hands[i] = s.deck.splice(0, 4);
  s.dealt = true;
}
export function pick(s: CardsState, game: CardGame, random: () => number) {
  s.game = game;
  s.scores = s.players.map(() => 0);
  s.hand = 0;
  s.winners = [];
  s.note = undefined;
  startHand(s, random, true);
}
function startHand(s: CardsState, random: () => number, kept = false) {
  if (!kept) deal(s, random);
  s.hand++;
  s.round = undefined;
  s.turn = after(s, s.dealer);
  if (s.game === "shayeb") {
    // الـ 3 شيّاب التانيين برّه، والباقي كله بيتوزع، والأزواج بتترمي - the other three kings are out, everything is dealt, pairs are thrown
    const all = shuffle([...s.deck, ...s.hands.flat()], random).filter((c) => rankOf(c) !== 13 || c === 12);
    const who = active(s);
    s.hands = s.players.map(() => []);
    all.forEach((c, k) => s.hands[who[k % who.length]].push(c));
    s.hands = s.hands.map((h) => shuffle(dropPairs(h), random));
    s.deck = [];
    s.winners = [];
    settleShayeb(s);
    return;
  }
  // 4 على الأرض، من غير ولد ولا 7♦ - four on the table, no jack and no 7♦
  const special = (c: number) => rankOf(c) === JACK || c === KOMI;
  while (s.table.length < 4) {
    const at = s.deck.findIndex((c) => !special(c));
    s.table.push(...s.deck.splice(at, 1));
  }
}
const after = (s: CardsState, i: number) => {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) if (!s.players[(i + k) % n].left) return (i + k) % n;
  return i;
};

// ===== بصرة وكومي - Basra and Komi =====
// أكتر كروت ممكن تتلم: زي بعض + مجموعات مجموعها رقم الكارت - the most cards it can take: the same rank + groups adding up to it
export function capture(card: number, table: number[], game: CardGame): number[] {
  const r = rankOf(card);
  if (card === KOMI || (r === JACK && game === "basra")) return [...table];
  const same = table.filter((c) => rankOf(c) === r);
  if (r > 10) return same;
  const rest = table.filter((c) => number(c) && rankOf(c) < r);
  const groups: number[] = []; // كل مجموعة = bits - each group as bits
  const grow = (from: number, sum: number, bits: number) => {
    if (sum === r) return void groups.push(bits);
    for (let i = from; i < rest.length; i++) if (sum + rankOf(rest[i]) <= r) grow(i + 1, sum + rankOf(rest[i]), bits | (1 << i));
  };
  grow(0, 0, 0);
  const memo = new Map<string, number>();
  const size = (b: number) => b.toString(2).replace(/0/g, "").length;
  const best = (at: number, used: number): number => {
    if (at === groups.length) return used;
    const key = `${at}|${used}`;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    let out = best(at + 1, used);
    if (!(groups[at] & used)) {
      const other = best(at + 1, used | groups[at]);
      if (size(other) > size(out)) out = other;
    }
    memo.set(key, out);
    return out;
  };
  const bits = groups.length ? best(0, 0) : 0;
  return [...same, ...rest.filter((_, i) => bits & (1 << i))];
}
export function play(s: CardsState, card: number) {
  const me = s.turn;
  if (!s.hands[me].includes(card)) throw new GameError("الكارت ده مش معاك");
  s.hands[me] = s.hands[me].filter((c) => c !== card);
  const took = capture(card, s.table, s.game!);
  const cleared = took.length > 0 && took.length === s.table.length;
  // بصرة = مسح الأرض من غير ولد؛ بالـ 7♦ لو الأرض كلها أرقام ومجموعها 10 أو أقل - clearing the table without a jack; by the 7♦ only when the table is numbers adding up to 10 or less
  const basra = s.game === "basra" && cleared && rankOf(card) !== JACK && (card !== KOMI || (s.table.every(number) && s.table.reduce((x, c) => x + rankOf(c), 0) <= 10));
  if (took.length) {
    s.table = s.table.filter((c) => !took.includes(c));
    s.won[me] += took.length + 1;
    s.lastTaker = me;
    if (card === KOMI || took.includes(KOMI)) s.komi = me;
    if (basra) s.basras[me]++;
  } else s.table.push(card);
  s.lastPlay = { by: me, card, took, ...(basra ? { basra: true as const } : {}) };
  s.note = basra ? `💥 بصرة لـ ${s.players[me].name}!` : card === KOMI && took.length ? `7️⃣ ${s.players[me].name} لعب الكومي` : undefined;
  s.turn = after(s, me);
  goOn(s);
}
// الدور على اللي معاه كروت، ولو الكل خلص: توزيع تاني أو حساب - the turn goes to someone holding cards; all empty = deal again or score
export function goOn(s: CardsState) {
  if (s.game === "shayeb") return settleShayeb(s);
  if (active(s).some((i) => s.hands[i].length)) {
    while (s.players[s.turn].left || !s.hands[s.turn].length) s.turn = after(s, s.turn);
    return;
  }
  if (s.players[s.turn].left) s.turn = after(s, s.turn);
  const who = active(s);
  const each = Math.min(4, Math.floor(s.deck.length / who.length));
  if (each > 0) {
    for (const i of who) s.hands[i] = s.deck.splice(0, each);
    return;
  }
  endHand(s);
}
function endHand(s: CardsState) {
  // اللي فاضل للي لمّ آخر واحد - what is left goes to the last one who took
  const rest = [...s.table, ...s.deck];
  if (s.lastTaker >= 0) {
    s.won[s.lastTaker] += rest.length;
    if (rest.includes(KOMI)) s.komi = s.lastTaker;
  }
  s.table = [];
  s.deck = [];
  const most = Math.max(...s.won);
  const top = s.won.filter((w) => w === most).length === 1 ? s.won.indexOf(most) : -1; // تعادل = محدش - a tie = nobody
  const points = s.players.map((_, i) => (i === top ? 30 : 0) + (s.game === "basra" ? s.basras[i] * 10 : s.komi === i ? 10 : 0));
  s.scores = s.scores.map((x, i) => x + points[i]);
  s.round = { won: [...s.won], points };
  s.between = true;
  const high = Math.max(...active(s).map((i) => s.scores[i]));
  const leaders = active(s).filter((i) => s.scores[i] === high);
  if (high >= TARGET && leaders.length === 1) {
    s.phase = "over";
    s.winners = [s.players[leaders[0]].id];
  }
}
export function nextHand(s: CardsState, random: () => number) {
  if (!s.between) throw new GameError("التوزيعة لسه شغالة");
  s.dealer = after(s, s.dealer);
  s.note = undefined;
  startHand(s, random);
}

// ===== شايب - Shayeb =====
export function dropPairs(hand: number[]): number[] {
  const by = new Map<number, number[]>();
  for (const c of hand) by.set(rankOf(c), [...(by.get(rankOf(c)) ?? []), c]);
  return Array.from(by.values()).flatMap((l) => (l.length % 2 ? [l[l.length - 1]] : []));
}
export const giver = (s: CardsState): number => {
  const n = s.players.length;
  for (let k = 1; k < n; k++) {
    const i = (s.turn + k) % n;
    if (!s.players[i].left && s.hands[i].length) return i;
  }
  return -1;
};
function settleShayeb(s: CardsState) {
  active(s).forEach((i) => !s.hands[i].length && !s.winners!.includes(s.players[i].id) && s.winners!.push(s.players[i].id));
  const still = active(s).filter((i) => s.hands[i].length);
  if (still.length <= 1) {
    s.phase = "over";
    s.note = still.length ? `👴 ${s.players[still[0]].name} طلع معاه الشايب` : undefined;
    return;
  }
  while (s.players[s.turn].left || !s.hands[s.turn].length) s.turn = after(s, s.turn);
}
export function draw(s: CardsState, at: number, random: () => number) {
  const me = s.turn;
  const from = giver(s);
  if (from < 0 || !(at >= 0 && at < s.hands[from].length)) throw new GameError("اختار كارت");
  const [card] = s.hands[from].splice(at, 1);
  const mate = s.hands[me].find((c) => rankOf(c) === rankOf(card));
  if (mate !== undefined) s.hands[me] = s.hands[me].filter((c) => c !== mate);
  else s.hands[me].push(card);
  s.hands[me] = shuffle(s.hands[me], random);
  s.lastPlay = mate !== undefined ? { by: me, card, took: [mate] } : null;
  s.note = mate !== undefined ? `${s.players[me].name} طلّع زوج` : `${s.players[me].name} سحب من ${s.players[from].name}`;
  s.turn = after(s, me);
  settleShayeb(s);
}
// اللي عليه الدور مشي أو سرحان - the one whose turn it is left or is away
export function autoPlay(s: CardsState, random: () => number) {
  if (s.game === "shayeb") return draw(s, Math.floor(random() * s.hands[giver(s)].length), random);
  play(s, s.hands[s.turn][0]);
}
