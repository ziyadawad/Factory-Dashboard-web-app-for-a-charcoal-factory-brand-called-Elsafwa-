"use client";

// 💬 شات زي واتساب ويب (إدارة المصنع، جرس الداشبورد، تطبيق المناديب): الناس على الشمال والمحادثة على اليمين. الموبايل: القايمة وبعدين الشات
// A WhatsApp-Web-like chat (control page, dashboard bell, rep app): people on the left, the conversation on the right. Phones: list, then chat
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, CheckCheck, Clock3, Paperclip, Search, SendHorizontal, X } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import type { ControlMessage, ControlUser, MessageGroup, MessageLink, MessagesPayload } from "@/lib/control-types";
import CustomerPick, { type Found } from "./CustomerPick";
import { isUnread, LinkChip } from "./Threads";
import { Avatar, btnMain, btnPlain, errorText, field, LOGO_USER, when } from "./ui";

export type SendFn = (msg: { to?: string[]; group?: MessageGroup; body: string; link: MessageLink | null }) => Promise<void>;
type Props = { data: MessagesPayload | undefined; admin: boolean; users?: ControlUser[]; first: string | null; onSend: SendFn; onRead: (ids: number[]) => void; onOpen: (l: MessageLink) => void; onPoll: () => void };
type Chat = { id: string; group: MessageGroup | null; name: string; messages: ControlMessage[]; unread: number[] };
type Pending = { key: number; chat: string; body: string; link: MessageLink | null; error: string | null };

const GROUPS: { id: MessageGroup; name: string; icon: string }[] = [
  { id: "all", name: "الكل", icon: "📢" },
  { id: "users", name: "كل المستخدمين", icon: "🖥️" },
  { id: "reps", name: "كل المناديب", icon: "🚚" },
];
const groupName = (g: MessageGroup) => GROUPS.find((x) => x.id === g)!.name;
const PAGES = dashboardConfig.home.tiles.map((t) => ({ id: t.id as string, title: t.title as string }));
const LIVE_MS = 4_000; // الشات مفتوح قدامه: الجديد بيوصل كل 4 ثواني (من الكاش، مش من Neon) - an open chat asks every 4 s (from the cache, not Neon)
const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
const dayText = (iso: string) => {
  if (day(iso) === day(new Date().toISOString())) return "النهارده";
  if (day(iso) === day(new Date(Date.now() - 86_400_000).toISOString())) return "امبارح";
  return new Date(iso).toLocaleDateString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "numeric" });
};
const clock = (iso: string) => new Date(iso).toLocaleTimeString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", hour: "numeric", minute: "2-digit" });
const plain = (v: string) => v.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");

function chatsOf(data: MessagesPayload, admin: boolean): Chat[] {
  const me = data.me;
  const by = new Map<string, Chat>();
  const chat = (id: string, name: string, group: MessageGroup | null = null) => by.get(id) ?? by.set(id, { id, group, name, messages: [], unread: [] }).get(id)!;
  if (admin) {
    for (const g of GROUPS) chat(`#${g.id}`, g.name, g.id);
    for (const [id, name] of Object.entries(data.names)) if (id !== me) chat(id, name);
  }
  for (const m of data.messages) {
    if (m.sender !== me) {
      const c = chat(m.sender, m.senderName);
      c.messages.push(m);
      if (isUnread(m, me)) c.unread.push(m.id);
      continue;
    }
    if (m.group && admin) chat(`#${m.group}`, groupName(m.group), m.group).messages.push(m);
    // رسالة الجروب بتظهر كمان في شات كل واحد، زي واتساب - a group's message shows in each person's chat too, like WhatsApp
    for (const r of m.recipients) if (r !== me) chat(r, data.names[r] ?? r).messages.push(m);
  }
  const last = (c: Chat) => c.messages.at(-1)?.id ?? 0;
  return Array.from(by.values()).sort((a, b) => Number(!!b.group) - Number(!!a.group) || (a.group ? 0 : last(b) - last(a)));
}

// ✓ وصلت، ✓✓ اتقرت (الجروب: لما الكل يقراها) - ✓ sent, ✓✓ read (a group: once everyone has)
function Ticks({ m, chat }: { m: ControlMessage; chat: Chat }) {
  const seen = chat.group ? m.recipients.every((r) => m.reads[r]) : !!m.reads[chat.id];
  const text = chat.group ? undefined : seen ? `اتقرت ${when(m.reads[chat.id])}` : "وصلت";
  return seen ? <CheckCheck className="h-4 w-4 text-sky-400" aria-label={text ?? "الكل قراها"} /> : <Check className="h-4 w-4 text-gray-400" aria-label={text ?? "وصلت"} />;
}

export default function ChatApp({ data, admin, users, first, onSend, onRead, onOpen, onPoll }: Props) {
  const chats = useMemo(() => (data ? chatsOf(data, admin) : []), [data, admin]);
  const [picked, setPicked] = useState<string | null>(first);
  const [q, setQ] = useState("");
  const [pending, setPending] = useState<Pending[]>([]);
  const drafts = useRef(new Map<string, string>());
  // محادثة واحدة بس (المندوب مع الإدارة): بتتفتح على طول - a single conversation (a rep and the management) opens at once
  const id = picked ?? (chats.length === 1 && !admin ? chats[0].id : null);
  const open = chats.find((c) => c.id === id) ?? null;
  const poll = useRef(onPoll);
  poll.current = onPoll;
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && poll.current(), LIVE_MS);
    return () => clearInterval(t);
  }, []);
  // مفتوحة قدامه = اتقرت - open on screen = read
  const unread = open?.unread.join(",") ?? "";
  const read = useRef(onRead);
  read.current = onRead;
  useEffect(() => {
    if (unread) read.current(unread.split(",").map(Number));
  }, [unread]);

  if (!data) return <p className="py-10 text-center text-gray-400">جاري التحميل…</p>;
  const send = async (c: Chat, body: string, link: MessageLink | null, retry?: number) => {
    const key = retry ?? Date.now();
    setPending((p) => [...p.filter((x) => x.key !== key), { key, chat: c.id, body, link, error: null }]);
    try {
      await onSend({ ...(c.group ? { group: c.group } : { to: [c.id] }), body, link });
      setPending((p) => p.filter((x) => x.key !== key));
    } catch (e) {
      setPending((p) => p.map((x) => (x.key === key ? { ...x, error: errorText(e) } : x)));
    }
  };
  const info = new Map((users ?? []).map((u) => [u.id, u]));
  const face = (c: Chat, size: number) =>
    c.group ? (
      <span className="grid shrink-0 place-items-center rounded-full border-2 border-brandOrange/60 bg-brandOrange/15" style={{ width: size, height: size, fontSize: size * 0.44 }} aria-hidden>{GROUPS.find((g) => g.id === c.group)!.icon}</span>
    ) : (
      <Avatar src={data.photos?.[c.id] ?? null} name={c.name} color={info.get(c.id)?.color ?? "#4B5563"} size={size} online={info.get(c.id)?.online} contain={c.id === LOGO_USER} />
    );
  const shown = q.trim() ? chats.filter((c) => plain(c.name).includes(plain(q.trim()))) : chats;
  return (
    <div className="flex min-h-0 flex-1 flex-row-reverse" dir="rtl" data-chat>
      <aside className={`flex min-h-0 w-[340px] shrink-0 flex-col border-e border-cardBorder bg-background/40 max-[1279px]:w-[290px] max-[767px]:w-full max-[767px]:border-0 ${open ? "max-[767px]:hidden" : ""}`} data-chat-list>
        <label className="m-3 flex shrink-0 items-center gap-2 rounded-xl border border-cardBorder bg-background px-3 focus-within:border-brandOrange">
          <Search className="h-4 w-4 shrink-0 text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر على حد…" aria-label="بحث في المحادثات" className="h-11 min-w-0 flex-1 bg-transparent text-[16px] text-white outline-none" />
        </label>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {shown.map((c) => {
            const m = c.messages.at(-1);
            return (
              <button key={c.id} type="button" data-chat-row={c.id} aria-current={c.id === id} onClick={() => setPicked(c.id)} className={`flex min-h-[68px] w-full items-center gap-3 px-3 text-start transition-colors ${c.id === id ? "bg-brandOrange/15" : "hover:bg-cardBorder/50"}`}>
                {face(c, 46)}
                <span className="min-w-0 flex-1 border-b border-cardBorder/50 py-2.5">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-[16px] font-extrabold text-white">{c.name}</span>
                    {m && <span className={`shrink-0 font-numbers text-[12px] ${c.unread.length ? "font-bold text-brandOrange" : "text-gray-400"}`}>{when(m.at)}</span>}
                  </span>
                  <span className="mt-0.5 flex min-h-[20px] items-center gap-1">
                    {m && m.sender === data.me && <Ticks m={m} chat={c} />}
                    <span className={`min-w-0 flex-1 truncate text-[14px] ${c.unread.length ? "font-bold text-gray-100" : "text-gray-400"}`}>{m ? m.body : c.group ? "رسالة واحدة توصل لكل واحد لوحده" : ""}</span>
                    {c.unread.length > 0 && <span className="grid h-[22px] min-w-[22px] shrink-0 place-items-center rounded-full bg-brandOrange px-1.5 font-numbers text-[12px] font-extrabold text-white">{c.unread.length}</span>}
                  </span>
                </span>
              </button>
            );
          })}
          {!shown.length && <p className="px-4 py-8 text-center text-[15px] text-gray-400">{q ? "مفيش حد بالاسم ده" : "مفيش رسايل لسه"}</p>}
        </div>
      </aside>
      <section className={`flex min-h-0 min-w-0 flex-1 flex-col ${open ? "" : "max-[767px]:hidden"}`} data-chat-pane>
        {open ? (
          <Conversation
            key={open.id} chat={open} me={data.me} names={data.names} admin={admin} face={face(open, 42)} online={info.get(open.id)?.online}
            pending={pending.filter((p) => p.chat === open.id)} draft={drafts.current.get(open.id) ?? ""} onDraft={(t) => drafts.current.set(open.id, t)}
            onBack={chats.length > 1 ? () => setPicked(null) : null} onSend={(b, l) => send(open, b, l)} onRetry={(p) => send(open, p.body, p.link, p.key)} onOpen={onOpen}
          />
        ) : (
          <div className="m-auto flex flex-col items-center gap-2 p-8 text-center text-gray-400">
            <span className="text-[44px]" aria-hidden>💬</span>
            <p className="text-[17px] font-bold">اختار محادثة من القايمة</p>
          </div>
        )}
      </section>
    </div>
  );
}

function Conversation({ chat, me, names, admin, face, online, pending, draft, onDraft, onBack, onSend, onRetry, onOpen }: {
  chat: Chat; me: string; names: Record<string, string>; admin: boolean; face: React.ReactNode; online?: boolean; pending: Pending[]; draft: string;
  onDraft: (t: string) => void; onBack: (() => void) | null; onSend: (body: string, link: MessageLink | null) => void; onRetry: (p: Pending) => void; onOpen: (l: MessageLink) => void;
}) {
  const [text, setText] = useState(draft);
  const [link, setLink] = useState<MessageLink | null>(null);
  const [menu, setMenu] = useState(false);
  const [who, setWho] = useState<number | null>(null); // مين قرا رسالة الجروب - who read a group's message
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const pinned = useRef(true); // واقف تحت؟ الجديد بينزل لوحده، وإلا مكانه ميتحركش - at the bottom: follow news; else stay put
  const count = chat.messages.length + pending.length;
  useEffect(() => {
    if (box.current && pinned.current) box.current.scrollTop = box.current.scrollHeight;
  }, [count]);
  useEffect(() => {
    if (window.matchMedia("(min-width: 1024px)").matches) input.current?.focus();
  }, []);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 130)}px`;
  }, [text]);
  const type = (t: string) => (setText(t), onDraft(t));
  const go = () => {
    if (!text.trim()) return;
    pinned.current = true;
    onSend(text.trim(), link);
    type("");
    setLink(null);
    setMenu(false);
    input.current?.focus();
  };
  return (
    <>
      <header className="flex shrink-0 items-center gap-3 border-b border-cardBorder bg-background/40 px-3 py-2">
        {onBack && <button type="button" onClick={onBack} aria-label="رجوع للمحادثات" className="grid h-11 w-9 shrink-0 place-items-center text-gray-300 min-[768px]:hidden"><ArrowRight className="h-6 w-6" /></button>}
        {face}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[17px] font-extrabold text-white">{chat.name}</h2>
          {chat.group ? <p className="truncate text-[13px] text-gray-400">بتوصل لكل واحد لوحده، والرد بييجي في محادثته</p> : online && <p className="text-[13px] font-bold text-statusGreen">أونلاين</p>}
        </div>
      </header>
      <div ref={box} onScroll={(e) => (pinned.current = e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight < 60)} className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-4 py-3 max-[639px]:px-3" data-chat-messages>
        {!count && <p className="m-auto text-[15px] text-gray-400">ابدأ المحادثة…</p>}
        {chat.messages.map((m, i) => {
          const mine = m.sender === me;
          const newDay = !i || day(chat.messages[i - 1].at) !== day(m.at);
          const reads = m.recipients.filter((r) => m.reads[r]).length;
          return (
            <div key={m.id} className="contents">
              {newDay && <span className="my-1.5 self-center rounded-full bg-cardBorder/80 px-3 py-0.5 text-[12px] font-bold text-gray-300">{dayText(m.at)}</span>}
              <div data-mine={mine} className={`w-fit max-w-[72%] rounded-2xl px-3 py-1.5 max-[639px]:max-w-[86%] ${mine ? "self-end rounded-ee-md bg-brandOrange/25" : "self-start rounded-es-md bg-cardBorder"}`}>
                {m.group && !chat.group && <p className="text-[12px] font-bold text-gray-400">📢 {mine ? groupName(m.group) : "رسالة عامة"}</p>}
                <p className="whitespace-pre-wrap break-words text-[16px] leading-relaxed text-white">{m.body}</p>
                {m.link && <LinkChip link={m.link} onOpen={onOpen} />}
                <div className="flex items-center justify-end gap-1 text-[12px] text-gray-400">
                  {mine && chat.group && <button type="button" onClick={() => setWho(who === m.id ? null : m.id)} aria-expanded={who === m.id} className="px-1 font-bold text-gray-300 underline decoration-dotted underline-offset-4">قراها <span className="font-numbers">{reads}/{m.recipients.length}</span></button>}
                  <span className="font-numbers">{clock(m.at)}</span>
                  {mine && <Ticks m={m} chat={chat} />}
                </div>
                {who === m.id && (
                  <ul className="mt-1 grid gap-0.5 border-t border-white/10 pt-1.5 text-[13px]">
                    {m.recipients.map((r) => (
                      <li key={r} className="flex justify-between gap-4">
                        <span className="text-gray-200">{names[r] ?? r}</span>
                        <span className={m.reads[r] ? "font-numbers text-sky-300" : "text-gray-400"}>{m.reads[r] ? when(m.reads[r]) : "لسه"}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          );
        })}
        {pending.map((p) => (
          <div key={p.key} className={`w-fit max-w-[72%] self-end rounded-2xl rounded-ee-md bg-brandOrange/15 px-3 py-1.5 max-[639px]:max-w-[86%] ${p.error ? "border border-statusRed/60" : ""}`}>
            <p className="whitespace-pre-wrap break-words text-[16px] leading-relaxed text-white">{p.body}</p>
            {p.error ? <button type="button" onClick={() => onRetry(p)} className="min-h-[36px] text-[13px] font-bold text-statusRed">⚠️ {p.error} — ابعت تاني</button> : <Clock3 className="ms-auto h-3.5 w-3.5 text-gray-400" aria-label="بتتبعت" />}
          </div>
        ))}
      </div>
      <footer className="relative shrink-0 border-t border-cardBorder bg-background/40 p-2.5">
        {menu && <AttachMenu admin={admin} onPick={(l) => (setLink(l), setMenu(false), input.current?.focus())} />}
        {link && (
          <p className="mb-2 flex w-fit max-w-full items-center gap-2 rounded-xl border border-sky-400/50 bg-sky-400/10 ps-3 text-[14px] font-bold text-sky-300">
            <span className="truncate">🔗 {link.label}</span>
            <button type="button" onClick={() => setLink(null)} aria-label="شيل اللينك" className="grid h-9 w-9 shrink-0 place-items-center"><X className="h-4 w-4" /></button>
          </p>
        )}
        <div className="flex items-end gap-2">
          <button type="button" onClick={() => setMenu((x) => !x)} aria-expanded={menu} aria-label="إرفاق لينك" title="إرفاق: صفحة / عميل / فاتورة" className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${menu ? "bg-brandOrange/20 text-brandOrange" : "text-gray-300 hover:bg-cardBorder"}`}><Paperclip className="h-5 w-5" /></button>
          <textarea
            ref={input} value={text} rows={1} maxLength={2000} placeholder="اكتب رسالة…" aria-label="الرسالة" onChange={(e) => type(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(min-width: 1024px)").matches && (e.preventDefault(), go())}
            className="min-h-[44px] min-w-0 flex-1 resize-none rounded-3xl border border-cardBorder bg-background px-4 py-2.5 text-[16px] leading-normal text-white outline-none focus:border-brandOrange"
          />
          <button type="button" onClick={go} disabled={!text.trim()} aria-label="ابعت" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brandOrange text-white disabled:opacity-40"><SendHorizontal className="h-5 w-5 -scale-x-100" /></button>
        </div>
      </footer>
    </>
  );
}

// 📎 صفحة / عميل / فاتورة. غير الأدمن: فاتورة بس - a page / customer / invoice. Non-admins: an invoice only
function AttachMenu({ admin, onPick }: { admin: boolean; onPick: (l: MessageLink) => void }) {
  const [kind, setKind] = useState<MessageLink["type"] | null>(admin ? null : "invoice");
  const [invoice, setInvoice] = useState("");
  const inv = invoice.trim().toUpperCase();
  const ok = /^[A-Z0-9-]{4,40}$/.test(inv);
  return (
    <div className="absolute bottom-full start-2 z-10 mb-2 flex w-[320px] max-w-[calc(100%-16px)] flex-col gap-2 rounded-2xl border border-cardBorder bg-card p-3 shadow-2xl" data-attach>
      {kind === null &&
        ([["page", "📂 صفحة"], ["customer", "👤 عميل"], ["invoice", "🧾 فاتورة"]] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setKind(k)} className={`${btnPlain} min-h-[44px] !justify-start`}>{label}</button>
        ))}
      {kind === "page" && (
        <div className="grid max-h-64 grid-cols-1 gap-1 overflow-y-auto">
          {PAGES.map((p) => <button key={p.id} type="button" onClick={() => onPick({ type: "page", id: p.id, label: p.title })} className="min-h-[42px] rounded-xl px-3 text-start text-[15px] font-bold text-gray-100 hover:bg-cardBorder">{p.title}</button>)}
        </div>
      )}
      {kind === "customer" && <CustomerPick value={null} onPick={(c: Found | null) => c && onPick({ type: "customer", id: c.id, label: c.name })} />}
      {kind === "invoice" && (
        <div className="flex gap-2">
          <input autoFocus value={invoice} onChange={(e) => setInvoice(e.target.value)} dir="ltr" placeholder="ACC-SINV-2026-00000" aria-label="رقم الفاتورة" className={`${field} w-0 flex-1 font-numbers`} />
          <button type="button" disabled={!ok} onClick={() => onPick({ type: "invoice", id: inv, label: `فاتورة ${inv}` })} className={btnMain}>تمام</button>
        </div>
      )}
    </div>
  );
}
