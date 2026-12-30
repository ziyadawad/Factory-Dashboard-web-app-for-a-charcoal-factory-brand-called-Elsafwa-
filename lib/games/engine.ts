// 🎮 كل حركة بتعدي من هنا: مين، دوره ولا لأ، والحركة نفسها. دوال صافية (الوقت والعشوائي بييجوا من برّه)
// Every move goes through here: who, whether it's their turn, and the move itself. Pure (time and randomness come from outside)
import { autoPlay, deal, draw, giver, goOn, nextHand, pick, play } from "./cards";
import { movable, moveLudo, passLudo, rollLudo, startLudo } from "./ludo";
import { GAME_INFO, GameError, SKIP_AFTER_MS, type CardGame, type GameKind, type GameMove, type GamePlayer, type GameState, type GameView } from "./types";
import { startRound, stop, submit, tick, vote } from "./words";

export function createGame(kind: GameKind, host: GamePlayer, invited: string[], now: number): GameState {
  const base = { host: host.id, players: [host], invited, phase: "lobby" as const, turn: 0, turnAt: now };
  if (kind === "ludo") return { ...base, kind, seats: [], tokens: [], dice: null, last: null, sixes: 0 };
  if (kind === "cards") return { ...base, kind, dealer: 0, dealt: false, game: null, deck: [], hands: [], table: [], won: [], basras: [], komi: -1, scores: [], lastTaker: -1, hand: 0, lastPlay: null, between: false };
  return { ...base, kind, round: 0, letter: "", used: "", stage: "write", endsAt: 0, answers: {}, votes: {}, ready: [], points: {}, scores: {} };
}
export function joinGame(s: GameState, me: GamePlayer) {
  if (s.players.some((p) => p.id === me.id && !p.left)) return;
  if (s.phase !== "lobby") throw new GameError("اللعبة بدأت خلاص");
  if (!s.invited.includes(me.id)) throw new GameError("اللعبة دي مش معزوم عليها");
  if (s.players.length >= GAME_INFO[s.kind].max) throw new GameError("اللعبة كملت");
  s.players.push(me);
}
export function leaveGame(s: GameState, id: string, random: () => number, now: number) {
  const i = s.players.findIndex((p) => p.id === id);
  s.invited = s.invited.filter((x) => x !== id);
  if (i < 0) return;
  if (s.phase === "lobby") {
    s.players.splice(i, 1);
    if (s.host === id && s.players[0]) s.host = s.players[0].id;
    return;
  }
  s.players[i].left = true;
  const still = s.players.filter((p) => !p.left);
  if (s.host === id && still[0]) s.host = still[0].id;
  if (s.phase !== "play") return;
  s.note = `🚪 ${s.players[i].name} مشي`;
  if (still.length < 2) {
    s.phase = "over";
    s.winners = still.map((p) => p.id);
    return;
  }
  if (s.kind === "ludo" && s.turn === i) passLudo(s);
  if (s.kind === "cards") {
    if (!s.game && s.dealer === i) s.dealer = s.players.findIndex((p) => !p.left);
    if (s.game && !s.between) {
      // كروته بترجع: في الشايب للي بعده، وفي الباقي على الأرض - their cards go back: to the next player in Shayeb, else to the table's pile
      const mine = s.hands[i];
      s.hands[i] = [];
      const to = s.players.findIndex((p, k) => !p.left && s.hands[k].length);
      if (s.game === "shayeb" && to >= 0)
        for (const c of mine) {
          const mate = s.hands[to].find((x) => x % 13 === c % 13);
          if (mate !== undefined) s.hands[to] = s.hands[to].filter((x) => x !== mate);
          else s.hands[to].push(c);
        }
      else s.deck.push(...mine);
      goOn(s);
    }
  }
  if (s.kind === "words") tick(s, now);
  s.turnAt = now;
}
// true = اتغيرت حاجة - true = something changed
export function moveGame(s: GameState, id: string, m: GameMove, random: () => number, now: number): boolean {
  const me = s.players.findIndex((p) => p.id === id && !p.left);
  if (me < 0) throw new GameError("انت مش في اللعبة دي");
  const info = GAME_INFO[s.kind];
  const myTurn = () => {
    if (s.turn !== me) throw new GameError("مش دورك");
  };
  if (m.do === "start" || m.do === "again") {
    if (s.host !== id) throw new GameError("اللي عمل اللعبة هو اللي بيبدأها");
    if (s.phase !== (m.do === "start" ? "lobby" : "over")) throw new GameError("اللعبة بدأت خلاص");
    s.players = s.players.filter((p) => !p.left);
    if (s.players.length < info.min) throw new GameError(`لازم ${info.min} لاعيبة على الأقل`);
    const fresh = createGame(s.kind, s.players[0], [], now);
    Object.assign(s, fresh, { host: id, players: s.players, phase: "play", turn: Math.floor(random() * s.players.length), winners: undefined, note: undefined });
    if (s.kind === "ludo") startLudo(s);
    if (s.kind === "cards") s.turn = s.dealer = s.players.findIndex((p) => p.id === id);
    if (s.kind === "words") startRound(s, random, now);
    s.turnAt = now;
    return true;
  }
  if (s.phase !== "play") throw new GameError("اللعبة خلصت");
  if (m.do === "skip") {
    if (s.kind === "words" || s.turn === me || now - s.turnAt < SKIP_AFTER_MS) throw new GameError("لسه وقته مخلصش");
    if (s.kind === "ludo") passLudo(s);
    else if (!s.game) s.turn = s.dealer = me;
    else if (s.between) nextHand(s, random);
    else autoPlay(s, random);
  } else if (s.kind === "ludo") {
    myTurn();
    s.note = undefined;
    if (m.do === "roll") rollLudo(s, random);
    else if (m.do === "move") moveLudo(s, Number(m.token));
    else throw new GameError("حركة غلط");
  } else if (s.kind === "cards") {
    if (!s.game) {
      if (s.dealer !== me) throw new GameError("الموزع هو اللي بيعمل دي");
      if (m.do === "deal" && !s.dealt) deal(s, random);
      else if (m.do === "pick" && s.dealt && ["basra", "komi", "shayeb"].includes(String(m.game))) pick(s, m.game as CardGame, random);
      else throw new GameError("حركة غلط");
    } else if (m.do === "next") nextHand(s, random);
    else if (s.between) throw new GameError("ابدأ التوزيعة اللي بعدها");
    else {
      myTurn();
      if (m.do === "play" && s.game !== "shayeb") play(s, Number(m.card));
      else if (m.do === "draw" && s.game === "shayeb") draw(s, Number(m.at), random);
      else throw new GameError("حركة غلط");
    }
  } else {
    if (m.do === "submit") {
      submit(s, id, m.answers);
      if (s.stage === "collect") tick(s, now);
    } else if (m.do === "stop") stop(s, id, m.answers, now);
    else if (m.do === "tick") return tick(s, now);
    else if (m.do === "vote") vote(s, id, String(m.player), Number(m.column));
    else if (m.do === "ready") {
      if (s.stage !== "vote") return false;
      if (!s.ready.includes(id)) s.ready.push(id);
      tick(s, now);
    } else if (m.do === "next") {
      if (s.stage !== "scores") return false;
      startRound(s, random, now);
    } else throw new GameError("حركة غلط");
  }
  s.turnAt = now;
  return true;
}
// كل واحد بيشوف كروته بس، والكلمات بعد ما الوقت يخلص - everyone sees only their own cards, and the words only once time is up
export function viewGame(id: string, v: number, raw: GameState, me: string, now: number): GameView {
  const s = structuredClone(raw);
  const i = s.players.findIndex((p) => p.id === me && !p.left);
  if (s.kind === "cards") {
    const counts = { hands: s.hands.map((h) => h.length), deck: s.deck.length };
    s.hands = s.hands.map((h, k) => (k === i && s.game ? h : []));
    s.deck = [];
    return { id, v, now, me: i, state: s, counts, ...(s.game === "shayeb" && s.phase === "play" ? { movable: [giver(raw as typeof s)] } : {}) };
  }
  if (s.kind === "words" && (s.stage === "write" || s.stage === "collect")) s.answers = Object.fromEntries(Object.keys(s.answers).map((p) => [p, p === me ? s.answers[p] : []]));
  return { id, v, now, me: i, state: s, ...(s.kind === "ludo" && s.turn === i ? { movable: movable(s) } : {}) };
}
