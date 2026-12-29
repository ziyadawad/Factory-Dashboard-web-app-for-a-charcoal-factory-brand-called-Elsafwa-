"use client";

// 💬 عرض المحادثات (الداشبورد وتطبيق المناديب): الرسالة، مين قراها وإمتى، الردود، وخانة الرد
// The conversations (dashboard and rep app): the message, who read it and when, the replies, and the reply box
import { useEffect, useMemo, useRef, useState } from "react";
import type { ControlMessage, MessageLink, MessagesPayload } from "@/lib/control-types";
import { Avatar, btnMain, btnPlain, errorText, field, when } from "./ui";

export type Thread = { root: ControlMessage; replies: ControlMessage[]; unread: number[]; last: number };
export const isUnread = (m: ControlMessage, me: string) => m.sender !== me && m.recipients.includes(me) && !m.reads[me];
export function threadsOf(data: MessagesPayload | undefined): Thread[] {
  if (!data) return [];
  const by = new Map<number, Thread>();
  for (const m of data.messages) if (m.id === m.thread) by.set(m.id, { root: m, replies: [], unread: [], last: m.id });
  for (const m of data.messages) {
    // الرسالة الأولى أقدم من آخر 300: الرد بيقف لوحده - the first message is older than the last 300: the reply stands alone
    if (!by.has(m.thread)) by.set(m.thread, { root: m, replies: [], unread: [], last: m.id });
    const t = by.get(m.thread)!;
    if (t.root !== m) t.replies.push(m);
    if (isUnread(m, data.me)) t.unread.push(m.id);
    t.last = Math.max(t.last, m.id);
  }
  return Array.from(by.values()).sort((a, b) => b.last - a.last);
}
export type ReplyFn = (thread: number, to: string | null, body: string) => Promise<void>;
const LINK_ICON: Record<MessageLink["type"], string> = { invoice: "🧾", customer: "👤", page: "📂", load: "🚚" };

export function LinkChip({ link, onOpen }: { link: MessageLink; onOpen: (l: MessageLink) => void }) {
  // 🚚 إشعار تحميل: «عرض» + المستند في ERPNext - a van-load notice: "show" + its ERPNext document
  if (link.type === "load")
    return (
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={() => onOpen(link)} className="inline-flex min-h-[40px] items-center rounded-xl border border-brandOrange/60 bg-brandOrange/10 px-4 text-[14px] font-bold text-brandOrange">
          عرض
        </button>
        {link.url && (
          <a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[40px] items-center rounded-xl border border-sky-400/60 bg-sky-400/10 px-3 text-[14px] font-bold text-sky-300">
            ↗ ERPNext
          </a>
        )}
      </div>
    );
  return (
    <button type="button" onClick={() => onOpen(link)} className="mt-2 inline-flex min-h-[40px] max-w-full items-center gap-1.5 rounded-xl border border-sky-400/60 bg-sky-400/10 px-3 text-[14px] font-bold text-sky-300 hover:bg-sky-400/20">
      <span>{LINK_ICON[link.type]}</span>
      <span className="truncate">افتح: {link.label}</span>
    </button>
  );
}

function Bubble({ m, me, names, onOpen }: { m: ControlMessage; me: string; names: Record<string, string>; onOpen: (l: MessageLink) => void }) {
  const mine = m.sender === me;
  return (
    <div className={`max-w-[88%] rounded-2xl border px-3 py-2 ${mine ? "self-start border-brandOrange/40 bg-brandOrange/10" : "self-end border-cardBorder bg-background/70"}`}>
      <p className="text-[13px] text-gray-400">
        <b className="text-gray-200">{mine ? "أنا" : m.senderName}</b> · <span className="font-numbers">{when(m.at)}</span>
      </p>
      <p className="whitespace-pre-wrap break-words text-[16px] leading-relaxed text-white">{m.body}</p>
      {m.link && <LinkChip link={m.link} onOpen={onOpen} />}
      {mine && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {m.recipients.map((r) => (
            <span key={r} className={`rounded-full border px-2 text-[12px] font-bold leading-[1.8] ${m.reads[r] ? "border-statusGreen/50 text-statusGreen" : "border-cardBorder text-gray-400"}`}>
              {names[r] ?? r}: {m.reads[r] ? <>✓ اتقرت <span className="font-numbers">{when(m.reads[r])}</span></> : "لسه"}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function ThreadCard({ t, me, names, photos, startOpen, onReply, onRead, onOpen }: { t: Thread; me: string; names: Record<string, string>; photos?: Record<string, string | null>; startOpen: boolean; onReply: ReplyFn; onRead: (ids: number[]) => void; onOpen: (l: MessageLink) => void }) {
  const [open, setOpen] = useState(startOpen);
  const [text, setText] = useState("");
  const mine = t.root.sender === me;
  // الرد على رسالة لكذا واحد: لازم يختار مين (الافتراضي آخر واحد رد) - replying to a broadcast: pick who (default = the last to reply)
  const [to, setTo] = useState<string>(() => (mine ? t.replies.filter((r) => r.sender !== me).at(-1)?.sender ?? t.root.recipients[0] ?? "" : ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // مفتوحة قدامه = اتقرت - open on screen = read
  const unread = t.unread.join(",");
  const read = useRef(onRead);
  read.current = onRead;
  useEffect(() => {
    if (open && unread) read.current(unread.split(",").map(Number));
  }, [open, unread]);
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onReply(t.root.id, mine ? to : null, text.trim());
      setText("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const readCount = Object.keys(t.root.reads).length;
  return (
    <article className={`rounded-2xl border ${t.unread.length ? "border-brandOrange/70" : "border-cardBorder"} bg-card/90`}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-h-[52px] w-full items-center gap-2 px-3 py-2 text-start">
        {t.unread.length > 0 && <span className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-statusRed px-1.5 font-numbers text-[13px] font-extrabold text-white">{t.unread.length}</span>}
        <Avatar src={photos?.[mine ? (t.root.recipients.length === 1 ? t.root.recipients[0] : me) : t.root.sender] ?? null} name={t.root.senderName} color="#4B5563" size={38} />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[14px] font-bold text-gray-300">{mine ? `إلى ${t.root.recipients.map((r) => names[r] ?? r).join("، ")}` : `من ${t.root.senderName}`}</span>
          <span className="block truncate text-[16px] text-white">{t.root.body}</span>
        </span>
        <span className="shrink-0 text-end text-[12px] leading-relaxed text-gray-400">
          <span className="block font-numbers">{when((t.replies.at(-1) ?? t.root).at)}</span>
          {mine && <span className={readCount === t.root.recipients.length ? "text-statusGreen" : ""}>✓ {readCount}/{t.root.recipients.length}</span>}
          {t.replies.length > 0 && <span className="ms-2">💬 {t.replies.length}</span>}
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-2 border-t border-cardBorder p-3">
          {[t.root, ...t.replies].map((m) => (
            <Bubble key={m.id} m={m} me={me} names={names} onOpen={onOpen} />
          ))}
          <div className="mt-1 flex flex-wrap items-end gap-2">
            {mine && t.root.recipients.length > 1 && (
              <select value={to} onChange={(e) => setTo(e.target.value)} className={field} aria-label="الرد على مين">
                {t.root.recipients.map((r) => (
                  <option key={r} value={r}>
                    {names[r] ?? r}
                  </option>
                ))}
              </select>
            )}
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={2000} placeholder="اكتب رد…" aria-label="الرد" className={`${field} min-w-[160px] flex-1 resize-y`} />
            <button type="button" onClick={send} disabled={busy || !text.trim()} className={btnMain}>
              {busy ? "…" : "رد"}
            </button>
          </div>
          {error && <p className="text-[14px] font-bold text-statusRed">{error}</p>}
        </div>
      )}
    </article>
  );
}

// كل المحادثات. openUnread = اللي فيها جديد مفتوحة على طول - every conversation. openUnread = those with news start open
export default function Threads({ data, openUnread = false, onReply, onRead, onOpen, empty = "مفيش رسايل لسه" }: { data: MessagesPayload | undefined; openUnread?: boolean; onReply: ReplyFn; onRead: (ids: number[]) => void; onOpen: (l: MessageLink) => void; empty?: string }) {
  const threads = useMemo(() => threadsOf(data), [data]);
  const [shown, setShown] = useState(30);
  if (!data) return <p className="py-8 text-center text-gray-400">جاري التحميل…</p>;
  if (!threads.length) return <p className="py-8 text-center text-gray-400">{empty}</p>;
  return (
    <div className="flex flex-col gap-2">
      {threads.slice(0, shown).map((t) => (
        <ThreadCard key={t.root.id} t={t} me={data.me} names={data.names} photos={data.photos} startOpen={openUnread && t.unread.length > 0} onReply={onReply} onRead={onRead} onOpen={onOpen} />
      ))}
      {threads.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + 30)} className={btnPlain}>
          الأقدم ({threads.length - shown})
        </button>
      )}
    </div>
  );
}

// 🔔 شباك الرسالة الجديدة أول ما الصفحة تتفتح - the new-message popup when the page opens
export function NewMessagePopup({ fresh, onClose, onShow, onOpen }: { fresh: ControlMessage[]; onClose: () => void; onShow: () => void; onOpen: (l: MessageLink) => void }) {
  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-4" role="alertdialog" aria-modal="true" aria-label="رسالة جديدة" dir="rtl">
      <div className="flex max-h-full w-full max-w-[520px] flex-col rounded-2xl border border-brandOrange/70 bg-card shadow-2xl">
        <h2 className="shrink-0 border-b border-cardBorder px-4 py-3 text-[20px] font-extrabold text-white">💬 {fresh.length === 1 ? "رسالة جديدة" : `${fresh.length} رسايل جديدة`}</h2>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          {fresh.map((m) => (
            <div key={m.id} className="rounded-xl border border-cardBorder bg-background/60 p-3">
              <p className="text-[13px] text-gray-400">
                <b className="text-gray-200">{m.senderName}</b> · <span className="font-numbers">{when(m.at)}</span>
              </p>
              <p className="whitespace-pre-wrap break-words text-[18px] leading-relaxed text-white">{m.body}</p>
              {m.link && <LinkChip link={m.link} onOpen={onOpen} />}
            </div>
          ))}
        </div>
        <div className="flex shrink-0 gap-2 border-t border-cardBorder p-3">
          <button type="button" onClick={onClose} className={`${btnMain} min-h-[48px] flex-1`}>
            ✓ قريتها
          </button>
          <button type="button" onClick={onShow} className={`${btnPlain} min-h-[48px] flex-1`}>
            ↩️ رد
          </button>
        </div>
      </div>
    </div>
  );
}
