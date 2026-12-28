"use client";

// 👥 المستخدمين والصلاحيات: كارت لكل واحد، والضغط بيفتح صلاحياته (الأدمن بيعدّل، والباقي مشاهدة بس). بيتخزن الفرق عن
// الافتراضي بس، والسيرفر هو اللي بيمنع. الباسوردات والأرقام السرية مش هنا خالص (في Vercel بس)
// Users and permissions: a card each; a tap opens their permissions (the admin edits, the others only view). Only the
// difference from the default is stored, and the server enforces it. Passwords and PINs are never here (Vercel only)
import { useRef, useState } from "react";
import { SCREENS, SCREEN_IDS, type ScreenId } from "@/lib/access";
import type { ControlPayload, ControlUser } from "@/lib/control-types";
import { isReadyAction } from "@/lib/ready-departments";
import { ACTIONS, SECTIONS, type ActionId, type SectionId, type UserControl } from "@/lib/perms";
import { Avatar, btnGreen, btnMain, btnPlain, btnRed, card, errorText, Modal, postJson, Toggle, when } from "./ui";

type Draft = { off: boolean; screens: Record<ScreenId, boolean>; control: boolean; hide: Set<SectionId>; actions: Record<ActionId, boolean> };
const draftOf = (u: ControlUser, c: UserControl): Draft => ({
  off: !!c.off,
  screens: Object.fromEntries(SCREEN_IDS.map((s) => [s, c.screens?.[s] ?? u.screens.includes(s)])) as Record<ScreenId, boolean>,
  control: c.screens?.control ?? u.manager,
  hide: new Set(c.hide ?? []),
  actions: Object.fromEntries(ACTIONS.map((a) => [a.id, c.actions?.[a.id] ?? u.actions[a.id] ?? false])) as Record<ActionId, boolean>,
});
// قايمة كاملة: السيرفر بيحتفظ بالفرق بس - the full list: the server keeps only the difference
const toControl = (d: Draft) => ({ off: d.off, screens: { ...d.screens, control: d.control }, hide: Array.from(d.hide), actions: d.actions });

const ACCOUNTANT_PAGES: ScreenId[] = ["main", "treasury", "wallets", "debtors", "charity", "suppliers", "sales", "customers", "month"];
const ACCOUNTANT_ACTIONS: ActionId[] = ["date_move", "deposit", "tasweya", "wallet_confirm", "invoice_edit", "collection_edit", "transfers", "debts", "ready_reports", "customer_export"];
// 📑 صلاحيات التقارير لأصحاب صفحة الإدارة بس: عند غيرهم بتفضل زي ما هي - the reports' permissions are for the control page's viewers only: others keep theirs
const pickActions = (u: ControlUser, d: Draft, on: (id: ActionId) => boolean) => Object.fromEntries(ACTIONS.map((a) => [a.id, !u.manager && isReadyAction(a.id) ? d.actions[a.id] : on(a.id)])) as Record<ActionId, boolean>;
const PRESETS: { id: string; title: string; hint: string; make: (u: ControlUser, d: Draft) => Draft }[] = [
  { id: "default", title: "↩️ الافتراضي", hint: "زي ما كان قبل أي تعديل", make: (u, d) => ({ ...draftOf(u, {}), off: d.off }) },
  { id: "view", title: "👁️ مشاهدة فقط", hint: "نفس صفحاته، وكل العمليات ممنوعة", make: (_u, d) => ({ ...d, actions: Object.fromEntries(ACTIONS.map((a) => [a.id, a.read ? d.actions[a.id] : false])) as Record<ActionId, boolean> }) },
  {
    id: "accountant", title: "🧮 محاسب", hint: "صفحات الفلوس والمبيعات والعملاء وعملياتهم — من غير إلغاء فواتير ولا مسح عملاء",
    make: (u, d) => ({
      ...d, hide: new Set(Array.from(d.hide).filter((s) => s.startsWith("control."))),
      screens: Object.fromEntries(SCREEN_IDS.map((s) => [s, ACCOUNTANT_PAGES.includes(s)])) as Record<ScreenId, boolean>,
      actions: pickActions(u, d, (id) => ACCOUNTANT_ACTIONS.includes(id)),
    }),
  },
  {
    id: "manager", title: "👔 مدير", hint: "كل الصفحات وكل العمليات",
    make: (u, d) => ({
      ...d, hide: new Set(), screens: Object.fromEntries(SCREEN_IDS.map((s) => [s, true])) as Record<ScreenId, boolean>,
      actions: pickActions(u, d, () => true),
    }),
  },
];

const status = (u: ControlUser) => (u.control.off ? "⛔ متوقف" : u.online ? "🟢 أونلاين" : u.seen ? `آخر ظهور ${when(u.seen)}` : "أوفلاين");
const changesOf = (u: ControlUser) => Object.keys(u.control.screens ?? {}).length + (u.control.hide?.length ?? 0) + Object.keys(u.control.actions ?? {}).length;

export default function UsersTab({ data, first, onChanged, onMessage }: { first: string | null; data: ControlPayload; onChanged: () => Promise<unknown>; onMessage: ((id: string) => void) | null }) {
  const [openId, setOpenId] = useState<string | null>(first);
  const opened = data.users.find((u) => u.id === openId) ?? null;
  const groups = [
    { title: "🖥️ مستخدمين الداشبورد", list: data.users.filter((u) => u.kind !== "rep") },
    { title: "📱 تطبيق المناديب", list: data.users.filter((u) => u.kind === "rep") },
  ];
  return (
    <div className="flex flex-col gap-4">
      {groups.map((g) => (
        <section key={g.title} className="flex flex-col gap-2">
          <h2 className="text-[18px] font-extrabold text-white">{g.title}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,290px),1fr))] gap-3">
            {g.list.map((u) => (
              <button key={u.id} type="button" onClick={() => setOpenId(u.id)} className={`${card} flex items-center gap-3 p-3 text-start transition-colors hover:border-brandOrange/60 ${u.control.off ? "opacity-60" : ""}`}>
                <Avatar src={u.photo} name={u.name} color={u.color} size={56} online={u.online} />
                <span className="min-w-0 flex-1 leading-snug">
                  <span className="flex items-center gap-1.5">
                    <b className="truncate text-[18px] text-white">{u.name}</b>
                    {u.kind === "admin" && <span className="rounded-full bg-amber-400/15 px-2 text-[12px] font-bold text-amber-300">أدمن</span>}
                    {u.manager && <span className="rounded-full bg-sky-400/15 px-2 text-[12px] font-bold text-sky-300">مشاهد</span>}
                    {changesOf(u) > 0 && <span className="rounded-full bg-brandOrange/15 px-2 font-numbers text-[12px] font-bold text-brandOrange" title="فروق عن الافتراضي">⚙️ {changesOf(u)}</span>}
                  </span>
                  <span className="block truncate text-[13px] text-gray-400" title={u.role}>{u.role}</span>
                  <span className={`block text-[13px] font-bold ${u.control.off ? "text-statusRed" : u.online ? "text-statusGreen" : "text-gray-400"}`}>{status(u)}</span>
                  <span className="block text-[13px] text-gray-400">{u.lastLogin ? <>آخر دخول <span className="font-numbers">{when(u.lastLogin)}</span></> : "مفيش دخول متسجل"}</span>
                  {!u.login && <span className="block text-[13px] font-bold text-statusAmber">⚠️ {u.kind === "rep" ? "ملوش رقم سري في Vercel" : "ملوش باسورد في Vercel"}</span>}
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {opened && <UserPanel key={opened.id} u={opened} admin={data.admin} onClose={() => setOpenId(null)} onChanged={onChanged} onMessage={onMessage && opened.id !== data.me ? () => onMessage(opened.id) : null} />}
    </div>
  );
}

// 🖼️ الصورة بتتصغّر على الجهاز: مربع 160×160 - the photo is shrunk on the device: a 160×160 square
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 160;
    const ctx = canvas.getContext("2d");
    if (!side || !ctx) throw new Error();
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 160, 160);
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    throw new Error("الملف ده مش صورة مدعومة");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function UserPanel({ u, admin, onClose, onChanged, onMessage }: { u: ControlUser; admin: boolean; onClose: () => void; onChanged: () => Promise<unknown>; onMessage: (() => void) | null }) {
  const start = draftOf(u, u.control);
  const base = draftOf(u, {});
  const [d, setD] = useState<Draft>(start);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const readOnly = !admin;
  const perms = u.kind === "user";
  const plain = (x: Draft) => JSON.stringify({ ...toControl(x), hide: SECTIONS.filter((s) => x.hide.has(s.id)).map((s) => s.id) });
  const dirty = plain(d) !== plain(start);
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
  const close = () => (!dirty || window.confirm("فيه تعديلات متحفظتش — تقفل؟") ? onClose() : undefined);
  const upload = async (f: File | undefined) => {
    if (!f) return;
    try {
      await run({ action: "photo", image: await shrink(f) }, "✅ الصورة اتغيرت");
    } catch (e) {
      setNote({ ok: false, text: errorText(e) });
    }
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
  const sections = (screen: ScreenId | "control") =>
    SECTIONS.filter((s) => s.screen === screen).map((s) => <Toggle key={s.id} on={!d.hide.has(s.id)} label={s.title} readOnly={readOnly} changed={d.hide.has(s.id)} onChange={(on) => setSection(s.id, on)} />);
  const actionToggle = (a: (typeof ACTIONS)[number]) => <Toggle key={a.id} on={d.actions[a.id]} label={a.title} texts={["مسموح", "ممنوع"]} readOnly={readOnly} changed={d.actions[a.id] !== base.actions[a.id]} onChange={(on) => setD((x) => ({ ...x, actions: { ...x.actions, [a.id]: on } }))} />;
  return (
    <Modal title={`${u.kind === "rep" ? "📱" : "👤"} ${u.name}`} onClose={close} wide={perms}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Avatar src={u.photo} name={u.name} color={u.color} size={84} online={u.online} />
          <div className="min-w-[180px] flex-1 text-[15px] leading-relaxed text-gray-300">
            <p className="break-words">{u.role}</p>
            <p className={u.control.off ? "font-bold text-statusRed" : u.online ? "font-bold text-statusGreen" : ""}>{status(u)}</p>
            <p>{u.lastLogin ? <>آخر دخول: <span className="font-numbers">{when(u.lastLogin)}</span></> : "مفيش دخول متسجل"}</p>
          </div>
          {admin && (
            <div className="flex flex-wrap gap-2">
              <input ref={file} type="file" accept="image/*" hidden onChange={(e) => (void upload(e.target.files?.[0]), (e.target.value = ""))} />
              <button type="button" disabled={busy} onClick={() => file.current?.click()} className={btnPlain}>🖼️ غيّر الصورة</button>
              {u.control.photo && <button type="button" disabled={busy} onClick={() => run({ action: "photo", image: null }, "الصورة اتشالت")} className={btnPlain}>شيل الصورة</button>}
              {onMessage && <button type="button" onClick={onMessage} className={btnPlain}>💬 ابعت رسالة</button>}
              {u.kind !== "admin" && <button type="button" disabled={busy || dirty} title={dirty ? "احفظ التعديلات الأول" : undefined} onClick={() => setOff(!u.control.off)} className={u.control.off ? btnGreen : btnRed}>{u.control.off ? "✅ شغّل الحساب" : "⛔ وقّف الحساب"}</button>}
            </div>
          )}
        </div>
        {note && <p role="status" className={`rounded-xl border px-3 py-2 text-[15px] font-bold ${note.ok ? "border-statusGreen/50 text-statusGreen" : "border-statusRed/50 text-statusRed"}`}>{note.text}</p>}
        {u.kind === "admin" && <p className="text-[15px] text-gray-400">الأدمن بيشوف وبيعمل كل حاجة — صلاحياته مش بتتقفل من هنا.</p>}
        {u.kind === "rep" && <p className="text-[15px] text-gray-400">تطبيق المناديب: كل مندوب بيشوف بياناته بس. من هنا: صورته، رسايله، وإيقاف دخوله. الرقم السري في Vercel بس.</p>}
        {perms && (
          <>
            {admin && (
              <div className="flex flex-col gap-2">
                <h3 className="text-[17px] font-extrabold text-white">صلاحيات جاهزة</h3>
                <div className="flex flex-wrap gap-2">
                  {PRESETS.map((p) => {
                    const on = plain(p.make(u, d)) === plain(d);
                    return (
                      <button key={p.id} type="button" title={p.hint} aria-pressed={on} onClick={() => setD((x) => p.make(u, x))} className={on ? `${btnPlain} !border-brandOrange !bg-brandOrange/15 !text-white` : btnPlain}>
                        {p.title}
                      </button>
                    );
                  })}
                  <span className="self-center text-[14px] text-gray-400">أو عدّل بنفسك تحت (مخصص)</span>
                </div>
              </div>
            )}
            <div className="flex flex-col gap-2">
              <h3 className="text-[17px] font-extrabold text-white">📄 الصفحات والأجزاء اللي جواها</h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {SCREEN_IDS.map((s) => {
                  const inner = SECTIONS.some((x) => x.screen === s);
                  return (
                    <div key={s} className="flex flex-col gap-1.5 rounded-2xl border border-cardBorder bg-background/30 p-2">
                      <Toggle on={d.screens[s]} label={<b className="text-[17px]">{SCREENS[s].title}</b>} readOnly={readOnly} changed={d.screens[s] !== base.screens[s]} onChange={(on) => setD((x) => ({ ...x, screens: { ...x.screens, [s]: on } }))} />
                      {inner && d.screens[s] && <div className="flex flex-col gap-1.5 ps-4">{sections(s)}</div>}
                    </div>
                  );
                })}
                {u.manager && (
                  <div className="flex flex-col gap-1.5 rounded-2xl border border-cardBorder bg-background/30 p-2">
                    <Toggle on={d.control} label={<b className="text-[17px]">⚙️ إدارة المصنع (مشاهدة)</b>} readOnly={readOnly} changed={!d.control} onChange={(control) => setD((x) => ({ ...x, control }))} />
                    {d.control && <div className="flex flex-col gap-1.5 ps-4">{sections("control")}{ACTIONS.filter((a) => isReadyAction(a.id)).map(actionToggle)}</div>}
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="text-[17px] font-extrabold text-white">🔐 العمليات</h3>
              <p className="text-[14px] text-gray-400">العملية بتشتغل جوه الصفحة بتاعتها: لازم الصفحة كمان تبقى ظاهرة.</p>
              <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2">
                {ACTIONS.filter((a) => !isReadyAction(a.id)).map(actionToggle)}
              </div>
            </div>
            {admin && (
              <div className="sticky -bottom-4 -mx-4 -mb-4 flex items-center gap-2 border-t border-cardBorder bg-card px-4 py-3">
                <button type="button" disabled={busy || !dirty} onClick={() => run({ action: "user", control: toControl(d) }, "✅ اتحفظ — بيشتغل عنده خلال نص دقيقة")} className={`${btnMain} flex-1`}>
                  {busy ? "بيتحفظ…" : dirty ? "💾 احفظ الصلاحيات" : "مفيش تعديل"}
                </button>
                {dirty && <button type="button" onClick={() => setD(start)} className={btnPlain}>تراجع</button>}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
