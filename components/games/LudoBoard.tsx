"use client";

import { ringAt } from "@/lib/games/ludo";
import type { GameMove, GameView, LudoState } from "@/lib/games/types";
import { btnMain } from "../control/ui";

const COLORS = ["#F97316", "#38BDF8", "#22C55E", "#E879F9"];
// الطريق 52 مربع (صف، عمود) على لوحة 15×15 - the 52-square road (row, column) on a 15×15 board
const line = (n: number, f: (i: number) => [number, number]) => Array.from({ length: n }, (_, i) => f(i));
const RING: [number, number][] = [
  ...line(5, (i) => [6, 1 + i]), ...line(6, (i) => [5 - i, 6]), [0, 7], ...line(6, (i) => [i, 8]), ...line(6, (i) => [6, 9 + i]), [7, 14], ...line(6, (i) => [8, 14 - i]),
  ...line(6, (i) => [9 + i, 8]), [14, 7], ...line(6, (i) => [14 - i, 6]), ...line(6, (i) => [8, 5 - i]), [7, 0], [6, 0],
];
const STARS = [8, 21, 34, 47];
const YARD: [number, number][] = [[0, 0], [0, 9], [9, 9], [9, 0]];
const lane = (seat: number, i: number): [number, number] => [[7, 1 + i], [1 + i, 7], [7, 13 - i], [13 - i, 7]][seat] as [number, number];
const DONE: [number, number][] = [[7, 6.1], [6.1, 7], [7, 7.9], [7.9, 7]];
function place(seat: number, p: number, token: number): [number, number] {
  if (p < 0) return [YARD[seat][0] + 1.6 + Math.floor(token / 2) * 1.8, YARD[seat][1] + 1.6 + (token % 2) * 1.8];
  if (p <= 50) return RING[ringAt(seat, p)!];
  return p < 56 ? lane(seat, p - 51) : DONE[seat];
}
const PIPS: Record<number, [number, number][]> = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [0, 2], [2, 0], [2, 2]], 5: [[0, 0], [0, 2], [1, 1], [2, 0], [2, 2]], 6: [[0, 0], [1, 0], [2, 0], [0, 2], [1, 2], [2, 2]] };
const Dice = ({ n, color }: { n: number; color: string }) => (
  <svg viewBox="0 0 40 40" className="h-14 w-14" role="img" aria-label={`النرد ${n}`}>
    <rect x="2" y="2" width="36" height="36" rx="9" fill="#FFF7ED" stroke={color} strokeWidth="3" />
    {PIPS[n].map(([r, c]) => <circle key={`${r}${c}`} cx={11 + c * 9} cy={11 + r * 9} r="3.4" fill="#1F2937" />)}
  </svg>
);

export default function LudoBoard({ game, state: s, busy, move }: { game: GameView; state: LudoState; busy: boolean; move: (m: GameMove) => Promise<boolean> }) {
  const mine = s.turn === game.me && s.phase === "play";
  const can = mine && s.dice !== null ? game.movable ?? [] : [];
  // كذا قطعة على نفس المربع بيتفرقوا شوية - tokens on one square spread out a little
  const all = s.tokens.flatMap((list, who) => (s.players[who].left ? [] : list.map((p, t) => ({ who, t, p, at: place(s.seats[who], p, t) }))));
  const spread = (a: (typeof all)[number]) => {
    const same = all.filter((b) => b.at[0] === a.at[0] && b.at[1] === a.at[1]);
    const i = same.indexOf(a);
    return same.length < 2 ? [0, 0] : [(i % 2) * 0.44 - 0.22, Math.floor(i / 2) * 0.44 - 0.22];
  };
  return (
    <div data-ludo className="flex flex-col items-center gap-4 min-[820px]:flex-row min-[820px]:items-start min-[820px]:justify-center">
      <svg viewBox="0 0 15 15" className="aspect-square w-full max-w-[min(520px,60vh)] rounded-2xl border border-cardBorder bg-[#141927] max-[819px]:max-w-[420px]">
        {YARD.map(([r, c], seat) => (
          <g key={seat} opacity={s.seats.includes(seat) ? 1 : 0.25}>
            <rect x={c + 0.15} y={r + 0.15} width="5.7" height="5.7" rx="0.9" fill={COLORS[seat]} opacity="0.28" stroke={COLORS[seat]} strokeWidth="0.09" />
            {[0, 1, 2, 3].map((t) => <circle key={t} cx={place(seat, -1, t)[1] + 0.5} cy={place(seat, -1, t)[0] + 0.5} r="0.68" fill="#0B0F1A" opacity="0.7" />)}
          </g>
        ))}
        {RING.map(([r, c], i) => <rect key={i} x={c + 0.05} y={r + 0.05} width="0.9" height="0.9" rx="0.18" fill={i % 13 === 0 ? COLORS[i / 13] : "#F8E9D2"} opacity={i % 13 === 0 ? 0.9 : 0.86} />)}
        {STARS.map((i) => <path key={i} transform={`translate(${RING[i][1] + 0.5} ${RING[i][0] + 0.5}) scale(0.34)`} d="M0-1 .29-.36 1-.31.46.15.62.85 0 .47-.62.85-.46.15-1-.31-.29-.36Z" fill="#B45309" />)}
        {[0, 1, 2, 3].map((seat) => [0, 1, 2, 3, 4].map((i) => <rect key={`${seat}${i}`} x={lane(seat, i)[1] + 0.05} y={lane(seat, i)[0] + 0.05} width="0.9" height="0.9" rx="0.18" fill={COLORS[seat]} opacity="0.75" />))}
        {["M6 6 7.5 7.5 6 9Z", "M6 6 7.5 7.5 9 6Z", "M9 6 7.5 7.5 9 9Z", "M6 9 7.5 7.5 9 9Z"].map((d, i) => <path key={d} d={d} fill={COLORS[i]} opacity="0.85" />)}
        {all.map((a) => {
          const [dx, dy] = spread(a);
          const on = a.who === game.me && can.includes(a.t);
          const color = COLORS[s.seats[a.who]];
          return (
            <g key={`${a.who}-${a.t}`} data-token={on ? a.t : undefined} role={on ? "button" : undefined} aria-label={on ? `حرّك القطعة ${a.t + 1}` : undefined} onClick={on && !busy ? () => void move({ do: "move", token: a.t }) : undefined} style={{ transform: `translate(${a.at[1] + 0.5 + dx}px, ${a.at[0] + 0.5 + dy}px)`, transition: "transform .35s", cursor: on ? "pointer" : "default" }}>
              {on && <circle r="0.62" fill="none" stroke="#fff" strokeWidth="0.1" className="animate-pulse" />}
              {/* قطعة على شكل جمرة - a piece shaped like an ember */}
              <path d="M0-.52C.2-.3.42-.12.42.13A.42.42 0 0 1-.42.13C-.42-.12-.2-.3 0-.52Z" fill={color} stroke="#0B0F1A" strokeWidth="0.09" />
              <circle cy="0.12" r="0.15" fill="#FFF7ED" />
              {on && <circle r="0.75" fill="transparent" />}
            </g>
          );
        })}
      </svg>
      <div className="flex w-full max-w-[420px] flex-col gap-3 min-[820px]:w-[230px]">
        {s.players.map((p, i) => !p.left && (
          <div key={p.id} className="flex items-center gap-2 rounded-xl border px-3 py-2" style={{ borderColor: s.turn === i && s.phase === "play" ? COLORS[s.seats[i]] : "#2A3347", background: s.turn === i ? `${COLORS[s.seats[i]]}22` : undefined }}>
            <span className="h-4 w-4 rounded-full" style={{ background: COLORS[s.seats[i]] }} />
            <b className="min-w-0 flex-1 truncate text-[16px] text-white">{p.name}{i === game.me && " (انت)"}</b>
            <span className="font-numbers text-[14px] text-gray-300">🏠 {s.tokens[i].filter((x) => x === 56).length}/4</span>
          </div>
        ))}
        <div className="flex min-h-[64px] items-center justify-center gap-3">
          {s.last && <Dice key={game.v} n={s.last.dice} color={COLORS[s.seats[s.last.by]] ?? "#fff"} />}
          {mine && s.dice === null && <button type="button" data-roll disabled={busy} onClick={() => void move({ do: "roll" })} className={`${btnMain} min-h-[56px] flex-1 text-[18px]`}>🎲 ارمي</button>}
        </div>
        <p role="status" className="min-h-[24px] text-center text-[15px] font-bold text-gray-300">{mine && s.dice !== null ? "اختار القطعة" : s.note ?? (mine ? "دورك" : s.phase === "play" ? `دور ${s.players[s.turn].name}` : "")}</p>
      </div>
    </div>
  );
}
