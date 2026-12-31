"use client";

// 🎚️ مخفي / مشاهدة / تحكم لكل صفحة ولكل قسم في إدارة المصنع، وحسابات أبلكيشن البيع لكل مستخدم. بيغيّر المسودة بس، والحفظ من اللوحة
// Hidden / view / control for each page and each control-page section, and each user's sales app accounts. Only edits the draft
import { SCREEN_IDS, SELL_ACCOUNTS, type ScreenId } from "@/lib/access";
import { ACTIONS, MANAGE, READY_ACTIONS, SCREEN_ACTIONS, SECTIONS, type ActionId, type ManageId, type SectionId } from "@/lib/perms";
import type { Draft, RoleBase } from "@/lib/roles";
import { btnPlain } from "./ui";

export type Level = "hidden" | "view" | "manage";
const LEVELS: { id: Level; label: string; on: string }[] = [
  { id: "hidden", label: "🚫 مخفي", on: "bg-gray-600 text-white" },
  { id: "view", label: "👁️ مشاهدة", on: "bg-sky-600 text-white" },
  { id: "manage", label: "✏️ تحكم", on: "bg-green-700 text-white" },
];
const setActions = (d: Draft, ids: ActionId[], on: boolean | ((id: ActionId) => boolean)) => ({ ...d.actions, ...Object.fromEntries(ids.map((a) => [a, typeof on === "function" ? on(a) : on])) });

// ===== صفحة - a page =====
export const screenActions = (s: ScreenId) => SCREEN_ACTIONS[s] ?? [];
// null = شوية عمليات مسموحة وشوية لأ - null = some actions allowed and some not
export function screenLevel(d: Draft, s: ScreenId): Level | null {
  if (!d.screens[s]) return "hidden";
  const on = screenActions(s).filter((a) => d.actions[a]).length;
  return on === 0 ? "view" : on === screenActions(s).length ? "manage" : null;
}
export const withScreen = (d: Draft, s: ScreenId, to: Level): Draft => ({ ...d, screens: { ...d.screens, [s]: to !== "hidden" }, actions: setActions(d, screenActions(s), to === "manage") });

// ===== قسم في إدارة المصنع - a control-page section =====
const CONTROL_SECTIONS = SECTIONS.filter((s) => s.screen === "control" && s.id !== "control.users").map((s) => s.id);
export function controlLevel(d: Draft, id: ManageId): Level {
  const shown = d.control && (id === "control.reports" ? READY_ACTIONS.some((a) => d.actions[a]) : !d.hide.has(id));
  return !shown ? "hidden" : d.manage.has(id) ? "manage" : "view";
}
export function withControlLevel(d: Draft, u: RoleBase, id: ManageId, to: Level): Draft {
  const hide = new Set<SectionId>(d.hide);
  const manage = new Set(d.manage);
  let actions = d.actions;
  // الصفحة كانت مقفولة: بتتفتح على القسم ده بس - the page was closed: it opens with this section only
  if (!d.control) {
    CONTROL_SECTIONS.forEach((s) => hide.add(s));
    actions = setActions(d, READY_ACTIONS, false);
  }
  if (id === "control.reports") {
    if (to === "hidden") actions = { ...actions, ...Object.fromEntries(READY_ACTIONS.map((a) => [a, false])) };
    else if (!READY_ACTIONS.some((a) => actions[a])) actions = { ...actions, ...Object.fromEntries(READY_ACTIONS.map((a) => [a, true])) };
  } else if (to === "hidden") hide.add(id);
  else hide.delete(id);
  if (to === "manage") manage.add(id);
  else manage.delete(id);
  const next: Draft = { ...d, control: true, hide, manage, actions };
  return MANAGE.some((m) => controlLevel(next, m.id) !== "hidden") ? next : closed(next, u);
}
// مفيش ولا قسم ظاهر = الصفحة نفسها مقفولة - no section left = the page itself is closed
const closed = (d: Draft, u: RoleBase): Draft => ({
  ...d, control: false, manage: new Set(), hide: new Set(Array.from(d.hide).filter((s) => !s.startsWith("control."))), actions: setActions(d, READY_ACTIONS, (a) => u.actions[a]),
});
// 🙈 كله مخفي: وبعدها يتفتح اللي عايزينه بس - everything hidden, then only what is wanted is opened
export const allHidden = (d: Draft, u: RoleBase): Draft =>
  closed({ ...SCREEN_IDS.reduce((x, s) => withScreen(x, s, "hidden"), d), admin: false, sells: new Set() }, u);

export function LevelPicker({ value, label, hint, readOnly, noManage = false, changed = false, id, onChange }: { value: Level | null; label: string; hint?: string; readOnly: boolean; noManage?: boolean; changed?: boolean; id: string; onChange: (to: Level) => void }) {
  const list = noManage ? LEVELS.slice(0, 2) : LEVELS;
  return (
    <div data-level={id} data-value={value ?? "mixed"} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-cardBorder bg-background/50 px-3 py-2">
      <span className="min-w-[150px] flex-1 leading-snug">
        <b className="text-[16px] text-white">{label}</b>
        {changed && <span className="ms-1.5 rounded-full bg-brandOrange/15 px-1.5 text-[11px] font-bold text-brandOrange">متغير</span>}
        {value === null && <span className="ms-1.5 whitespace-nowrap rounded-full bg-amber-400/15 px-1.5 text-[12px] font-bold text-amber-200">بعض العمليات بس</span>}
        {hint && <span className="block text-[13px] text-gray-400">{hint}</span>}
      </span>
      <span role="radiogroup" aria-label={label} className="flex shrink-0 overflow-hidden rounded-xl border border-cardBorder max-[639px]:w-full">
        {list.map((l) => (
          <button key={l.id} type="button" role="radio" aria-checked={value === l.id} disabled={readOnly} data-to={l.id} onClick={() => onChange(l.id)} className={`min-h-[44px] whitespace-nowrap px-3 text-[14px] font-bold transition-colors max-[639px]:flex-1 max-[639px]:px-1.5 ${value === l.id ? l.on : "bg-background/40 text-gray-300 enabled:hover:bg-cardBorder"}`}>
            {l.label}
          </button>
        ))}
      </span>
    </div>
  );
}

export function ControlLevels({ d, base, u, readOnly, onChange }: { d: Draft; base: Draft; u: RoleBase; readOnly: boolean; onChange: (d: Draft) => void }) {
  return (
    <div data-control-levels className="flex flex-col gap-1.5">
      <p className="text-[14px] text-gray-400">👥 «المستخدمين والصلاحيات» للأدمن بس، ومش بيظهر لحد تاني.</p>
      <div className="grid grid-cols-1 gap-1.5 min-[900px]:grid-cols-2">
        {MANAGE.map((m) => (
          <LevelPicker key={m.id} id={m.id} value={controlLevel(d, m.id)} label={m.title} hint={`تحكم = ${m.hint}`} readOnly={readOnly} changed={controlLevel(d, m.id) !== controlLevel(base, m.id)} onChange={(to) => onChange(withControlLevel(d, u, m.id, to))} />
        ))}
      </div>
    </div>
  );
}

// 🧾 الحسابات اللي بتظهرله في أبلكيشن البيع - the accounts shown to this user in the sales app
export function SellAccounts({ d, readOnly, onChange }: { d: Draft; readOnly: boolean; onChange: (d: Draft) => void }) {
  const all = SELL_ACCOUNTS.length === d.sells.size;
  const set = (ids: string[]) => onChange({ ...d, sells: new Set(ids) });
  return (
    <div data-sell-accounts className="flex flex-col gap-2">
      <p className="text-[14px] text-gray-400">بيظهرله في الأبلكيشن الحسابات المتعلّم عليها بس، والباقي السيرفر بيرفضه. من غير ولا حساب = كارت البيع مش بيظهرله.</p>
      <div className="flex flex-wrap gap-2">
        {SELL_ACCOUNTS.map((a) => {
          const on = d.sells.has(a.id);
          return (
            <button key={a.id} type="button" role="checkbox" aria-checked={on} data-sell-account={a.id} disabled={readOnly} onClick={() => set(on ? Array.from(d.sells).filter((x) => x !== a.id) : [...Array.from(d.sells), a.id])} className={`min-h-[44px] rounded-xl border px-4 text-[16px] font-bold ${on ? "border-statusGreen bg-statusGreen/15 text-white" : "border-cardBorder bg-background/50 text-gray-400 enabled:hover:border-gray-500"}`}>
              {on ? "☑️" : "⬜"} {a.name}
            </button>
          );
        })}
        {!readOnly && <button type="button" onClick={() => set(all ? [] : SELL_ACCOUNTS.map((a) => a.id))} className={`${btnPlain} min-h-[44px]`}>{all ? "شيل الكل" : "اختار الكل"}</button>}
      </div>
    </div>
  );
}

// العمليات اللي ليها صفحة: بتظهر تحت صفحتها - actions that belong to a page are listed under it
export const actionsUnder = (s: ScreenId) => screenActions(s).map((id) => ACTIONS.find((a) => a.id === id)!);
