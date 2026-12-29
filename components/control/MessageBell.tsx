"use client";

// 💬 جرس الرسايل جنب اسم المستخدم: رقم أحمر + شباك للرسالة الجديدة + المحادثات والرد. بيسأل كل settings.bellSeconds
// والتاب ظاهر بس (وده كمان اللي بيقول إن المستخدم أونلاين)
// The message bell beside the username: a red badge + a popup for a new message + the conversations and replies. It polls
// every settings.bellSeconds while the tab is visible (which also marks the user online)
import { requestVanLoadOpen } from "@/lib/van-load-alerts";
import { markNav } from "@/lib/nav-pages";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { MessageSquareText } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import { customerHref } from "@/lib/customer-link";
import type { ControlMessage, MessageLink, MessagesPayload } from "@/lib/control-types";
import { useShareScope, useViewer } from "@/lib/share-context";
import { usePolling } from "@/lib/usePolling";
import InvoicePaymentsBox from "../InvoicePayments";
import { getJson, Modal, postJson } from "./ui";
import Threads, { isUnread, NewMessagePopup, type ReplyFn } from "./Threads";

const URL_ = "/api/control/messages";
// الداشبورد بيسمع الحدث ده ويفتح الصفحة من غير تحميل - the dashboard listens to this and switches without a reload
export const OPEN_PAGE_EVENT = "elsafwa:open-page";

export function useMessages() {
  const viewer = useViewer();
  const share = useShareScope();
  const on = !share && !!viewer.name && (!viewer.legacy || viewer.admin);
  const { data, error, mutate } = usePolling<MessagesPayload>(on ? URL_ : null, getJson, viewer.settings.bellSeconds * 1000, on, { keepPreviousData: true, revalidateOnFocus: true });
  const read = useCallback(
    (ids: number[]) => {
      if (!ids.length) return;
      const now = new Date().toISOString();
      // الرقم الأحمر بينزل على طول - the badge drops at once
      void mutate((d) => d && { ...d, messages: d.messages.map((m) => (ids.includes(m.id) ? { ...m, reads: { ...m.reads, [d.me]: now } } : m)) }, { revalidate: false });
      postJson(URL_, { action: "read", ids }).catch(() => mutate());
    },
    [mutate]
  );
  const reply: ReplyFn = useCallback(
    async (thread, to, body) => {
      await postJson(URL_, { action: "reply", thread, to, body });
      await mutate();
    },
    [mutate]
  );
  return { on, data, error, mutate, read, reply, unread: data ? data.messages.filter((m) => isUnread(m, data.me)) : [] };
}

// فتح اللينك: صفحة / عميل / فاتورة، بنفس صلاحيات المستخدم - opening a link (page / customer / invoice) with the user's own permissions
export function useOpenLink(): { open: (l: MessageLink) => void; dialog: React.ReactNode } {
  const router = useRouter();
  const { scope } = useViewer();
  const [invoice, setInvoice] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const open = useCallback(
    (link: MessageLink) => {
      if (link.type === "invoice") return setInvoice(link.id);
      // 🚚 إشعار تحميل: صفحة المبيعات ولوحة المندوب ده فوقها - a van-load notice: the sales page with this rep's sheet open
      const l: MessageLink = link.type === "load" ? { type: "page", id: "sales", label: "" } : link;
      const allowed = !scope || (l.type === "customer" ? scope.routes.includes("/customers") : scope.tiles.includes(l.id) || scope.pages.includes(l.id));
      if (!allowed) return setDenied(true);
      if (l.type === "customer") return router.push(customerHref(l.id, l.label));
      const event = new CustomEvent(OPEN_PAGE_EVENT, { detail: l.id, cancelable: true });
      const inPlace = !window.dispatchEvent(event);
      // بعد فتح الصفحة (الفتح بيقفل اللوحات) - after the page opens (opening closes the panels)
      if (link.type === "load") requestVanLoadOpen(link.id);
      if (inPlace) return;
      markNav("open");
      router.push(dashboardConfig.home.tiles.find((t) => t.id === l.id)?.href ?? `/?page=${encodeURIComponent(l.id)}`);
    },
    [router, scope]
  );
  const dialog = invoice ? (
    <Modal title={<span dir="ltr">{invoice}</span>} onClose={() => setInvoice(null)}>
      <InvoicePaymentsBox invoice={invoice} />
    </Modal>
  ) : denied ? (
    <Modal title="🔒 مش متاحة" onClose={() => setDenied(false)}>
      <p className="text-[17px] text-gray-200">الصفحة دي مش من صلاحياتك — كلم الأدمن.</p>
    </Modal>
  ) : null;
  return { open, dialog };
}

export default function MessageBell({ className = "" }: { className?: string }) {
  const { on, data, unread, read, reply } = useMessages();
  const { admin, settings } = useViewer();
  const { open: openLink, dialog } = useOpenLink();
  const [open, setOpen] = useState(false);
  const [popup, setPopup] = useState<ControlMessage[] | null>(null);
  const [asked, setAsked] = useState<Set<number>>(() => new Set());
  const close = useCallback(() => setOpen(false), []);
  // الأدمن: الردود بالرقم الأحمر بس (الشاشة الكبيرة بتاعته مش بتعرض كلام خاص) - the admin gets the badge only (private text never pops on his big screen)
  const fresh = !admin && settings.popup && !open ? unread.filter((m) => !asked.has(m.id)) : [];
  const freshKey = fresh.map((m) => m.id).join(",");
  useEffect(() => {
    if (!freshKey || popup) return;
    setPopup(fresh);
    setAsked((s) => new Set([...Array.from(s), ...fresh.map((m) => m.id)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freshKey, popup]);
  if (!on) return null;
  const follow = (l: MessageLink) => (setOpen(false), setPopup(null), openLink(l));
  const text = unread.length ? `${unread.length} رسالة جديدة` : "الرسايل";
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={text}
        aria-label={text}
        className={`relative shrink-0 transition-colors rounded-xl border p-2 ${unread.length ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : `border-cardBorder bg-background/60 text-gray-300 hover:bg-cardBorder`} ${className}`}
      >
        <MessageSquareText className="h-5 w-5" />
        {unread.length > 0 && <span className={`absolute grid place-items-center rounded-full bg-statusRed px-1 font-numbers font-extrabold leading-none text-white -end-1.5 -top-1.5 h-5 min-w-[20px] text-[12px]`}>{unread.length > 99 ? "99+" : unread.length}</span>}
      </button>
      {(open || popup || dialog) && createPortal(
        <>
          {open && (
            <Modal title="💬 الرسايل" onClose={close}>
              <Threads data={data} openUnread onReply={reply} onRead={read} onOpen={follow} />
            </Modal>
          )}
          {popup && (
            <NewMessagePopup
              fresh={popup}
              onClose={() => (read(popup.map((m) => m.id)), setPopup(null))}
              onShow={() => (setPopup(null), setOpen(true))}
              onOpen={(l) => (read(popup.map((m) => m.id)), follow(l))}
            />
          )}
          {dialog}
        </>,
        document.body
      )}
    </>
  );
}
