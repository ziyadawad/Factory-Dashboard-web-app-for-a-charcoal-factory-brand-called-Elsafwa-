"use client";

// 🎮 الألعاب (من «بروفايلي»): القايمة والدعوات، وبعدين اللعبة نفسها. السيرفر بيتسأل وانت جوه لعبة بس، والتاب ظاهر
// The games (from "my profile"): the menu and invitations, then the game itself. The server is asked only inside a game, with the tab visible
import { useCallback, useEffect, useRef, useState } from "react";
import { GAME_INFO, type GameKind, type GameMove, type GameView, type LobbyData } from "@/lib/games/types";
import { Avatar, btnGreen, btnMain, btnPlain, btnRed, errorText, getJson, Modal, postJson } from "../control/ui";
import CardTable from "./CardTable";
import LudoBoard from "./LudoBoard";
import Snake from "./Snake";
import WordBank from "./WordBank";

const KINDS = Object.keys(GAME_INFO) as GameKind[];
const TONE: Record<GameKind | "snake", string> = { ludo: "#38BDF8", cards: "#F43F5E", words: "#A78BFA", snake: "#22C55E" };

export default function GamesSheet({ api, onClose }: { api: "/api/games" | "/api/rep/games"; onClose: () => void }) {
  const [lobby, setLobby] = useState<LobbyData | null>(null);
  const [game, setGame] = useState<GameView | null>(null);
  const [making, setMaking] = useState<GameKind | null>(null);
  const [snake, setSnake] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const refresh = useCallback(() => getJson<LobbyData>(api).then(setLobby, (e) => setNote(errorText(e))), [api]);
  useEffect(() => void refresh(), [refresh]);

  // ⏱️ كل ثانيتين وانت مستني، و4 وانت عليك الدور. الرد «زي ما هو» حاجة صغيرة - every 2 s while waiting, 4 on your turn; "unchanged" is a tiny answer
  const live = useRef(game);
  live.current = game;
  const id = game?.id;
  const mineNow = !!game && game.state.kind !== "words" && game.state.phase === "play" && game.state.turn === game.me;
  useEffect(() => {
    if (!id) return;
    let stop = false;
    const timer = setInterval(async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const next = await getJson<GameView | { same: true }>(`${api}?id=${id}&v=${live.current?.v ?? 0}`);
        if (!stop && !("same" in next) && next.v > (live.current?.v ?? 0)) setGame(next);
      } catch (e) {
        if (stop || !/اتقفلت/.test(errorText(e))) return; // النت قطع لحظة = كمّل - a dropped request: go on
        setGame(null);
        setNote("اللعبة اتقفلت");
        void refresh();
      }
    }, mineNow ? 4_000 : 2_000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [id, api, mineNow, refresh]);

  const send = useCallback(
    async (body: Record<string, unknown>): Promise<boolean> => {
      setBusy(true);
      setNote(null);
      try {
        const out = await postJson<GameView | { left: true }>(api, body);
        if ("left" in out) {
          setGame(null);
          void refresh();
        } else if (!live.current || out.id !== live.current.id || out.v >= live.current.v) setGame(out);
        return true;
      } catch (e) {
        setNote(errorText(e));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [api, refresh]
  );
  const move = useCallback((m: GameMove) => send({ action: "move", id, move: m }), [send, id]);
  const enter = async (gameId: string, mine: boolean) => {
    if (!mine) return void (await send({ action: "join", id: gameId }));
    await getJson<GameView>(`${api}?id=${gameId}`).then(setGame, (e) => (setNote(errorText(e)), void refresh()));
  };
  const create = async () => {
    setBusy(true);
    setNote(null);
    try {
      const { id: made } = await postJson<{ id: string }>(api, { action: "create", kind: making, invite: picked });
      setGame(await getJson<GameView>(`${api}?id=${made}`));
      setMaking(null);
      setPicked([]);
    } catch (e) {
      setNote(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const leave = () => {
    if (!game) return;
    if (game.state.phase === "play" && !window.confirm("تسيب اللعبة؟")) return;
    void send({ action: "leave", id: game.id });
  };
  const close = () => {
    if (snake) return setSnake(false), void refresh();
    if (game) return leave();
    if (making) return setMaking(null);
    onClose();
  };
  const s = game?.state;
  const title = snake ? "🐍 الثعبان" : s ? `${GAME_INFO[s.kind].icon} ${GAME_INFO[s.kind].title}` : making ? `${GAME_INFO[making].icon} ${GAME_INFO[making].title} — مع مين؟` : "🎮 الألعاب";
  return (
    <Modal title={title} onClose={close} wide>
      <div data-games className="flex flex-col gap-4">
        {note && <p role="alert" className="rounded-xl border border-statusAmber/60 bg-statusAmber/10 px-3 py-2 text-center text-[15px] font-bold text-statusAmber">{note}</p>}
        {snake ? (
          <Snake api={api} scores={lobby?.scores ?? []} />
        ) : game && s ? (
          s.phase === "lobby" ? (
            <div data-waiting className="flex flex-col items-center gap-4 py-4">
              <p className="text-[17px] text-gray-300">{s.host === s.players[game.me]?.id ? "الدعوة اتبعتت — مستنيين اللاعيبة" : "مستنيين اللي عمل اللعبة يبدأها"}</p>
              <div className="flex flex-wrap justify-center gap-2">{s.players.map((p) => <span key={p.id} className="rounded-full border border-statusGreen/50 bg-statusGreen/10 px-4 py-1.5 text-[17px] font-bold text-white">✅ {p.name}</span>)}</div>
              {s.host === s.players[game.me]?.id && <button type="button" disabled={busy || s.players.length < GAME_INFO[s.kind].min} onClick={() => void move({ do: "start" })} className={`${btnMain} min-h-[50px] px-8`}>{s.players.length < GAME_INFO[s.kind].min ? `لازم ${GAME_INFO[s.kind].min} على الأقل` : "▶️ ابدأ"}</button>}
              <button type="button" disabled={busy} onClick={leave} className={btnRed}>🚪 سيب اللعبة</button>
            </div>
          ) : (
            <>
              {s.kind === "ludo" && <LudoBoard game={game} state={s} busy={busy} move={move} />}
              {s.kind === "cards" && <CardTable game={game} state={s} busy={busy} move={move} />}
              {s.kind === "words" && <WordBank key={s.round} game={game} state={s} busy={busy} move={move} />}
              {s.phase === "over" && (
                <div data-over className="flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-brandOrange/60 bg-brandOrange/10 px-4 py-3">
                  <b className="text-[19px] text-white">🏆 {(s.winners ?? []).map((w) => s.players.find((p) => p.id === w)?.name).filter(Boolean).join(" · ") || "خلصت"}</b>
                  {s.host === s.players[game.me]?.id && s.players.filter((p) => !p.left).length >= GAME_INFO[s.kind].min && <button type="button" disabled={busy} onClick={() => void move({ do: "again" })} className={btnMain}>🔁 لعبة كمان</button>}
                  <button type="button" disabled={busy} onClick={leave} className={btnPlain}>خروج</button>
                </div>
              )}
              {s.phase === "play" && s.kind !== "words" && !mineNow && <Skip game={game} onSkip={() => void move({ do: "skip" })} />}
            </>
          )
        ) : making ? (
          <>
            <p className="text-[15px] text-gray-400">{GAME_INFO[making].hint}. هتوصلهم رسالة، واللعبة بتبدأ لما تضغط «ابدأ».</p>
            {!lobby?.people.length && <p className="py-6 text-center text-gray-400">مفيش حد تاني الألعاب مفتوحاله — الأدمن بيفتحها من «المستخدمين»</p>}
            <div className="grid grid-cols-1 gap-2 min-[520px]:grid-cols-2 lg:grid-cols-3">
              {lobby?.people.map((p) => {
                const on = picked.includes(p.id);
                const full = !on && picked.length >= GAME_INFO[making].max - 1;
                return (
                  <button key={p.id} type="button" data-invite={p.id} aria-pressed={on} disabled={full} onClick={() => setPicked(on ? picked.filter((x) => x !== p.id) : [...picked, p.id])} className={`flex min-h-[60px] items-center gap-3 rounded-2xl border px-3 py-2 text-start disabled:opacity-40 ${on ? "border-brandOrange bg-brandOrange/15" : "border-cardBorder bg-background/40 hover:bg-white/5"}`}>
                    <Avatar src={p.photo} name={p.name} size={44} online={p.online} />
                    <span className="min-w-0 flex-1"><b className="block truncate text-[16px] text-white">{p.name}</b><span className={`text-[13px] ${p.online ? "text-statusGreen" : "text-gray-400"}`}>{p.online ? "أونلاين" : "أوفلاين"}</span></span>
                    {on && <span aria-hidden>✅</span>}
                  </button>
                );
              })}
            </div>
            <button type="button" disabled={busy || picked.length < GAME_INFO[making].min - 1} onClick={() => void create()} className={`${btnMain} min-h-[50px]`}>📨 ابعت الدعوة{picked.length > 0 && ` (${picked.length})`}</button>
          </>
        ) : (
          <>
            {lobby?.games.map((g) => (
              <div key={g.id} data-invited={g.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-statusGreen/50 bg-statusGreen/10 px-4 py-3">
                <p className="min-w-[180px] flex-1 text-[16px] text-gray-100"><b className="text-white">{GAME_INFO[g.kind].icon} {GAME_INFO[g.kind].title}</b> — {g.mine ? g.names.join("، ") : `${g.host} عازمك`}</p>
                <button type="button" disabled={busy} onClick={() => void enter(g.id, g.mine)} className={btnGreen}>{g.mine ? "كمّل" : "ادخل"}</button>
              </div>
            ))}
            <div className="grid grid-cols-1 gap-3 min-[520px]:grid-cols-2">
              {[...KINDS, "snake" as const].map((k) => {
                const info = k === "snake" ? { icon: "🐍", title: "الثعبان", hint: "لوحدك — أعلى نتيجة" } : GAME_INFO[k];
                return (
                  <button key={k} type="button" data-game={k} onClick={() => (setNote(null), k === "snake" ? setSnake(true) : setMaking(k))} className="flex min-h-[104px] items-center gap-4 rounded-2xl border bg-background/40 px-5 py-4 text-start transition-transform hover:bg-white/5 active:scale-[0.98]" style={{ borderColor: `${TONE[k]}88`, boxShadow: `inset 0 0 40px ${TONE[k]}14` }}>
                    <span aria-hidden className="text-[44px] leading-none">{info.icon}</span>
                    <span><b className="block text-[20px] text-white">{info.title}</b><span className="text-[14px] text-gray-400">{info.hint}</span></span>
                  </button>
                );
              })}
            </div>
            <button type="button" onClick={() => void refresh()} className={`${btnPlain} self-center`}>🔄 شوف الدعوات</button>
          </>
        )}
      </div>
    </Modal>
  );
}
// اللي عليه الدور سرحان: زرار بيظهر بعد 45 ثانية - the one to play is away: a button appears after 45 s
function Skip({ game, onSkip }: { game: GameView; onSkip: () => void }) {
  const [show, setShow] = useState(false);
  const { turnAt } = game.state;
  const { now } = game;
  useEffect(() => {
    setShow(false);
    const t = setTimeout(() => setShow(true), Math.max(0, 46_000 - (now - turnAt)));
    return () => clearTimeout(t);
  }, [turnAt, now]);
  return show ? <button type="button" data-skip onClick={onSkip} className={`${btnPlain} self-center`}>⏭️ عدّي دور {game.state.players[game.state.turn]?.name}</button> : null;
}
