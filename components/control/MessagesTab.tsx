"use client";

// 💬 الرسايل: شات زي واتساب ويب. الأدمن بيشوف كل الناس وجروبات البث، والباقي محادثاتهم بس
// Messages: a WhatsApp-Web-like chat. Admins see everyone and the broadcast groups; the rest see their own conversations
import type { ControlPayload } from "@/lib/control-types";
import ChatApp from "./ChatApp";
import { useMessages, useOpenLink } from "./MessageBell";
import { card, errorText } from "./ui";

export default function MessagesTab({ admin, users, to }: { admin: boolean; users: ControlPayload["users"]; to: string | null }) {
  const m = useMessages();
  const link = useOpenLink();
  return (
    <div className={`${card} flex h-full min-h-[420px] flex-col overflow-hidden max-[1023px]:h-[calc(100dvh-250px)]`}>
      {m.error && !m.data ? (
        <p className="py-10 text-center text-statusRed">{errorText(m.error)}</p>
      ) : (
        <ChatApp key={to ?? ""} data={m.data} admin={admin} users={users} first={to} onSend={m.send} onRead={m.read} onOpen={link.open} onPoll={() => void m.mutate()} />
      )}
      {link.dialog}
    </div>
  );
}
