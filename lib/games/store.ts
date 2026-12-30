// 🎮 تخزين الألعاب: صف واحد لكل لعبة. القراية من الكاش المشترك لحد ما حد يلعب، فالانتظار مبيصحّيش Neon. لعبة واقفة 10 دقايق بتتمسح
// The games' storage: one row a game. Reads come from the shared cache until someone plays, so waiting never wakes Neon. Idle 10 minutes = deleted
import { randomBytes, randomInt } from "node:crypto";
import { sendMessage } from "../control-messages";
import { controlDb, controlSnapshot, KV, lastSeen } from "../control-store";
import { isAdminUser, knownUser, people } from "../control-users";
import type { UserControl } from "../perms";
import { createGame, joinGame, leaveGame, moveGame, viewGame } from "./engine";
import { GAME_INFO, GameError, IDLE_MS, type GameKind, type GameMove, type GameState, type GameView, type LobbyData } from "./types";

const TABLE = KV.replace(/_kv$/, "_games");
const SNAKE = "snake-scores";
const ONLINE_MS = 3 * 60_000;
const random = () => randomInt(0, 2 ** 40) / 2 ** 40;
let ready: Promise<unknown> | null = null;
async function db() {
  const sql = await controlDb();
  ready ??= sql.query(`CREATE TABLE IF NOT EXISTS ${TABLE} (id text PRIMARY KEY, v int NOT NULL DEFAULT 1, state jsonb NOT NULL, at timestamptz NOT NULL DEFAULT now())`).catch((e) => {
    ready = null;
    throw e;
  });
  await ready;
  return sql;
}
type Row = { id: string; v: number; state: GameState; at: string | Date };
const alive = (r: Row) => Date.now() - new Date(r.at).getTime() < IDLE_MS;

// 🔓 مقفولة للكل إلا الأدمن الأساسي واللي الأدمن فتحهاله - off for everyone but the primary admin and whoever it was opened for
export const gamesOn = (id: string, control: UserControl | undefined) => control?.games ?? isAdminUser(id);
export async function mayPlay(id: string): Promise<boolean> {
  return gamesOn(id, (await controlSnapshot()).users[id]);
}
const photoOf = (me: string, photo: string | null | undefined) => (me.startsWith("rep:") ? photo?.replace("/api/control/photo", "/api/rep/photo") : photo) ?? null;

export async function lobby(me: string): Promise<LobbyData> {
  const sql = await db();
  const [rows, all, snap] = await Promise.all([sql.query(`SELECT id, v, state, at FROM ${TABLE} ORDER BY at DESC LIMIT 60`) as Promise<unknown> as Promise<(Omit<Row, "state"> & { state: unknown })[]>, people(), controlSnapshot()]);
  const games = (rows as Row[]).filter((r) => r.id !== SNAKE);
  // المسح وقت ما حد يفتح الألعاب: مفيش حاجة شغالة لوحدها - cleaned when someone opens the games: nothing runs by itself
  if (games.some((r) => !alive(r))) await sql.query(`DELETE FROM ${TABLE} WHERE id <> $1 AND at < now() - interval '10 minutes'`, [SNAKE]).catch(() => undefined);
  const ids = Object.keys(all).filter((id) => id !== me && gamesOn(id, snap.users[id]) && !snap.users[id]?.off);
  const seen = await lastSeen(ids);
  const scores = ((rows.find((r) => r.id === SNAKE)?.state as { scores?: { id: string; score: number }[] } | undefined)?.scores ?? []).filter((x) => all[x.id]);
  return {
    me,
    games: games
      .filter((r) => alive(r) && (r.state.invited.includes(me) || r.state.players.some((p) => p.id === me && !p.left)) && (r.state.phase === "lobby" || r.state.players.some((p) => p.id === me && !p.left)))
      .map((r) => ({ id: r.id, kind: r.state.kind, host: all[r.state.host]?.name ?? r.state.host, names: r.state.players.filter((p) => !p.left).map((p) => p.name), phase: r.state.phase, mine: r.state.players.some((p) => p.id === me && !p.left) })),
    people: ids.map((id) => ({ id, name: all[id].name, photo: photoOf(me, all[id].photo), online: !!seen[id] && Date.now() - seen[id]! < ONLINE_MS })).sort((a, b) => Number(b.online) - Number(a.online)),
    scores: scores.map((x) => ({ id: x.id, name: all[x.id].name, score: x.score })),
  };
}
export async function openGame(id: string, me: string): Promise<GameView | null> {
  const sql = await db();
  const row = ((await sql.query(`SELECT id, v, state, at FROM ${TABLE} WHERE id = $1`, [id])) as Row[])[0];
  if (!row || id === SNAKE || !alive(row) || !(row.state.players.some((p) => p.id === me && !p.left) || row.state.invited.includes(me))) return null;
  return viewGame(id, row.v, row.state, me, Date.now());
}
export async function newGame(kind: GameKind, me: string, rawInvite: unknown): Promise<{ id: string }> {
  if (!GAME_INFO[kind]) throw new GameError("لعبة غلط");
  const [all, snap] = [await people(), await controlSnapshot()];
  const invited = Array.from(new Set(Array.isArray(rawInvite) ? rawInvite : [])).filter((x): x is string => typeof x === "string" && x !== me && !!knownUser(x) && gamesOn(x, snap.users[x]));
  if (!invited.length) throw new GameError("اختار هتلعب مع مين");
  if (invited.length >= GAME_INFO[kind].max) throw new GameError(`لحد ${GAME_INFO[kind].max} لاعيبة`);
  const sql = await db();
  const id = randomBytes(5).toString("hex");
  const state = createGame(kind, { id: me, name: all[me].name }, invited, Date.now());
  await sql.query(`INSERT INTO ${TABLE} (id, state) VALUES ($1, $2::jsonb)`, [id, JSON.stringify(state)]);
  const g = GAME_INFO[kind];
  await sendMessage(me, true, { to: invited, body: `${g.icon} تعالى نلعب ${g.title}! افتح: بروفايلي ← 🎮 الألعاب` }).catch((e) => console.error("[games] invite failed:", e instanceof Error ? e.message : e));
  return { id };
}
// قراية ← حركة ← حفظ لو محدش سبق (v)، وإلا من الأول - read → move → save unless someone was first (v), else again
export async function changeGame(id: string, me: string, action: "join" | "leave" | "move", move?: GameMove): Promise<GameView | null> {
  const sql = await db();
  for (let i = 0; i < 6; i++) {
    const row = ((await sql.query(`SELECT id, v, state, at, now() AS fresh FROM ${TABLE} WHERE id = $1`, [id])) as Row[])[0];
    if (!row || id === SNAKE || !alive(row)) throw new GameError("اللعبة اتقفلت");
    const [s, now] = [row.state, Date.now()];
    if (action === "join") joinGame(s, { id: me, name: (await people())[me].name });
    else if (action === "leave") leaveGame(s, me, random, now);
    else if (!move || !moveGame(s, me, move, random, now)) return viewGame(id, row.v, s, me, now);
    if (!s.players.some((p) => !p.left)) {
      await sql.query(`DELETE FROM ${TABLE} WHERE id = $1`, [id]);
      return null;
    }
    const done = (await sql.query(`UPDATE ${TABLE} SET state = $3::jsonb, v = v + 1, at = now() WHERE id = $1 AND v = $2 RETURNING v`, [id, row.v, JSON.stringify(s)])) as { v: number }[];
    if (done.length) return action === "leave" ? null : viewGame(id, done[0].v, s, me, now);
    await new Promise((r) => setTimeout(r, 30 + Math.random() * 90 * (i + 1)));
  }
  throw new GameError("زحمة — جرب تاني");
}
// 🐍 أحسن نتيجة لكل واحد، أول 10 - everyone's best, top 10
export async function snakeScore(me: string, raw: unknown): Promise<LobbyData["scores"]> {
  const score = Number(raw);
  if (!Number.isInteger(score) || score < 1 || score > 390) throw new GameError("نتيجة غلط");
  const sql = await db();
  const row = ((await sql.query(`SELECT state, now() AS fresh FROM ${TABLE} WHERE id = $1`, [SNAKE])) as unknown as { state: { scores: { id: string; score: number }[] } }[])[0];
  const old = row?.state.scores ?? [];
  if ((old.find((x) => x.id === me)?.score ?? 0) < score) {
    const scores = [...old.filter((x) => x.id !== me), { id: me, score }].sort((a, b) => b.score - a.score).slice(0, 10);
    await sql.query(`INSERT INTO ${TABLE} (id, state) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, at = now()`, [SNAKE, JSON.stringify({ scores })]);
  }
  return (await lobby(me)).scores;
}
