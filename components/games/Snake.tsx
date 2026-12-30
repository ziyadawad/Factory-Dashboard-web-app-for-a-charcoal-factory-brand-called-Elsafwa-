"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LobbyData } from "@/lib/games/types";
import { btnMain, postJson } from "../control/ui";

const N = 20;
type P = [number, number];
const DIRS: Record<string, P> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
const START = (): P[] => [[10, 10], [9, 10], [8, 10]];
const drop = (snake: P[]): P => {
  const free = Array.from({ length: N * N }, (_, i): P => [i % N, Math.floor(i / N)]).filter(([x, y]) => !snake.some((s) => s[0] === x && s[1] === y));
  return free[Math.floor(Math.random() * free.length)];
};

export default function Snake({ api, scores: first }: { api: string; scores: LobbyData["scores"] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const g = useRef({ snake: START(), food: [15, 10] as P, dir: [1, 0] as P, turns: [] as P[] });
  const [state, setState] = useState<"ready" | "on" | "over">("ready");
  const [score, setScore] = useState(0);
  const [scores, setScores] = useState(first);
  const draw = useCallback(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const c = ctx.canvas.width / N;
    ctx.fillStyle = "#10151F";
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.fillStyle = "#161D2A";
    for (let i = 0; i < N * N; i++) if ((i + Math.floor(i / N)) % 2) ctx.fillRect((i % N) * c, Math.floor(i / N) * c, c, c);
    const { snake, food, dir } = g.current;
    ctx.fillStyle = "#F97316";
    ctx.beginPath();
    ctx.arc((food[0] + 0.5) * c, (food[1] + 0.5) * c, c * 0.38, 0, 7);
    ctx.fill();
    ctx.fillStyle = "#FDE68A";
    ctx.beginPath();
    ctx.arc((food[0] + 0.42) * c, (food[1] + 0.4) * c, c * 0.13, 0, 7);
    ctx.fill();
    snake.forEach(([x, y], i) => {
      ctx.fillStyle = i ? (i % 2 ? "#22C55E" : "#16A34A") : "#86EFAC";
      ctx.beginPath();
      ctx.arc((x + 0.5) * c, (y + 0.5) * c, c * (i ? 0.46 : 0.5), 0, 7);
      ctx.fill();
    });
    const [hx, hy] = snake[0];
    ctx.fillStyle = "#0B0F1A";
    for (const k of [-1, 1]) {
      ctx.beginPath();
      ctx.arc((hx + 0.5 + dir[0] * 0.15 + dir[1] * 0.2 * k) * c, (hy + 0.5 + dir[1] * 0.15 + dir[0] * 0.2 * k) * c, c * 0.08, 0, 7);
      ctx.fill();
    }
  }, []);
  useEffect(draw, [draw]);
  const start = useCallback(() => {
    g.current = { snake: START(), food: [15, 10], dir: [1, 0], turns: [] };
    setScore(0);
    setState("on");
  }, []);
  const turn = useCallback((d: P) => {
    const { turns, dir } = g.current;
    const last = turns[turns.length - 1] ?? dir;
    if (turns.length < 3 && last[0] * d[0] + last[1] * d[1] === 0) turns.push(d);
  }, []);
  useEffect(() => {
    if (state !== "on") return;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      const s = g.current;
      s.dir = s.turns.shift() ?? s.dir;
      const head: P = [s.snake[0][0] + s.dir[0], s.snake[0][1] + s.dir[1]];
      const ate = head[0] === s.food[0] && head[1] === s.food[1];
      const body = ate ? s.snake : s.snake.slice(0, -1);
      if (head[0] < 0 || head[1] < 0 || head[0] >= N || head[1] >= N || body.some((b) => b[0] === head[0] && b[1] === head[1])) return setState("over");
      s.snake = [head, ...body];
      if (ate) {
        setScore(s.snake.length - 3);
        s.food = drop(s.snake);
      }
      draw();
      timer = setTimeout(step, Math.max(70, 150 - s.snake.length * 2));
    };
    timer = setTimeout(step, 200);
    return () => clearTimeout(timer);
  }, [state, draw]);
  const over = state === "over";
  useEffect(() => {
    if (over && score > 0) postJson<{ scores: LobbyData["scores"] }>(api, { action: "snake", score }).then((r) => setScores(r.scores), () => undefined);
  }, [over, score, api]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const d = DIRS[e.key];
      if (d) {
        e.preventDefault();
        e.stopPropagation(); // الأسهم بتقلب صفحات الداشبورد - the arrows also turn the dashboard's pages
        turn(d);
      } else if ((e.key === " " || e.key === "Enter") && state !== "on") {
        e.preventDefault();
        start();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [state, start, turn]);
  const touch = useRef<P | null>(null);
  return (
    <div data-snake className="flex flex-col items-center gap-4 min-[820px]:flex-row min-[820px]:items-start min-[820px]:justify-center">
      <div className="relative w-full max-w-[min(480px,56vh)] touch-none max-[819px]:max-w-[400px]"
        onPointerDown={(e) => (touch.current = [e.clientX, e.clientY])}
        onPointerMove={(e) => {
          if (!touch.current) return;
          const [dx, dy] = [e.clientX - touch.current[0], e.clientY - touch.current[1]];
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 22) return;
          turn(Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)]);
          touch.current = [e.clientX, e.clientY];
        }}
        onPointerUp={() => (touch.current = null)}>
        <canvas ref={canvas} width={600} height={600} className="block w-full rounded-2xl border border-cardBorder" />
        {state !== "on" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-2xl bg-black/60">
            {over && <b className="text-[22px] text-white">خبطت! <span className="font-numbers text-brandOrange">{score}</span></b>}
            <button type="button" data-snake-start onClick={start} className={`${btnMain} min-h-[52px] px-8 text-[18px]`}>{over ? "🔁 تاني" : "▶️ ابدأ"}</button>
            <span className="text-[14px] text-gray-300">الأسهم، أو اسحب بصباعك</span>
          </div>
        )}
      </div>
      <div className="w-full max-w-[400px] min-[820px]:w-[220px]">
        <p className="mb-3 text-center text-[17px] font-bold text-white">النتيجة <span data-score className="font-numbers text-[26px] text-brandOrange">{score}</span></p>
        <b className="text-[16px] text-gray-300">🏆 أعلى نتيجة</b>
        <ol className="mt-1 flex flex-col">{scores.map((x, i) => <li key={x.id} className="flex justify-between border-b border-cardBorder py-1.5 text-[15px] text-gray-200"><span>{["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} {x.name}</span><b className="font-numbers">{x.score}</b></li>)}{!scores.length && <li className="py-2 text-gray-400">لسه محدش لعب</li>}</ol>
      </div>
    </div>
  );
}
