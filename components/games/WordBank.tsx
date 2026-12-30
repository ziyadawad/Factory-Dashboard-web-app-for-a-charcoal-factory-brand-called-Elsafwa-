"use client";

import { useEffect, useRef, useState } from "react";
import { WORD_COLUMNS, WORD_ROUNDS, type GameMove, type GameView, type WordsState } from "@/lib/games/types";
import { fits, rejected } from "@/lib/games/words";
import { btnGreen, btnMain, field } from "../control/ui";

export default function WordBank({ game, state: s, busy, move }: { game: GameView; state: WordsState; busy: boolean; move: (m: GameMove) => Promise<boolean> }) {
  const me = s.players[game.me]?.id ?? "";
  const [words, setWords] = useState<string[]>(() => WORD_COLUMNS.map(() => ""));
  const latest = useRef(words);
  latest.current = words;
  // الساعة بفرق السيرفر، عشان موبايل ساعته غلط ميأثرش - the clock uses the server's offset, so a wrong phone clock doesn't matter
  const skew = useRef(0);
  skew.current = game.now - Date.now() > 3_000 || game.now - Date.now() < -8_000 ? game.now - Date.now() : skew.current;
  const [left, setLeft] = useState(0);
  const done = useRef("");
  const moveRef = useRef(move);
  moveRef.current = move;
  const sent = !!s.answers[me];
  useEffect(() => {
    const run = () => {
      const ms = s.endsAt - (Date.now() + skew.current);
      setLeft(Math.max(0, Math.ceil(ms / 1000)));
      if (s.phase !== "play" || s.stage === "scores") return;
      const stamp = `${s.stage}:${s.endsAt}`;
      // الوقت خلص أو حد خلّص: كلماتي بتتبعت لوحدها - time is up or someone finished: my words go by themselves
      if ((s.stage === "collect" || (s.stage === "write" && ms <= 0)) && !sent && done.current !== `send:${s.round}`) {
        done.current = `send:${s.round}`;
        void moveRef.current({ do: "submit", answers: latest.current });
      } else if (ms <= -600 && done.current !== stamp) {
        done.current = stamp;
        void moveRef.current({ do: "tick" });
      }
    };
    run();
    const t = setInterval(run, 500);
    return () => clearInterval(t);
  }, [s.stage, s.endsAt, s.phase, s.round, sent]);
  const here = s.players.filter((p) => !p.left);
  const total = (id: string) => s.scores[id] ?? 0;
  return (
    <div data-words className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[15px] font-bold text-gray-300">الجولة <span className="font-numbers">{s.round} / {WORD_ROUNDS}</span></span>
        <span data-letter className="flex h-20 w-20 items-center justify-center rounded-3xl border-2 border-violet-400 bg-violet-500/15 text-[44px] font-extrabold text-white shadow-[0_0_30px_#8b5cf655]">{s.letter}</span>
        <span className={`min-w-[64px] text-end font-numbers text-[26px] font-extrabold ${left <= 10 ? "text-statusRed" : "text-white"}`}>{s.stage === "scores" ? "" : `⏱ ${left}`}</span>
      </div>
      {s.note && s.stage !== "scores" && <p role="status" className="text-center text-[16px] font-bold text-brandOrange">{s.note}</p>}
      {s.stage === "write" || s.stage === "collect" ? (
        <form onSubmit={(e) => (e.preventDefault(), void move({ do: "stop", answers: words }))} className="grid gap-3 min-[620px]:grid-cols-2">
          {WORD_COLUMNS.map((c, i) => (
            <label key={c} className="flex items-center gap-3 text-[17px] font-bold text-gray-200">
              <span className="w-[62px]">{c}</span>
              <input value={words[i]} data-word={i} onChange={(e) => setWords((w) => w.map((x, k) => (k === i ? e.target.value : x)))} disabled={sent || s.stage !== "write"} maxLength={24} autoComplete="off" autoFocus={i === 0} placeholder={`${s.letter}…`} className={`${field} min-h-[48px] w-0 flex-1 ${words[i] && !fits(words[i], s.letter) ? "border-statusRed" : ""}`} />
            </label>
          ))}
          <button type="submit" data-stop disabled={busy || sent || s.stage !== "write" || words.some((w) => !fits(w, s.letter))} className={`${btnMain} min-h-[48px]`}>✋ خلّصت!</button>
        </form>
      ) : (
        <>
          <p className="text-center text-[15px] text-gray-400">{s.stage === "vote" ? "دوس على الكلمة الغلط عشان ترفضها — بتتلغي لو أغلب الباقيين رفضوها" : "10 = لوحدها · 5 = متكررة · 0 = غلط"}</p>
          <div className="overflow-x-auto rounded-2xl border border-cardBorder">
            <table className="w-full min-w-[560px] text-center text-[16px]">
              <thead><tr className="bg-white/5 text-gray-300"><th className="p-2 text-start">اللاعب</th>{WORD_COLUMNS.map((c) => <th key={c} className="p-2">{c}</th>)}<th className="p-2">المجموع</th></tr></thead>
              <tbody>
                {here.map((p) => (
                  <tr key={p.id} className="border-t border-cardBorder">
                    <td className="p-2 text-start font-bold text-white">{p.name}{s.ready.includes(p.id) && s.stage === "vote" && " ✅"}</td>
                    {WORD_COLUMNS.map((_, c) => {
                      const w = s.answers[p.id]?.[c] ?? "";
                      const bad = !fits(w, s.letter) || rejected(s, p.id, c);
                      const mineVote = s.votes[`${p.id}|${c}`]?.includes(me);
                      return (
                        <td key={c} className="p-1">
                          <button type="button" data-vote={`${p.id}|${c}`} aria-pressed={!!mineVote} disabled={busy || s.stage !== "vote" || p.id === me || !w} onClick={() => void move({ do: "vote", player: p.id, column: c })} className={`min-h-[44px] w-full rounded-lg px-1 ${bad ? "text-gray-500 line-through" : "text-white"} ${mineVote ? "bg-statusRed/25" : s.stage === "vote" && p.id !== me && w ? "bg-white/5 hover:bg-white/10" : ""}`}>
                            {w || "—"}{s.stage === "scores" && <span className="block font-numbers text-[13px] text-brandOrange no-underline">{s.points[p.id]?.[c] ?? 0}</span>}
                          </button>
                        </td>
                      );
                    })}
                    <td className="p-2 font-numbers text-[19px] font-extrabold text-brandOrange">{total(p.id)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {s.stage === "vote" ? (
            <button type="button" data-ready disabled={busy || s.ready.includes(me)} onClick={() => void move({ do: "ready" })} className={`${btnGreen} min-h-[48px]`}>{s.ready.includes(me) ? "مستنيين الباقيين…" : "✅ خلصت مراجعة"}</button>
          ) : s.phase === "play" && <button type="button" data-next-round disabled={busy} onClick={() => void move({ do: "next" })} className={`${btnMain} min-h-[48px]`}>▶️ الجولة اللي بعدها</button>}
        </>
      )}
    </div>
  );
}
