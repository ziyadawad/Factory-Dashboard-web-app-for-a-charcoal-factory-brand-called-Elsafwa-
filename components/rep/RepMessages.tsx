"use client";

// 💬 رسايل الإدارة في تطبيق المناديب: جرس + شباك للجديد + رد. فوق شاشة الفاتورة مش بيفتح شباك (busy) — الرقم الأحمر بس
// The management's messages in the rep app: a bell + a popup for new ones + replies. No popup over an unfinished invoice
// (busy) — the red badge only
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MessageSquareText } from "lucide-react";
import type { ControlMessage, MessageLink, MessagesPayload } from "@/lib/control-types";
import { usePolling } from "@/lib/usePolling";
import ChatApp, { type SendFn } from "../control/ChatApp";
import { isUnread, NewMessagePopup } from "../control/Threads";
import { Modal } from "../control/ui";
import { repFetch } from "./api";

export type RepMessagesData = MessagesPayload & { on: boolean; popup: boolean; everySeconds: number; photo: string | null; display?: string | null };
const URL_ = "/api/rep/messages";
const get = (url: string) => repFetch<RepMessagesData>(url);

export function useRepMessages(active: boolean) {
  const [every, setEvery] = useState(30);
  const swr = usePolling<RepMessagesData>(active ? URL_ : null, get, every * 1000, active, { keepPreviousData: true, revalidateOnFocus: true, revalidateOnReconnect: true });
  useEffect(() => {
    if (swr.data?.everySeconds) setEvery(swr.data.everySeconds);
  }, [swr.data?.everySeconds]);
  return swr;
}

export default function RepMessages({ swr, busy, className, onOpen }: { swr: ReturnType<typeof useRepMessages>; busy: boolean; className: string; onOpen: (l: MessageLink) => void }) {
  const { data, mutate } = swr;
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState<string | null>(null);
  const [popup, setPopup] = useState<ControlMessage[] | null>(null);
  const [asked, setAsked] = useState<Set<number>>(() => new Set());
  const close = useCallback(() => setOpen(false), []);
  const unread = data ? data.messages.filter((m) => isUnread(m, data.me)) : [];
  const read = useCallback(
    (ids: number[]) => {
      if (!ids.length) return;
      const now = new Date().toISOString();
      void mutate((d) => d && { ...d, messages: d.messages.map((m) => (ids.includes(m.id) ? { ...m, reads: { ...m.reads, [d.me]: now } } : m)) }, { revalidate: false });
      repFetch(URL_, { json: { action: "read", ids } }).catch(() => mutate());
    },
    [mutate]
  );
  const send: SendFn = async (msg) => {
    await repFetch(URL_, { json: { action: "send", ...msg } });
    await mutate();
  };
  const fresh = data?.popup && !busy && !open ? unread.filter((m) => !asked.has(m.id)) : [];
  const freshKey = fresh.map((m) => m.id).join(",");
  useEffect(() => {
    if (!freshKey || popup) return;
    setPopup(fresh);
    setAsked((s) => new Set([...Array.from(s), ...fresh.map((m) => m.id)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freshKey, popup]);
  // من غير رسايل خالص: مفيش جرس يزحم الهيدر - no messages at all: no bell crowding the header
  if (!data?.on || !data.messages.length) return null;
  const follow = (l: MessageLink) => (setOpen(false), setPopup(null), onOpen(l));
  const label = unread.length ? `${unread.length} رسالة جديدة` : "الرسايل";
  return (
    <>
      <button type="button" onClick={() => (setTo(null), setOpen(true))} className={`relative ${className} ${unread.length ? "!border-brandOrange !text-brandOrange" : ""}`} aria-label={label} title={label}>
        <MessageSquareText size={20} />
        {unread.length > 0 && (
          <span dir="ltr" className="absolute -end-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-statusRed px-1 font-numbers text-[11px] font-extrabold leading-none text-white ring-2 ring-background">
            {unread.length > 9 ? "9+" : unread.length}
          </span>
        )}
      </button>
      {(open || popup) && createPortal(
        <>
          {open && (
            <Modal title="💬 الرسايل" onClose={close} wide bare>
              <ChatApp data={data} admin={false} first={to} onSend={send} onRead={read} onOpen={follow} onPoll={() => void mutate()} />
            </Modal>
          )}
          {popup && (
            <NewMessagePopup
              fresh={popup}
              onClose={() => (read(popup.map((m) => m.id)), setPopup(null))}
              onShow={() => (setTo(popup.at(-1)!.sender), setPopup(null), setOpen(true))}
              onOpen={(l) => (read(popup.map((m) => m.id)), follow(l))}
            />
          )}
        </>,
        document.body
      )}
    </>
  );
}
