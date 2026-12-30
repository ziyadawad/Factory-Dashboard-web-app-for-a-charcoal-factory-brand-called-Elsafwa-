import { GameError, type GameKind, type GameMove } from "./types";
import { changeGame, lobby, mayPlay, newGame, openGame, snakeScore } from "./store";

type Out = { body: unknown; status?: number };
const failed = (e: unknown): Out => {
  if (e instanceof GameError) return { body: { error: e.message }, status: 409 };
  console.error("[games] failed:", e instanceof Error ? e.message : e);
  return { body: { error: "الألعاب مش بترد — جرب تاني" }, status: 503 };
};
const CLOSED: Out = { body: { error: "🔒 الألعاب مش مفتوحة ليك" }, status: 403 };
// نفس الكود للداشبورد وتطبيق المناديب - the same code for the dashboard and the reps' app
export async function gamesGet(me: string, q: URLSearchParams): Promise<Out> {
  try {
    if (!(await mayPlay(me))) return CLOSED;
    const id = q.get("id");
    if (!id) return { body: await lobby(me) };
    const game = await openGame(id, me);
    if (!game) return { body: { error: "اللعبة اتقفلت" }, status: 404 };
    return { body: String(game.v) === q.get("v") ? { same: true } : game };
  } catch (e) {
    return failed(e);
  }
}
export async function gamesPost(me: string, body: Record<string, unknown> | null): Promise<Out> {
  try {
    if (!(await mayPlay(me))) return CLOSED;
    const id = typeof body?.id === "string" ? body.id : "";
    if (body?.action === "create") return { body: await newGame(body.kind as GameKind, me, body.invite) };
    if (body?.action === "snake") return { body: { scores: await snakeScore(me, body.score) } };
    if (id && (body?.action === "join" || body?.action === "leave" || body?.action === "move")) return { body: (await changeGame(id, me, body.action, body.move as GameMove)) ?? { left: true } };
    return { body: { error: "طلب غلط" }, status: 400 };
  } catch (e) {
    return failed(e);
  }
}
