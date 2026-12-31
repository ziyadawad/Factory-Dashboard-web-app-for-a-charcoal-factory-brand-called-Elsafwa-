"use client";

// 👥 المستخدمين والصلاحيات: كارت لكل واحد بدوره، والضغط بيفتح دوره وصلاحياته (الأدمن والأدمن التاني بيعدّلوا، والباقي مشاهدة بس). بيتخزن الفرق عن
// الافتراضي بس، والسيرفر هو اللي بيمنع. الباسوردات والأرقام السرية مش هنا خالص (في Vercel بس)
// Users and permissions: a card each; a tap opens their permissions (the admin edits, the others only view). Only the
// difference from the default is stored, and the server enforces it. Passwords and PINs are never here (Vercel only)
import { useEffect, useRef, useState } from "react";
import { SCREENS, SCREEN_IDS, type ScreenId } from "@/lib/access";
import type { ControlPayload, ControlUser } from "@/lib/control-types";
import { isReadyAction } from "@/lib/ready-departments";
import { ACTIONS, SECTIONS, type SectionId } from "@/lib/perms";
import RepTools from "./RepTools";
import RolePill from "./RolePill";
import { actionsUnder, allHidden, ControlLevels, controlLevel, LevelPicker, screenLevel, SellAccounts, withScreen } from "./PermLevels";
import PhotoPicker from "../profile/PhotoPicker";
import { applyRole, draftOf, roleOf, ROLES, roleTitle, sameDraft, toControl, type Draft, type RoleId } from "@/lib/roles";
import { moved, useReorder } from "./useReorder";
import { Avatar, btnGreen, btnMain, btnPlain, btnRed, card, errorText, field, LOGO_USER, Modal, postJson, Toggle, when } from "./ui";

const status = (u: ControlUser) => (u.control.off ? "⛔ متوقف" : u.online ? "🟢 أونلاين" : u.seen ? `آخر ظهور ${when(u.seen)}` : "أوفلاين");
const changesOf = (u: ControlUser) => Object.keys(u.control.screens ?? {}).length + (u.control.hide?.length ?? 0) + Object.keys(u.control.actions ?? {}).length + (u.control.manage?.length ?? 0) + (u.control.sells ? 1 : 0);

export default function UsersTab({ data, first, onChanged, onMessage }: { first: string | null; data: ControlPayload; onChanged: () => Promise<unknown>; onMessage: ((id: string) => void) | null }) {
  const [openId, setOpenId] = useState<string | null>(first);
  const [sorting, setSorting] = useState(false);
  const opened = data.users.find((u) => u.id === openId) ?? null;
  return (
    <div className="flex flex-col gap-4">
      {/* 🔀 ⬆️⬇️ والسحب في وضع الترتيب بس، عشان الاسم ياخد الكارت كله - ⬆️⬇️ and dragging only in the sort mode, so the name gets the whole card */}
      {data.primary && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" aria-pressed={sorting} onClick={() => setSorting((v) => !v)} className={sorting ? btnGreen : btnPlain}>{sorting ? "✅ خلصت الترتيب" : "🔀 ترتيب"}</button>
          {sorting && <p className="min-w-0 flex-1 basis-[260px] text-[14px] text-gray-400">اسحب الكارت (على الموبايل: ضغطة مطوّلة وبعدين اسحب) أو ⬆️⬇️. نفس الترتيب بيظهر في كل قوايم المستخدمين.</p>}
        </div>
      )}
      <Group id="users" title="🖥️ مستخدمين الداشبورد" list={data.users.filter((u) => u.kind !== "rep")} canOrder={data.primary && sorting} onOpen={setOpenId} onChanged={onChanged} />
      {data.admin && <RepTools onChanged={onChanged} />}
      <Group id="reps" title="📱 تطبيق المناديب" list={data.users.filter((u) => u.kind === "rep")} canOrder={data.primary && sorting} onOpen={setOpenId} onChanged={onChanged} />
      {opened && <UserPanel key={opened.id} u={opened} admin={data.admin} me={opened.id === data.me} onClose={() => setOpenId(null)} onChanged={onChanged} onMessage={onMessage && opened.id !== data.me ? () => onMessage(opened.id) : null} />}
    </div>
  );
}

// مجموعة بترتيبها: الترتيب بيتحفظ لوحده بعد السحب، وبعد ⬆️⬇️ بلحظة (كذا ضغطة = حفظة واحدة وسطر واحد في السجل)
// One group in its order: saved on its own after a drop, and a moment after ⬆️⬇️ (several taps = one save and one log line)
const SETTLE_MS = 900;
function Group({ id, title, list, canOrder, onOpen, onChanged }: { id: "users" | "reps"; title: string; list: ControlUser[]; canOrder: boolean; onOpen: (id: string) => void; onChanged: () => Promise<unknown> }) {
  const [local, setLocal] = useState<string[] | null>(null); // null = ترتيب السيرفر - null = the server's order
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const pending = useRef<string[] | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const run = useRef(Promise.resolve());
  const byId = new Map(list.map((u) => [u.id, u]));
  const server = list.map((u) => u.id);
  const ids = local && local.length === server.length && local.every((x) => byId.has(x)) ? local : server;

  const save = () => {
    clearTimeout(timer.current);
    // حفظة ورا حفظة، والأخيرة هي اللي بتفضل - one save after another; the last one stays
    run.current = run.current.then(async () => {
      const next = pending.current;
      if (!next) return;
      pending.current = null;
      try {
        await postJson("/api/control", { action: "order", group: id, ids: next });
        await onChanged();
        if (!pending.current) setLocal(null);
        setNote({ ok: true, text: "✅ الترتيب اتحفظ" });
      } catch (e) {
        if (!pending.current) setLocal(null);
        setNote({ ok: false, text: `الترتيب ما اتحفظش — ${errorText(e)}` });
      }
    });
  };
  const saveNow = useRef(save);
  saveNow.current = save;
  // خرج من التاب قبل الحفظ: بيتحفظ - left the tab before the save: it is saved
  useEffect(() => () => void (pending.current && saveNow.current()), []);
  const place = (next: string[]) => {
    pending.current = next;
    setLocal(next);
    setNote(null);
  };
  const nudge = (u: string, by: number) => {
    const next = moved(ids, u, ids.indexOf(u) + by);
    if (next === ids) return;
    place(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => saveNow.current(), SETTLE_MS);
  };
  const drag = useReorder({ ids, enabled: canOrder, onMove: place, onDrop: () => pending.current && save() });
  const arrow = "grid h-11 w-11 place-items-center rounded-xl border border-cardBorder bg-background/50 text-[18px] hover:border-brandOrange/60 disabled:opacity-30";
  return (
    <section className="flex flex-col gap-2">
      <h2 className="flex flex-wrap items-center gap-3 text-[18px] font-extrabold text-white">
        {title}
        {note && <span role="status" className={`text-[14px] ${note.ok ? "text-statusGreen" : "text-statusRed"}`}>{note.text}</span>}
      </h2>
      <div data-order-list={id} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,290px),1fr))] gap-3">
        {ids.map((x, i) => {
          const u = byId.get(x)!;
          return (
            <div
              key={u.id}
              data-order-id={u.id}
              onPointerDown={canOrder ? drag.start(u.id) : undefined}
              onDragStart={(e) => e.preventDefault()}
              className={`${card} flex items-stretch transition-colors hover:border-brandOrange/60 ${canOrder ? "select-none [-webkit-touch-callout:none]" : ""} ${drag.dragging === u.id ? "!border-brandOrange shadow-2xl ring-2 ring-brandOrange/60" : ""} ${u.control.off ? "opacity-60" : ""}`}
            >
              <button type="button" onClick={() => !(canOrder && drag.wasDrag()) && onOpen(u.id)} className={`flex min-w-0 flex-1 items-center gap-3 p-3 text-start ${canOrder ? "pe-1" : ""}`}>
                <Avatar src={u.photo} name={u.name} color={u.color} size={56} online={u.online} contain={u.id === LOGO_USER} />
                <span className="min-w-0 flex-1 leading-snug">
                  {/* الاسم كامل دايما (سطرين لو طويل)، والشارات على سطر لوحدها تحته - the full name always (two lines if long); the badges on their own line under it */}
                  <b data-user-name className="block break-words text-[18px] text-white">{u.name}</b>
                  {u.control.name && u.kind !== "rep" && <bdi className="block text-[13px] text-gray-400">{u.id}</bdi>}
                  <span className="flex flex-wrap items-center gap-1.5 empty:hidden">
                    {u.control.job && <span data-job className="break-words rounded-full bg-sky-400/15 px-2 text-[13px] font-extrabold text-sky-200">💼 {u.control.job}</span>}
                    <RoleBadge u={u} />
                    {changesOf(u) > 0 && <span className="whitespace-nowrap rounded-full bg-brandOrange/15 px-2 font-numbers text-[12px] font-bold text-brandOrange" title="فروق عن الافتراضي">⚙️ {changesOf(u)}</span>}
                  </span>
                  <span className="block break-words text-[13px] text-gray-400">{u.role}</span>
                  <span className={`block text-[13px] font-bold ${u.control.off ? "text-statusRed" : u.online ? "text-statusGreen" : "text-gray-400"}`}>{status(u)}</span>
                  <span className="block text-[13px] text-gray-400">{u.lastLogin ? <>آخر دخول <span className="font-numbers">{when(u.lastLogin)}</span></> : "مفيش دخول متسجل"}</span>
                  {!u.login && <span className="block text-[13px] font-bold text-statusAmber">⚠️ {u.kind === "rep" ? "ملوش رقم سري في Vercel" : "ملوش باسورد في Vercel"}</span>}
                </span>
              </button>
              {canOrder && (
                <span className="flex flex-col justify-center gap-1 pe-2" onPointerDown={(e) => e.stopPropagation()}>
                  <button type="button" disabled={i === 0} onClick={() => nudge(u.id, -1)} aria-label={`${u.name}: قدّمه`} title="قدّمه" className={arrow}>⬆️</button>
                  <button type="button" disabled={i === ids.length - 1} onClick={() => nudge(u.id, 1)} aria-label={`${u.name}: أخّره`} title="أخّره" className={arrow}>⬇️</button>
                </span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function RoleBadge({ u }: { u: ControlUser }) {
  if (u.kind === "rep") return null;
  const role = u.primary ? "primary" : roleOf(u, draftOf(u, u.control));
  return role === "default" ? null : <RolePill role={{ id: role, all: false }} />;
}

function UserPanel({ u, admin, me, onClose, onChanged, onMessage }: { u: ControlUser; admin: boolean; me: boolean; onClose: () => void; onChanged: () => Promise<unknown>; onMessage: (() => void) | null }) {
  const start = draftOf(u, u.control);
  const base = draftOf(u, {});
  const [d, setD] = useState<Draft>(start);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [job, setJob] = useState(u.control.job ?? ""); // 💼 الوظيفة - the job title
  const [picking, setPicking] = useState(false); // 🖼️ شباك الصورة - the photo window
  const readOnly = !admin;
  const perms = u.kind === "user";
  const dirty = !sameDraft(d, start);
  // «مخصص» = بيختار بإيده: الاختيار بيفضل ظاهر حتى لو لسه مغيرش حاجة - "custom" stays lit even before anything is changed
  const [custom, setCustom] = useState(false);
  const role: RoleId = custom && !d.admin ? "custom" : roleOf(u, d);
  const pick = (id: RoleId) => {
    setCustom(id === "custom");
    setD((x) => applyRole(id, u, x));
  };
  const run = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true);
    setNote(null);
    try {
      await postJson("/api/control", { id: u.id, ...body });
      await onChanged();
      setNote({ ok: true, text: ok });
    } catch (e) {
      setNote({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const savePerms = () => {
    if (d.admin && !start.admin && !window.confirm(`تخلي ${u.name} أدمن تاني؟ هيبقى ليه نفس تحكمك في كل حاجة: الفلوس والأسعار والمخزن وصلاحيات باقي المستخدمين`)) return;
    if (!d.admin && start.admin && !window.confirm(me ? "تشيل الأدمن من نفسك؟ مش هترجعه لنفسك — لازم أدمن غيرك يرجعهولك" : `تشيل الأدمن من ${u.name}؟`)) return;
    setCustom(false);
    void run({ action: "user", control: toControl(d) }, `✅ اتحفظ — ${roleTitle(roleOf(u, d))}. شغال من أول طلب جاي عنده`);
  };
  const close = () => (!dirty || window.confirm("فيه تعديلات متحفظتش — تقفل؟") ? onClose() : undefined);
  const upload = (image: string) => {
    setPicking(false);
    void run({ action: "photo", image }, "✅ الصورة اتغيرت");
  };
  const setOff = (off: boolean) => {
    if (off && !window.confirm(`توقف ${u.name}؟ مش هيعرف يدخل لحد ما تشغّله تاني`)) return;
    void run({ action: "user", control: { ...u.control, off } }, off ? "⛔ الحساب اتوقف" : "✅ الحساب اشتغل").then(() => setD((x) => ({ ...x, off })));
  };
  const setSection = (id: SectionId, on: boolean) => setD((x) => {
    const hide = new Set(x.hide);
    if (on) hide.delete(id);
    else hide.add(id);
    return { ...x, hide };
  });
  const sections = (screen: ScreenId) =>
    SECTIONS.filter((s) => s.screen === screen).map((s) => <Toggle key={s.id} on={!d.hide.has(s.id)} label={s.title} readOnly={readOnly} changed={d.hide.has(s.id)} onChange={(on) => setSection(s.id, on)} />);
  const actionToggle = (a: (typeof ACTIONS)[number]) => <Toggle key={a.id} on={d.actions[a.id]} label={a.title} texts={["مسموح", "ممنوع"]} readOnly={readOnly} changed={d.actions[a.id] !== base.actions[a.id]} onChange={(on) => setD((x) => ({ ...x, actions: { ...x.actions, [a.id]: on } }))} />;
  return (
    <Modal title={`${u.kind === "rep" ? "📱" : "👤"} ${u.name}`} onClose={close} wide={perms}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Avatar src={u.photo} name={u.name} color={u.color} size={84} online={u.online} contain={u.id === LOGO_USER} />
          <div className="min-w-[180px] flex-1 text-[15px] leading-relaxed text-gray-300">
            <p className="break-words">{u.role}</p>
            {u.control.name && u.kind !== "rep" && <p>اسم الدخول: <bdi className="font-bold text-gray-100">{u.id}</bdi></p>}
            {u.control.phone && <p>📞 <a href={`tel:${u.control.phone}`} dir="ltr" className="font-numbers font-bold text-sky-300">{u.control.phone}</a></p>}
            <p className={u.control.off ? "font-bold text-statusRed" : u.online ? "font-bold text-statusGreen" : ""}>{status(u)}</p>
            <p>{u.lastLogin ? <>آخر دخول: <span className="font-numbers">{when(u.lastLogin)}</span></> : "مفيش دخول متسجل"}</p>
          </div>
          {admin && (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => setPicking(true)} className={btnPlain}>🖼️ غيّر الصورة</button>
              {u.control.photo && <button type="button" disabled={busy} onClick={() => run({ action: "photo", image: null }, "الصورة اتشالت")} className={btnPlain}>شيل الصورة</button>}
              {onMessage && <button type="button" onClick={onMessage} className={btnPlain}>💬 ابعت رسالة</button>}
              {!u.primary && !me && <button type="button" disabled={busy || dirty} title={dirty ? "احفظ التعديلات الأول" : undefined} onClick={() => setOff(!u.control.off)} className={u.control.off ? btnGreen : btnRed}>{u.control.off ? "✅ شغّل الحساب" : "⛔ وقّف الحساب"}</button>}
            </div>
          )}
        </div>
        {admin ? (
          <form onSubmit={(e) => (e.preventDefault(), void run({ action: "job", job }, "✅ الوظيفة اتحفظت"))} className="flex flex-wrap items-center gap-2">
            <label className="flex min-w-[220px] flex-1 items-center gap-2 text-[16px] font-bold text-gray-200">
              💼 الوظيفة
              <input value={job} onChange={(e) => setJob(e.target.value)} maxLength={40} placeholder="محاسب، مدير مبيعات…" aria-label="الوظيفة" className={`${field} min-h-[44px] w-0 flex-1`} />
            </label>
            {job.trim() !== (u.control.job ?? "") && <button type="submit" disabled={busy} className={`${btnGreen} min-h-[44px]`}>احفظ الوظيفة</button>}
          </form>
        ) : u.control.job && <p className="text-[16px] font-bold text-sky-200">💼 {u.control.job}</p>}
        {admin && <div data-games-toggle><Toggle on={u.control.games ?? u.primary} label="🎮 الألعاب (في بروفايله)" texts={["مفتوحة", "مقفولة"]} readOnly={busy} onChange={(on) => void run({ action: "games", on }, on ? "🎮 الألعاب اتفتحتله" : "الألعاب اتقفلت")} /></div>}
        {picking && <Modal title={`🖼️ صورة ${u.name}`} onClose={() => setPicking(false)}><PhotoPicker onPick={upload} disabled={busy} /></Modal>}
        {note && <p role="status" className={`rounded-xl border px-3 py-2 text-[15px] font-bold ${note.ok ? "border-statusGreen/50 text-statusGreen" : "border-statusRed/50 text-statusRed"}`}>{note.text}</p>}
        {u.primary && <p className="text-[15px] text-gray-400">🔒 الأدمن الأساسي بيشوف وبيعمل كل حاجة — محدش بيقدر يغير دوره أو صلاحياته، ولا حتى الأدمن التاني.</p>}
        {u.kind === "rep" && <p className="text-[15px] text-gray-400">تطبيق المناديب: كل مندوب بيشوف بياناته بس. من هنا: صورته، رسايله، وإيقاف دخوله. الرقم السري في Vercel بس.</p>}
        {perms && (
          <>
            <div className="flex flex-col gap-2">
              <h3 className="text-[17px] font-extrabold text-white">🎭 الدور</h3>
              <div role="radiogroup" aria-label="الدور" className="grid grid-cols-2 gap-2 md:grid-cols-3">
                {ROLES.map((r) => (
                  <button
                    key={r.id} type="button" role="radio" data-role-pick={r.id} aria-checked={role === r.id} disabled={readOnly || busy} onClick={() => pick(r.id)}
                    className={`flex min-h-[56px] flex-col items-start rounded-xl border px-3 py-2 text-start transition-colors disabled:cursor-default ${role === r.id ? "border-brandOrange bg-brandOrange/15" : "border-cardBorder bg-background/40 enabled:hover:border-brandOrange/60"}`}
                  >
                    <b className="text-[16px] text-white">{r.title}</b>
                    <span className="text-[13px] leading-snug text-gray-400">{r.hint}</span>
                  </button>
                ))}
              </div>
            </div>
            {d.admin && <p className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-[15px] font-bold text-amber-200">🛡️ أدمن تاني: كل الصفحات وكل العمليات وإدارة المصنع بتحكم كامل. الحاجة الوحيدة الممنوعة: صلاحيات الأدمن الأساسي.</p>}
            {!d.admin && (
              <>
            {!readOnly && (
              <button type="button" data-hide-all onClick={() => (setCustom(true), setD((x) => allHidden(x, u)))} className={`${btnPlain} min-h-[44px] self-start`}>🙈 اخفي كل حاجة — وبعدها افتح اللي عايزه بس</button>
            )}
            <div className="flex flex-col gap-2">
              <h3 className="text-[17px] font-extrabold text-white">⚙️ إدارة المصنع — كل قسم لوحده</h3>
              <ControlLevels d={d} base={base} u={u} readOnly={readOnly} onChange={setD} />
              {controlLevel(d, "control.reports") !== "hidden" && <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2">{ACTIONS.filter((a) => isReadyAction(a.id)).map(actionToggle)}</div>}
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="text-[17px] font-extrabold text-white">🧾 أبلكيشن البيع — بيفتح حساب مين</h3>
              <SellAccounts d={d} readOnly={readOnly} onChange={setD} />
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="text-[17px] font-extrabold text-white">📄 صفحات الداشبورد</h3>
              <p className="text-[14px] text-gray-400">تحكم = كل عمليات الصفحة. «التفاصيل» = تختار جزء جزء وعملية عملية.</p>
              <div className="grid grid-cols-1 items-start gap-2 min-[900px]:grid-cols-2">
                {SCREEN_IDS.map((s) => {
                  const inner = d.screens[s] && (SECTIONS.some((x) => x.screen === s) || actionsUnder(s).length > 0);
                  return (
                    <div key={s} className="flex flex-col gap-1.5">
                      <LevelPicker id={s} value={screenLevel(d, s)} label={SCREENS[s].title} noManage={!actionsUnder(s).length} readOnly={readOnly} changed={d.screens[s] !== base.screens[s] || actionsUnder(s).some((a) => d.actions[a.id] !== base.actions[a.id])} onChange={(to) => setD((x) => withScreen(x, s, to))} />
                      {inner && (
                        <details className="rounded-xl border border-cardBorder/60 bg-background/30">
                          <summary className="flex min-h-[44px] cursor-pointer items-center px-3 text-[14px] font-bold text-gray-300">التفاصيل ▾</summary>
                          <div className="flex flex-col gap-1.5 p-2">{sections(s)}{actionsUnder(s).map(actionToggle)}</div>
                        </details>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
              </>
            )}
            {admin && (
              <div className="sticky -bottom-4 -mx-4 -mb-4 flex items-center gap-2 border-t border-cardBorder bg-card px-4 py-3">
                <button type="button" disabled={busy || !dirty} data-save-perms onClick={savePerms} className={`${btnMain} flex-1`}>
                  {busy ? "بيتحفظ…" : dirty ? "💾 احفظ الصلاحيات" : "مفيش تعديل"}
                </button>
                {dirty && <button type="button" onClick={() => (setCustom(false), setD(start))} className={btnPlain}>تراجع</button>}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
