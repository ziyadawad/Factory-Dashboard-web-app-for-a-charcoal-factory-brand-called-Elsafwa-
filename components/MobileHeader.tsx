"use client";

// 📱 هيدر الموبايل / التابلت: صف واحد = اللوجو + اسم الصفحة (والتاريخ صغير تحته) + 🔄 + ملء الشاشة (لو المتصفح بيدعمه) + صورة
// المستخدم (قايمة: الاسم، شارة Administrator، إدارة المصنع لو مسموحله، خروج). أزرار الصفحة (طلبات التحميل، QR، اختيار
// الشهر…) في صف رفيع تحته بيتزحلق بالعرض. الديسكتوب مش بيستخدمه خالص
// The phone / tablet header: one row = logo + page title (small date under it) + 🔄 + fullscreen (only where supported) +
// the user's avatar (menu: name, Administrator badge, control page if allowed, sign out). The page's buttons (van loads,
// QR, month picker…) sit in a thin horizontally-scrolling row under it. The desktop never uses it
import RolePill from "./control/RolePill";
import { Avatar } from "./control/ui";
import ProfileSheet from "./profile/ProfileSheet";
import { ReactNode, useEffect, useRef, useState } from "react";
import { inPreview } from "@/lib/view-as-client";
import { useRouter } from "next/navigation";
import { LogOut, Maximize2, Minimize2, Settings } from "lucide-react";
import RefreshButton from "./RefreshButton";
import MessageBell from "./control/MessageBell";
import { useShareScope, useViewer } from "@/lib/share-context";
import { DATE_LOCALE } from "@/lib/format";

export default function MobileHeader({ title, isConnected, actions, onAudit, auditActive, bell }: { bell?: React.ReactNode; title: string; isConnected: boolean; actions?: ReactNode; onAudit?: () => void; auditActive?: boolean }) {
  const [date, setDate] = useState("");
  const [canFull, setCanFull] = useState(false);
  const [isFull, setIsFull] = useState(false);
  useEffect(() => {
    const tick = () => setDate(new Date().toLocaleDateString(DATE_LOCALE, { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Cairo" }));
    tick();
    const t = window.setInterval(tick, 60_000);
    // ملء الشاشة: بيظهر بس لو المتصفح بيدعمه (الآيفون لأ) ومش متثبت على الشاشة الرئيسية - only where supported (not iPhone) and not installed
    const standalone = window.matchMedia("(display-mode: standalone)").matches;
    setCanFull(!!document.fullscreenEnabled && !standalone);
    const onFs = () => setIsFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, []);
  const toggleFull = () => {
    const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    p?.catch(() => {});
  };
  return (
    <header className="m-header sticky top-0 z-40 shrink-0 border-b border-cardBorder bg-background/95 backdrop-blur" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="flex items-center gap-2 px-3 py-1.5" style={{ paddingInlineStart: "max(0.75rem, env(safe-area-inset-right))", paddingInlineEnd: "max(0.75rem, env(safe-area-inset-left))" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="الصفوة" className="h-10 w-auto shrink-0" draggable={false} />
        <div className="min-w-0 flex-1 leading-tight">
          <h1 className={`font-extrabold text-white ${bell ? "line-clamp-2 text-[17px] leading-tight" : "truncate text-[19px]"}`}>{title}</h1>
          <p className="truncate text-[12px] text-gray-400">
            {!isConnected && <span className="font-bold text-statusRed">● غير متصل · </span>}
            {date}
          </p>
        </div>
        <RefreshButton className="m-icon-btn" />
        {bell}
        <MessageBell className="grid h-11 w-11 place-items-center" />
        {canFull && (
          <button type="button" onClick={toggleFull} className="m-icon-btn grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder bg-background max-[479px]:hidden" aria-label={isFull ? "خروج من ملء الشاشة" : "ملء الشاشة"}>
            {isFull ? <Minimize2 className="h-5 w-5 text-gray-300" /> : <Maximize2 className="h-5 w-5 text-gray-300" />}
          </button>
        )}
        <UserMenu onAudit={onAudit} auditActive={auditActive} full={canFull ? { on: isFull, toggle: toggleFull } : null} />
      </div>
      {actions && <div className="m-actions flex items-center gap-2 overflow-x-auto px-3 pb-2 [&>*]:shrink-0">{actions}</div>}
    </header>
  );
}

// 👤 صورة / حرف المستخدم ← قايمة صغيرة - the user's photo / initial → a small menu
function UserMenu({ onAudit, auditActive, full }: { onAudit?: () => void; auditActive?: boolean; full: { on: boolean; toggle: () => void } | null }) {
  const viewer = useViewer();
  const share = useShareScope();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  if (share || !viewer.name) return null;
  const logout = async () => {
    if (busy || !window.confirm("تخرج من الداشبورد؟")) return;
    if (inPreview()) return void fetch("/api/auth/logout", { method: "POST" }); // 👁️ المعاينة مبتخرّجش: الرسالة بس - a preview never signs out: the message only
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.href = "/login";
    }
  };
  const audit = viewer.control ? () => (setOpen(false), onAudit ? onAudit() : router.push("/?page=audit")) : null;
  return (
    <div ref={box} className="relative shrink-0">
      {/* الصورة وتحتها شارة الدور، والضغط = القايمة - the photo with the role badge under it; a tap opens the menu */}
      <button type="button" data-user-pill onClick={() => setOpen((o) => !o)} aria-label={`المستخدم: ${viewer.display}`} aria-expanded={open} className="flex min-h-[48px] min-w-[44px] flex-col items-center justify-center gap-0.5">
        <Avatar src={viewer.photo} name={viewer.display} color={viewer.admin ? "#FBBF24" : "#4B5563"} size={34} />
        {viewer.role && <RolePill role={viewer.role} short className="!px-1.5 text-[10px] leading-[14px]" />}
      </button>
      {open && (
        <div role="menu" className="absolute end-0 top-full z-50 mt-2 w-64 rounded-2xl border border-cardBorder bg-card p-2 shadow-2xl">
          <button type="button" role="menuitem" disabled={viewer.legacy} onClick={() => (setOpen(false), setSheet(true))} className="mb-1 flex w-full items-center gap-3 rounded-xl px-2 py-2 text-start hover:bg-cardBorder">
            <Avatar src={viewer.photo} name={viewer.display} color={viewer.admin ? "#FBBF24" : "#4B5563"} size={48} />
            <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
              <b dir="auto" className="max-w-full truncate text-[16px] text-white">{viewer.display}</b>
              {viewer.role && <RolePill role={viewer.role} />}
              <span className="text-[14px] font-bold text-brandOrange">👤 بروفايلي ←</span>
            </span>
          </button>
          {audit && (
            <button type="button" role="menuitem" onClick={audit} className={`flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 text-[16px] font-bold ${auditActive ? "bg-brandOrange/15 text-brandOrange" : "text-gray-200 hover:bg-cardBorder"}`}>
              <Settings className="h-5 w-5" /> إدارة المصنع
            </button>
          )}
          {/* الموبايل الضيق: ملء الشاشة هنا عشان اسم الصفحة ميتقصش - narrow phones: fullscreen lives here so the page title fits */}
          {full && (
            <button type="button" role="menuitem" onClick={() => (setOpen(false), full.toggle())} className="flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 text-[16px] font-bold text-gray-200 hover:bg-cardBorder min-[480px]:hidden">
              {full.on ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />} {full.on ? "خروج من ملء الشاشة" : "ملء الشاشة"}
            </button>
          )}
          <button type="button" role="menuitem" onClick={logout} disabled={busy} className="flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 text-[16px] font-bold text-statusRed hover:bg-statusRed/10 disabled:opacity-50">
            <LogOut className="h-5 w-5" /> خروج
          </button>
        </div>
      )}
      {sheet && <ProfileSheet api="/api/profile" onClose={() => setSheet(false)} onSaved={() => router.refresh()} />}
    </div>
  );
}
