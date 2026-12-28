"use client";

// 📱 هيدر الموبايل / التابلت: صف واحد = اللوجو + اسم الصفحة (والتاريخ صغير تحته) + 🔄 + ملء الشاشة (لو المتصفح بيدعمه) + صورة
// المستخدم (قايمة: الاسم، شارة Administrator، إدارة المصنع لو مسموحله، خروج). أزرار الصفحة (طلبات التحميل، QR، اختيار
// الشهر…) في صف رفيع تحته بيتزحلق بالعرض. الديسكتوب مش بيستخدمه خالص
// The phone / tablet header: one row = logo + page title (small date under it) + 🔄 + fullscreen (only where supported) +
// the user's avatar (menu: name, Administrator badge, control page if allowed, sign out). The page's buttons (van loads,
// QR, month picker…) sit in a thin horizontally-scrolling row under it. The desktop never uses it
import { ReactNode, useEffect, useRef, useState } from "react";
import { inPreview } from "@/lib/view-as-client";
import { useRouter } from "next/navigation";
import { LogOut, Maximize2, Minimize2, SlidersHorizontal, UserRound } from "lucide-react";
import RefreshButton from "./RefreshButton";
import NewCustomerBell from "./NewCustomerBell";
import MessageBell from "./control/MessageBell";
import { useShareScope, useViewer } from "@/lib/share-context";
import { DATE_LOCALE } from "@/lib/format";

export default function MobileHeader({ title, isConnected, actions, onAudit, auditActive, onNewCustomers, onCustomerChanges }: { onNewCustomers?: () => void; onCustomerChanges?: () => void; title: string; isConnected: boolean; actions?: ReactNode; onAudit?: () => void; auditActive?: boolean }) {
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
          <h1 className="truncate text-[19px] font-extrabold text-white">{title}</h1>
          <p className="truncate text-[12px] text-gray-400">
            {!isConnected && <span className="font-bold text-statusRed">● غير متصل · </span>}
            {date}
          </p>
        </div>
        <RefreshButton className="m-icon-btn" />
        <NewCustomerBell onOpen={onNewCustomers} onOpenChanges={onCustomerChanges} className="grid h-11 w-11 place-items-center" />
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
  const [photoOk, setPhotoOk] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  if (share || !viewer.name) return null;
  const profile = viewer.admin ? viewer.profile : null;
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
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={`المستخدم: ${viewer.name}`} aria-expanded={open} className={`grid h-11 w-11 place-items-center overflow-hidden rounded-full border ${profile ? "border-amber-400/70" : "border-cardBorder"} bg-cardBorder`}>
        {viewer.photo && photoOk ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={viewer.photo} alt="" onError={() => setPhotoOk(false)} className="h-full w-full object-cover" />
        ) : (
          <UserRound className="h-5 w-5 text-gray-300" />
        )}
      </button>
      {open && (
        <div role="menu" className="absolute end-0 top-full z-50 mt-2 w-64 rounded-2xl border border-cardBorder bg-card p-2 shadow-2xl">
          <div className="px-2 py-2">
            {profile && <span className="mb-1 inline-block rounded-full bg-amber-400/15 px-2 py-0.5 text-[12px] font-bold text-amber-300" dir="ltr">{profile.title}</span>}
            <p className="truncate text-[16px] font-extrabold text-white" dir="ltr" title={profile?.name ?? viewer.name}>
              {profile?.name ?? viewer.name}
            </p>
            {profile && <p className="truncate text-[13px] text-gray-400" dir="ltr">{viewer.name}</p>}
          </div>
          {audit && (
            <button type="button" role="menuitem" onClick={audit} className={`flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 text-[16px] font-bold ${auditActive ? "bg-brandOrange/15 text-brandOrange" : "text-gray-200 hover:bg-cardBorder"}`}>
              <SlidersHorizontal className="h-5 w-5" /> إدارة المصنع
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
    </div>
  );
}
