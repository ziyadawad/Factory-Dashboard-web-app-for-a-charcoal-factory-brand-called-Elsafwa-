// 🎮 شكل الألعاب: الحالة كلها في صف واحد صغير، والسيرفر بس هو اللي بيلعب (النرد والتوزيع والحساب)
// The games' shapes: the whole state is one small row, and only the server plays (the dice, the deal, the scoring)
export type GameKind = "ludo" | "cards" | "words";
export type CardGame = "basra" | "komi" | "shayeb";
export interface GamePlayer { id: string; name: string; left?: true }
interface Base {
  kind: GameKind;
  host: string;
  players: GamePlayer[];
  invited: string[];
  phase: "lobby" | "play" | "over";
  turn: number; // ترتيب اللي عليه الدور - whose turn (index in players)
  turnAt: number;
  winners?: string[];
  note?: string; // آخر حاجة حصلت - what just happened
}
export interface LudoState extends Base {
  kind: "ludo";
  seats: number[]; // لون كل لاعب 0..3 - each player's color
  tokens: number[][]; // -1 = في البيت، 0..50 الطريق، 51..55 الممر، 56 وصل - home, the ring, the home column, arrived
  dice: number | null;
  last: { by: number; dice: number } | null;
  sixes: number;
}
export interface CardsState extends Base {
  kind: "cards";
  dealer: number;
  dealt: boolean; // الموزع وزّع، ولسه هيختار اللعبة - dealt, the game isn't picked yet
  game: CardGame | null;
  deck: number[];
  hands: number[][];
  table: number[];
  won: number[]; // كروت كل لاعب (عدد) - cards each has taken
  basras: number[];
  komi: number; // مين معاه الكومي (-1 = لسه) - who took the 7♦
  scores: number[];
  lastTaker: number;
  hand: number; // رقم التوزيعة - the hand's number
  lastPlay: { by: number; card: number; took: number[]; basra?: true } | null;
  between: boolean; // التوزيعة خلصت ومستنيين اللي بعدها - the hand ended, waiting for the next
  round?: { won: number[]; points: number[] };
}
export interface WordsState extends Base {
  kind: "words";
  round: number;
  letter: string;
  used: string;
  stage: "write" | "collect" | "vote" | "scores";
  endsAt: number;
  answers: Record<string, string[]>;
  votes: Record<string, string[]>; // "لاعب|خانة" ← مين رافضها - "player|column" → who rejects it
  ready: string[];
  points: Record<string, number[]>;
  scores: Record<string, number>;
}
export type GameState = LudoState | CardsState | WordsState;
export type GameMove = { do: string; [k: string]: unknown };
export class GameError extends Error {}

export const GAME_INFO: Record<GameKind, { title: string; icon: string; min: number; max: number; hint: string }> = {
  ludo: { title: "لودو", icon: "🎲", min: 2, max: 4, hint: "2 – 4 لاعيبة" },
  cards: { title: "كوتشينة", icon: "🃏", min: 2, max: 6, hint: "بصرة · شايب · كومي — 2 – 6" },
  words: { title: "بنك الكلمات", icon: "👥", min: 3, max: 7, hint: "اسم · حيوان · نبات · جماد · بلاد — 3 – 7" },
};
export const WORD_COLUMNS = ["اسم", "حيوان", "نبات", "جماد", "بلاد"];
export const WORD_ROUNDS = 5;
export const SKIP_AFTER_MS = 45_000; // اللي سرحان: أي حد يعدّي دوره - someone away: anyone may pass their turn
export const IDLE_MS = 10 * 60_000; // لعبة واقفة = بتتقفل وبتتمسح - an idle game closes and is deleted
export interface GameView { id: string; v: number; now: number; me: number; state: GameState; counts?: { hands: number[]; deck: number }; movable?: number[] }
export interface LobbyData {
  me: string;
  games: { id: string; kind: GameKind; host: string; names: string[]; phase: GameState["phase"]; mine: boolean }[];
  people: { id: string; name: string; photo: string | null; online: boolean }[];
  scores: { id: string; name: string; score: number }[];
}
