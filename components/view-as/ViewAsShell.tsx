"use client";

// 👁️ شريط المعاينة الثابت + الإطار + لوحة صلاحياته. الشريط برّه الإطار، فبيفضل ظاهر في كل صفحة ومن غير ما يغيّر تصميمها
// The fixed preview bar + the frame + the permissions panel. The bar lives outside the frame, so it stays on every page
// without touching any layout
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { ViewAsInfo } from "@/lib/view-as-info";
import { clearPreviewStorage, TABS_KEY, tellTabs } from "@/lib/view-as-client";
import { VIEW_AS_API, VIEW_AS_PAGE } from "@/lib/view-as";
import { Avatar, btnMain, btnPlain, errorText, LOGO_USER, postJson } from "../control/ui";

export default function ViewAsShell({ info, src }: { info: ViewAsInfo; src: string }) {
  const rep = info.kind === "rep";
  const [panel, setPanel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // خلصت لوحدها: الصفحة بترجع لحساب الأدمن - ran out: the page goes back to the admin's own account
  useEffect(() => {
    const check = () => Date.now() >= info.end && window.location.replace("/?page=audit&ctl=settings");
    const timer = setInterval(check, 5_000);
    return () => clearInterval(timer);
  }, [info.end]);
  // بدأت أو خلصت في تاب تاني: التاب ده بيلحقه - started or ended in another tab: this one follows
  useEffect(() => {
    const follow = (e: StorageEvent) => e.key === TABS_KEY && window.location.replace(VIEW_AS_PAGE);
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, []);
  const leave = async (to: string) => {
    setBusy(true);
    setError(null);
    try {
      await postJson(VIEW_AS_API, { action: "stop" });
      clearPreviewStorage();
      tellTabs();
      window.location.replace(to);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  const list = <Permissions info={info} busy={busy} onEdit={() => leave(`/?page=audit&ctl=${encodeURIComponent(`user:${info.id}`)}`)} />;
  return (
    <div className="fixed inset-0 flex flex-col bg-background" dir="rtl">
      <header className="z-10 flex shrink-0 items-center gap-2 border-b-2 border-amber-400 bg-amber-400 px-3 py-1.5 text-black max-[1023px]:flex-wrap max-[1023px]:gap-y-1" style={{ paddingTop: "max(0.375rem, env(safe-area-inset-top))" }}>
        <Avatar src={info.photo} name={info.name} color={info.color} size={34} contain={info.id === LOGO_USER} />
        <p className="min-w-0 flex-1 text-[17px] font-extrabold leading-tight max-[1023px]:min-w-[calc(100%-60px)] max-[1023px]:text-[15px]">
          👁️ انت شايف السيستم كـ <span className="whitespace-nowrap">{info.name}</span> — مشاهدة فقط
          {error && <span role="alert" className="block text-[14px] text-red-800">⚠️ {error}</span>}
        </p>
        <button type="button" aria-expanded={panel} onClick={() => setPanel((p) => !p)} className={`${btnPlain} !border-black/30 !bg-black/10 !text-black hover:!bg-black/20 ${rep ? "min-[1024px]:hidden" : ""} max-[1023px]:flex-1`}>
          🔐 صلاحياته
        </button>
        <button type="button" disabled={busy} onClick={() => leave("/?page=audit&ctl=settings")} className={`${btnPlain} !border-black !bg-black !text-white hover:!bg-neutral-800 max-[1023px]:flex-1`}>
          ↩️ رجوع لحسابي
        </button>
      </header>
      <div className={`relative flex min-h-0 flex-1 ${rep ? "min-[1024px]:items-center min-[1024px]:justify-center min-[1024px]:gap-8 min-[1024px]:p-4" : ""}`}>
        <iframe
          src={src}
          title={`معاينة ${info.name}`}
          allow="fullscreen; geolocation"
          className={rep ? "h-full w-full border-0 bg-background min-[1024px]:max-h-[844px] min-[1024px]:w-[390px] min-[1024px]:shrink-0 min-[1024px]:rounded-[36px] min-[1024px]:border-[10px] min-[1024px]:border-solid min-[1024px]:border-neutral-700" : "h-full w-full border-0 bg-background"}
        />
        {rep && <aside className="hidden max-h-full w-[420px] overflow-y-auto rounded-2xl border border-cardBorder bg-card p-4 min-[1024px]:block">{list}</aside>}
        {panel && (
          <aside className="absolute inset-y-0 start-0 z-10 w-[min(100%,420px)] overflow-y-auto border-e border-cardBorder bg-card p-4 shadow-2xl">
            <button type="button" onClick={() => setPanel(false)} aria-label="إغلاق" className="absolute end-3 top-3 grid h-11 w-11 place-items-center rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white">
              <X className="h-5 w-5" />
            </button>
            {list}
          </aside>
        )}
      </div>
    </div>
  );
}

function Permissions({ info, busy, onEdit }: { info: ViewAsInfo; busy: boolean; onEdit: () => void }) {
  const row = (title: string, on: boolean, texts: [string, string]) => (
    <span className={`flex items-center gap-2 text-[15px] ${on ? "font-bold text-gray-100" : "text-gray-500"}`}>
      <span aria-hidden>{on ? "✅" : "🚫"}</span>
      <span className="min-w-0 flex-1">{title}</span>
      <span className="shrink-0 text-[12px]">{on ? texts[0] : texts[1]}</span>
    </span>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="pe-14">
        <h2 className="text-[20px] font-extrabold text-white">🔐 صلاحيات {info.name}</h2>
        <p className="text-[14px] text-gray-400">{info.scope}</p>
      </div>
      <button type="button" disabled={busy} onClick={onEdit} className={btnMain}>✏️ عدّل الصلاحيات</button>
      <h3 className="text-[16px] font-extrabold text-white">📄 الصفحات</h3>
      <ul className="flex flex-col gap-1.5">
        {info.pages.map((p) => (
          <li key={p.title}>
            {row(p.title, p.on, ["ظاهرة", "مستخبية"])}
            {p.sections.length > 0 && <ul className="mt-1 flex flex-col gap-1 ps-6">{p.sections.map((s) => <li key={s.title}>{row(s.title, s.on, ["ظاهر", "مستخبي"])}</li>)}</ul>}
          </li>
        ))}
      </ul>
      <h3 className="text-[16px] font-extrabold text-white">⚡ العمليات</h3>
      <ul className="flex flex-col gap-1.5">{info.actions.map((a) => <li key={a.title}>{row(a.title, a.on, ["مسموح", "ممنوع"])}</li>)}</ul>
    </div>
  );
}
