"use client";

// حاجات مشتركة لتابات «إدارة المصنع» والرسايل - shared bits of the control page's tabs and the messages
import { useEffect, useState, type ReactNode } from "react";
import { UserRound, X } from "lucide-react";
import { cairoToday } from "@/lib/cairo-day";

export const btn = "inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-[15px] font-extrabold transition-colors disabled:opacity-40 max-[1023px]:min-h-[44px]";
export const btnPlain = `${btn} border-cardBorder bg-background/60 text-gray-200 hover:bg-cardBorder`;
export const btnMain = `${btn} border-brandOrange bg-brandOrange text-white hover:bg-brandDeepOrange`;
export const btnRed = `${btn} border-statusRed/60 bg-statusRed/10 text-statusRed hover:bg-statusRed/20`;
export const btnGreen = `${btn} border-statusGreen/60 bg-statusGreen/10 text-statusGreen hover:bg-statusGreen/20`;
export const field = "min-w-0 rounded-xl border border-cardBorder bg-background px-3 py-2 text-[16px] text-white outline-none focus:border-brandOrange max-[1023px]:min-h-[44px]";
export const card = "rounded-2xl border border-cardBorder bg-card";
export const errorText = (e: unknown) => (e instanceof Error ? e.message : "حصل خطأ — جرب تاني");

export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}
export async function postJson<T = { ok: true }>(url: string, json: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(json) });
  } catch {
    throw new Error("مفيش نت — محصلش حفظ");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}

// "7:05 م" النهارده، وإلا "26/12 7:05 م" - today's time, else day + time (Cairo)
export function when(iso: string): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", hour: "numeric", minute: "2-digit" });
  const day = at.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  return day === cairoToday() ? time : `${Number(day.slice(8))}/${Number(day.slice(5, 7))} ${time}`;
}

// contain = 🏭 لوجو المصنع: كله باين جوه الدايرة - contain = the factory's logo: all of it inside the circle
export const LOGO_USER = "rep:factory";
export function Avatar({ src, name, color, size = 44, online, contain = false }: { src: string | null; name: string; color?: string | null; size?: number; online?: boolean; contain?: boolean }) {
  const [bad, setBad] = useState<string | null>(null);
  return (
    <span className="relative shrink-0" style={{ width: size, height: size }}>
      {src && bad !== src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={name} onError={() => setBad(src)} className={`h-full w-full rounded-full border-2 ${contain ? "bg-white object-contain" : "object-cover"}`} style={{ borderColor: color ?? "#FBBF24", ...(contain ? { padding: size * 0.1 } : {}) }} />
      ) : (
        <span className="absolute inset-0 grid place-items-center rounded-full border-2 border-cardBorder bg-cardBorder">
          <UserRound className="text-gray-300" style={{ width: size * 0.5, height: size * 0.5 }} />
        </span>
      )}
      {online !== undefined && <span className={`absolute bottom-0 end-0 h-3 w-3 rounded-full ring-2 ring-card ${online ? "bg-statusGreen" : "bg-gray-500"}`} title={online ? "أونلاين" : "أوفلاين"} />}
    </span>
  );
}

export function Modal({ title, onClose, children, wide = false, bare = false }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; bare?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 below-hdr z-[100] flex items-center justify-center bg-black/70 p-4 max-[639px]:p-0" onClick={onClose} role="dialog" aria-modal="true" dir="rtl">
      <div className={`flex max-h-full w-full flex-col rounded-2xl border border-cardBorder bg-card shadow-2xl max-[639px]:h-full max-[639px]:rounded-none ${wide ? "max-w-[1100px]" : "max-w-[620px]"}`} onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center gap-3 border-b border-cardBorder px-4 py-3">
          <div className="min-w-0 flex-1 break-words text-[20px] font-extrabold text-white max-[639px]:text-[18px]">{title}</div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>
        {/* bare = المحتوى بياخد الشباك كله وبيتزحلق بنفسه (الشات) - bare: the content fills the box and scrolls itself (the chat) */}
        <div className={bare ? "flex h-[78vh] min-h-0 flex-col max-[639px]:h-auto max-[639px]:flex-1" : "min-h-0 flex-1 overflow-y-auto p-4"}>{children}</div>
      </div>
    </div>
  );
}

// زرار تشغيل / قفل. readOnly = كلمة بس من غير زرار - an on/off switch; readOnly = plain text, no button
export function Toggle({ on, label, readOnly, onChange, texts = ["ظاهر", "مستخبي"], changed = false }: { on: boolean; label: ReactNode; readOnly: boolean; onChange: (on: boolean) => void; texts?: [string, string]; changed?: boolean }) {
  const state = <span className={`shrink-0 text-[13px] font-bold ${on ? "text-statusGreen" : "text-gray-500"}`}>{on ? texts[0] : texts[1]}</span>;
  const name = (
    <span className="min-w-0 flex-1 text-start text-[15px] font-bold text-gray-100">
      {label}
      {changed && <span className="ms-1.5 rounded-full bg-brandOrange/15 px-1.5 text-[11px] font-bold text-brandOrange">متغير</span>}
    </span>
  );
  if (readOnly) return <div className="flex items-center gap-2 rounded-xl border border-cardBorder/60 bg-background/30 px-3 py-2">{name}{state}</div>;
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex min-h-[44px] w-full items-center gap-2 rounded-xl border border-cardBorder bg-background/50 px-3 py-1.5 hover:border-gray-500">
      {name}
      {state}
      <span dir="ltr" className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? "bg-statusGreen" : "bg-gray-600"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
      </span>
    </button>
  );
}
