"use client";

import { rankOf, suitOf, TARGET } from "@/lib/games/cards";
import type { CardGame, CardsState, GameMove, GameView } from "@/lib/games/types";
import { btnMain, btnPlain } from "../control/ui";

const RANK = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const SUIT = ["M0-9C5-4 9-1 9 3 9 7 4 8 1.5 5.5L3 9H-3L-1.5 5.5C-4 8-9 7-9 3-9-1-5-4 0-9Z", "M0 9C-6 4-9 1-9-3-9-7-4-9 0-5 4-9 9-7 9-3 9 1 6 4 0 9Z", "M0-10 7 0 0 10-7 0Z", "M0-9A4.3 4.3 0 0 1 3.6-2.6 4.3 4.3 0 1 1 1.6 4.4L3 9H-3L-1.6 4.4A4.3 4.3 0 1 1-3.6-2.6 4.3 4.3 0 0 1 0-9Z"];
const NAME = ["بستوني", "قلب", "ديناري", "سباتي"];
const TITLE: Record<CardGame, { name: string; hint: string }> = {
  basra: { name: "بصرة", hint: `الولد بيلمّ الأرض، البصرة 10، أكتر كروت 30 — لحد ${TARGET}` },
  komi: { name: "كومي", hint: `الـ7 ديناري بس بيلمّ الأرض وبـ10، أكتر كروت 30 — لحد ${TARGET}` },
  shayeb: { name: "شايب", hint: "اسحب من اللي بعدك وطلّع الأزواج — اللي يفضل معاه الشايب خسر" },
};
// رسمة الولد والبنت والشايب بتاعتنا: برنيطة ووردة وتاج - our own jack, queen and king: a cap, a flower and a crown
const FACE = ["M-10 3C-10-7 10-7 10 3Z M-13 3H13V6H-13Z", "M0-3A4 4 0 1 1 .1-3Z M-7-4A4 4 0 1 1-6.9-4Z M7-4A4 4 0 1 1 7.1-4Z M-4-10A4 4 0 1 1-3.9-10Z M4-10A4 4 0 1 1 4.1-10Z M-1-2H1V10H-1Z", "M-11 7V-5L-5 0 0-9 5 0 11-5V7Z"];

export function PlayingCard({ card, back = false, small = false, onClick, disabled, glow }: { card?: number; back?: boolean; small?: boolean; onClick?: () => void; disabled?: boolean; glow?: boolean }) {
  const [r, s] = card === undefined ? [1, 0] : [rankOf(card), suitOf(card)];
  const color = s === 1 || s === 2 ? "#DC2626" : "#1F2937";
  const Tag = onClick ? "button" : "span";
  return (
    <Tag {...(onClick ? { type: "button" as const, onClick, disabled } : {})} data-card={back ? undefined : card} aria-label={back ? "كارت مقلوب" : `${RANK[r - 1]} ${NAME[s]}`} className={`inline-block shrink-0 transition-transform ${small ? "w-[46px]" : "w-[64px] min-[700px]:w-[74px]"} ${onClick && !disabled ? "hover:-translate-y-2 active:scale-95" : ""} ${glow ? "-translate-y-1 drop-shadow-[0_0_8px_#F97316]" : ""}`}>
      <svg viewBox="0 0 60 84" className="block w-full" style={{ direction: "ltr" }} aria-hidden>
        <rect x="1" y="1" width="58" height="82" rx="8" fill={back ? "#1E2536" : "#FFFBF5"} stroke={back ? "#F97316" : "#CBD5E1"} strokeWidth="2" />
        {back ? (
          <>
            {[14, 28, 42, 56, 70].map((y) => [15, 30, 45].map((x) => <path key={`${x}${y}`} transform={`translate(${x} ${y}) scale(.45)`} d={SUIT[2]} fill="#F97316" opacity=".55" />))}
          </>
        ) : (
          <g fill={color}>
            <text x="6" y="19" fontSize="17" fontWeight="800" fontFamily="inherit" letterSpacing="-1">{RANK[r - 1]}</text>
            <path transform="translate(12 28) scale(.6)" d={SUIT[s]} />
            <path transform={`translate(34 ${r > 10 ? 62 : 52}) scale(${r > 10 ? 1.05 : 1.7})`} d={SUIT[s]} />
            {r > 10 && <path transform="translate(35 38) scale(1.1)" d={FACE[r - 11]} opacity=".9" />}
          </g>
        )}
      </svg>
    </Tag>
  );
}

export default function CardTable({ game, state: s, busy, move }: { game: GameView; state: CardsState; busy: boolean; move: (m: GameMove) => Promise<boolean> }) {
  const mine = s.turn === game.me && s.phase === "play" && !s.between;
  const counts = game.counts!;
  const from = game.movable?.[0] ?? -1;
  const hand = s.hands[game.me] ?? [];
  const dealer = s.players[s.dealer]?.name;
  return (
    <div data-cards className="flex flex-col gap-4">
      <div className="flex flex-wrap justify-center gap-2">
        {s.players.map((p, i) => !p.left && (
          <span key={p.id} className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-[15px] ${s.turn === i && s.phase === "play" && s.game && !s.between ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder text-gray-300"}`}>
            <b>{p.name}{i === game.me && " (انت)"}</b>
            {s.dealt && <span className="font-numbers text-[13px]">🂠 {counts.hands[i]}</span>}
            {s.game && s.game !== "shayeb" && <b className="font-numbers text-brandOrange">{s.scores[i]}</b>}
          </span>
        ))}
      </div>
      <div className="flex min-h-[230px] flex-col items-center justify-center gap-4 rounded-[28px] border border-emerald-900 bg-[radial-gradient(circle_at_center,#14532D_0%,#0B2E1C_75%)] p-4">
        {!s.game ? (
          <>
            <div className="relative h-[110px] w-[90px]">{[0, 1, 2, 3].map((i) => <span key={i} className="absolute" style={{ insetInlineStart: i * 4, top: i * 3 }}><PlayingCard back /></span>)}</div>
            {!s.dealt ? (
              s.dealer === game.me ? <button type="button" data-deal disabled={busy} onClick={() => void move({ do: "deal" })} className={`${btnMain} min-h-[50px] px-8`}>🃏 وزّع</button> : <p className="text-[17px] text-emerald-100">{dealer} بيوزّع…</p>
            ) : s.dealer === game.me ? (
              <div className="grid w-full max-w-[760px] gap-2 min-[620px]:grid-cols-3">
                {(Object.keys(TITLE) as CardGame[]).map((g) => <button key={g} type="button" data-pick={g} disabled={busy} onClick={() => void move({ do: "pick", game: g })} className="rounded-2xl border border-emerald-300/40 bg-black/30 px-4 py-3 text-start hover:bg-black/50"><b className="block text-[19px] text-white">{TITLE[g].name}</b><span className="text-[13px] leading-snug text-emerald-100/80">{TITLE[g].hint}</span></button>)}
              </div>
            ) : (
              <p className="text-[17px] text-emerald-100">الكروت اتوزعت — {dealer} بيختار اللعبة</p>
            )}
          </>
        ) : s.between || (s.phase === "over" && s.game !== "shayeb") ? (
          <div className="w-full max-w-[460px] text-[16px] text-emerald-50">
            {s.players.map((p, i) => !p.left && <p key={p.id} className="flex justify-between border-b border-white/10 py-1.5"><b>{p.name}</b><span className="font-numbers">🂠 {s.round?.won[i]} · +{s.round?.points[i]} = <b className="text-white">{s.scores[i]}</b></span></p>)}
            {s.phase === "play" && <button type="button" data-next-hand disabled={busy} onClick={() => void move({ do: "next" })} className={`${btnMain} mt-4 min-h-[48px] w-full`}>🃏 التوزيعة اللي بعدها</button>}
          </div>
        ) : s.game === "shayeb" ? (
          from >= 0 && s.phase === "play" ? (
            <>
              <p className="text-[16px] font-bold text-emerald-50">{mine ? `اسحب كارت من ${s.players[from].name}` : `${s.players[s.turn].name} بيسحب من ${s.players[from].name}`}</p>
              <div dir="ltr" className="flex max-w-full flex-wrap justify-center gap-1.5">{Array.from({ length: counts.hands[from] }, (_, i) => <PlayingCard key={i} back small onClick={mine ? () => void move({ do: "draw", at: i }) : undefined} disabled={busy} />)}</div>
            </>
          ) : <p className="text-[18px] font-bold text-emerald-50">{s.note}</p>
        ) : (
          <>
            <div dir="ltr" data-floor className="flex max-w-full flex-wrap justify-center gap-2">
              {s.table.map((c) => <PlayingCard key={c} card={c} glow={s.lastPlay?.card === c} />)}
              {!s.table.length && <p dir="rtl" className="py-8 text-emerald-100/70">الأرض فاضية</p>}
            </div>
            {s.lastPlay && s.lastPlay.took.length > 0 && <p className="flex flex-wrap items-center justify-center gap-2 text-[14px] text-emerald-100">{s.players[s.lastPlay.by].name} لمّ بـ <PlayingCard small card={s.lastPlay.card} /></p>}
          </>
        )}
      </div>
      <p role="status" className="min-h-[24px] text-center text-[16px] font-bold text-gray-200">{s.game && s.note ? s.note : s.game && s.phase === "play" && !s.between ? (mine ? (s.game === "shayeb" ? "دورك تسحب" : "دورك — اختار كارت") : `دور ${s.players[s.turn].name}`) : ""}</p>
      {s.game && hand.length > 0 && !s.between && (
        <div dir="ltr" data-hand className="flex flex-wrap justify-center gap-2">
          {[...hand].sort((a, b) => rankOf(a) - rankOf(b)).map((c) => <PlayingCard key={c} card={c} small={hand.length > 8} onClick={mine && s.game !== "shayeb" ? () => void move({ do: "play", card: c }) : undefined} disabled={busy} />)}
        </div>
      )}
      {s.dealt && !s.game && <div className="flex justify-center gap-2">{[0, 1, 2, 3].map((i) => <PlayingCard key={i} back />)}</div>}
      {s.game && <details className="text-center text-[14px] text-gray-400"><summary className={`${btnPlain} cursor-pointer list-none`}>📖 {TITLE[s.game].name}</summary><p className="pt-2">{TITLE[s.game].hint}</p></details>}
    </div>
  );
}
