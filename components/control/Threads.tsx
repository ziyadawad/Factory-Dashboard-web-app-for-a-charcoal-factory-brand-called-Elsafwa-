"use client";

// 💬 لينك الرسالة وشباك الرسالة الجديدة (الداشبورد وتطبيق المناديب). المحادثات نفسها في ChatApp
// A message's link and the new-message popup (dashboard and rep app). The conversations themselves are in ChatApp
import type { ControlMessage, MessageLink } from "@/lib/control-types";
import { btnMain, btnPlain, when } from "./ui";

export const isUnread = (m: ControlMessage, me: string) => m.sender !== me && m.recipients.includes(me) && !m.reads[me];
const LINK_ICON: Record<MessageLink["type"], string> = { invoice: "🧾", customer: "👤", page: "📂" };

export function LinkChip({ link, onOpen }: { link: MessageLink; onOpen: (l: MessageLink) => void }) {
  return (
    <button type="button" onClick={() => onOpen(link)} className="mt-2 inline-flex min-h-[40px] max-w-full items-center gap-1.5 rounded-xl border border-sky-400/60 bg-sky-400/10 px-3 text-[14px] font-bold text-sky-300 hover:bg-sky-400/20">
      <span>{LINK_ICON[link.type]}</span>
      <span className="truncate">افتح: {link.label}</span>
    </button>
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
