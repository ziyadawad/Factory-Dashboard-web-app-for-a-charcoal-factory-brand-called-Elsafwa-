"use client";

// 👤 المستخدم الداخل في الهيدر + 🚪 خروج. الأدمن: شارته (صورته + "Administrator · ENG: Ziyad Awad") في كل الصفحات مكان
// الاسم الصغير، وجنبها زرار صغير "⚙️ إدارة المصنع". المقاس (fit) من الهيدر: full = كله، compact = الصورة + الاسم،
// وتحتهم mini وphoto. الدور فوق الاسم عند الكل. باقي المستخدمين: الاسم الصغير + خروج
// The signed-in user in the header + sign out. The admin: his badge (photo + "Administrator · ENG: Ziyad Awad") on every
// page in place of the small name, with a small "⚙️ إدارة المصنع" button beside it. The size (fit) comes from the header:
// full = everything, compact = photo + name, photo = the photo only. Every other user: the small name + sign out as before
import { useEffect, useRef, useState } from "react";
import { inPreview } from "@/lib/view-as-client";
import { useRouter } from "next/navigation";
import { LogOut, UserRound } from "lucide-react";
import { useShareScope, useViewer } from "@/lib/share-context";
import RolePill from "./control/RolePill";
import MessageBell from "./control/MessageBell";

// mini = الصورة + الدور + الاسم والأزرار صغيرين فوق بعض، photo = الدور فوق الصورة والأزرار - mini = photo + role + name with tiny stacked
// buttons; photo = the role above the photo and the tiny buttons
export type UserFit = "full" | "compact" | "mini" | "photo";

export default function UserChip({
  fit = "full",
  onAudit,
  auditActive = false,
  bell = true,
}: {
  fit?: UserFit;
  onAudit?: () => void;
  auditActive?: boolean;
  bell?: boolean; // صفحة العملاء فيها الشارة مرتين: جرس واحد بس - the customers page shows the chip twice: one bell only
}) {
  const viewer = useViewer();
  const share = useShareScope();
  const router = useRouter();
  const [photoOk, setPhotoOk] = useState(true);
  // الصورة ممكن تفشل قبل ما React يمسك onError: نفحصها بعد التحميل كمان - the photo may fail before React attaches onError
  const imgRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0) setPhotoOk(false);
  }, []);
  const [busy, setBusy] = useState(false);
  const tight = fit === "photo" || fit === "mini";
  // لينك مشاركة / من غير دخول (تجربة): مفيش - a share link / no login (dev): nothing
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
  const profile = viewer.admin ? viewer.profile : null;
  const logoutButton = (
    <button
      type="button"
      onClick={logout}
      disabled={busy}
      className="p-1.5 rounded-lg hover:bg-cardBorder transition-colors disabled:opacity-50"
      title="خروج"
      aria-label="خروج"
    >
      <LogOut className="w-4 h-4 text-gray-300" />
    </button>
  );
  // ⚙️ إدارة المصنع (صفحة 9): من جوه الداشبورد بيتنقل على طول، ومن صفحة تانية (العملاء) باللينك
  // The control page (page 9): inside the dashboard it switches directly, from another route (customers) by URL
  const openAudit = () => (onAudit ? onAudit() : router.push("/?page=audit"));
  if (!profile) {
    const face =
      viewer.photo && photoOk ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={imgRef} src={viewer.photo} alt="" onError={() => setPhotoOk(false)} className="h-7 w-7 shrink-0 rounded-full border border-cardBorder object-cover" />
      ) : fit === "compact" ? null : (
        <UserRound className="w-4 h-4 text-gray-400" />
      );
    const gear = viewer.control && (
      <button
        type="button"
        onClick={openAudit}
        aria-current={auditActive ? "page" : undefined}
        className={`shrink-0 font-extrabold whitespace-nowrap ${tight ? "rounded-md px-0.5 text-[12px] leading-none" : `rounded-xl border text-[13px] ${fit === "full" ? "px-2 py-1.5" : "px-1.5 py-1"}`} ${auditActive ? "border-amber-400/80 bg-amber-400/15 text-amber-200" : "border-cardBorder bg-background/60 text-gray-200 hover:bg-cardBorder"}`}
        title="إدارة المصنع"
        aria-label="إدارة المصنع"
      >
        ⚙️{fit === "full" && <span> إدارة المصنع</span>}
      </button>
    );
    return (
      <div className={`flex shrink-0 items-center ${fit === "full" ? "gap-1.5" : "gap-1"}`} dir="rtl">
        <div className={`flex items-center shrink-0 rounded-xl border border-cardBorder bg-background/60 py-1 ${fit === "photo" ? "flex-col !items-center" : ""} ${fit === "full" ? "gap-1.5 ps-1.5 pe-1" : "gap-1 ps-1.5 pe-0.5"}`} dir="rtl">
          {fit === "photo" && viewer.role && <RolePill role={viewer.role} className="!px-1.5 text-[10px] leading-[15px]" />}
          <span className={fit === "photo" ? "flex items-center gap-1.5" : "contents"}>
          <span className="flex items-center gap-1.5 text-[14px] font-bold leading-tight text-gray-200 whitespace-nowrap" dir="ltr" title={`المستخدم الداخل: ${viewer.name}`}>
            {face}
            {fit !== "photo" && (
              <span className="flex flex-col items-start gap-0.5">
                {viewer.role && <RolePill role={viewer.role} className="text-[11px] leading-[17px]" />}
                {viewer.name}
              </span>
            )}
          </span>
          {tight ? (
            <span className={`flex items-center ${fit === "mini" ? "flex-col gap-0.5" : "gap-1"}`}>
              {bell && <MessageBell tiny />}
              <button type="button" onClick={logout} disabled={busy} className="p-0.5 rounded-md hover:bg-cardBorder disabled:opacity-50" title="خروج" aria-label="خروج">
                <LogOut className="w-3.5 h-3.5 text-gray-300" />
              </button>
              {gear}
            </span>
          ) : (
            logoutButton
          )}
          </span>
        </div>
        {bell && !tight && <MessageBell className={fit === "full" ? "" : "!p-1.5"} />}
        {!tight && gear}
      </div>
    );
  }
  return (
    <div
      className={`flex items-center shrink-0 ${fit === "full" ? "gap-2" : "gap-1.5"}`}
      dir="rtl"
    >
      <div
        className={`flex items-center shrink-0 rounded-xl border border-amber-400/40 bg-background/60 ps-1 pe-0.5 py-1 ${fit === "full" ? "gap-1.5" : "gap-1"} ${fit === "photo" ? "flex-col" : ""}`}
        title={`${profile.title} · ${profile.name}`}
      >
        {fit === "photo" && viewer.role && <RolePill role={viewer.role} className="!px-1.5 text-[10px] leading-[15px]" />}
        <span className={fit === "photo" ? "flex items-center gap-1.5" : "contents"}>
        {photoOk ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={imgRef}
            src={profile.photo}
            alt={profile.name}
            onError={() => setPhotoOk(false)}
            className={`${fit === "photo" ? "w-7 h-7" : "w-9 h-9"} shrink-0 rounded-full object-cover border border-amber-400/70`}
          />
        ) : (
          <span className={`${fit === "photo" ? "w-7 h-7" : "w-9 h-9"} shrink-0 rounded-full grid place-items-center bg-cardBorder border border-amber-400/70`}>
            <UserRound className="w-5 h-5 text-gray-300" />
          </span>
        )}
        {fit !== "photo" && (
          <span className="flex flex-col leading-tight text-start" dir="ltr">
            {viewer.role && <RolePill role={viewer.role} className="self-start text-[11px] leading-[17px]" />}
            <span
              className={`${fit === "full" ? "text-[13px]" : "text-[12px]"} font-extrabold text-white whitespace-nowrap`}
            >
              {profile.name}
            </span>
          </span>
        )}
        {tight ? (
          // أضيق درجة: 🚪 و⚙️ صغيرين فوق بعض جنب الصورة - the tightest step: tiny 🚪 and ⚙️ stacked beside the photo
          <span className={`flex items-center ${fit === "mini" ? "flex-col gap-0.5" : "gap-1"}`}>
            {bell && <MessageBell tiny />}
            <button
              type="button"
              onClick={logout}
              disabled={busy}
              className="p-0.5 rounded-md hover:bg-cardBorder disabled:opacity-50"
              title="خروج"
              aria-label="خروج"
            >
              <LogOut className="w-3.5 h-3.5 text-gray-300" />
            </button>
            <button
              type="button"
              onClick={openAudit}
              aria-current={auditActive ? "page" : undefined}
              className={`px-0.5 rounded-md text-[12px] leading-none ${auditActive ? "bg-amber-400/20" : "hover:bg-cardBorder"}`}
              title="إدارة المصنع"
              aria-label="إدارة المصنع"
            >
              ⚙️
            </button>
          </span>
        ) : (
          logoutButton
        )}
        </span>
      </div>
      {bell && !tight && <MessageBell className={fit === "full" ? "" : "!p-1.5"} />}
      {!tight && (
        <button
          type="button"
          onClick={openAudit}
          aria-current={auditActive ? "page" : undefined}
          className={`shrink-0 rounded-xl border ${fit === "full" ? "px-2.5" : "px-2"} py-1.5 text-[13px] font-extrabold whitespace-nowrap transition-colors ${
            auditActive
              ? "border-amber-400/80 bg-amber-400/15 text-amber-200"
              : "border-cardBorder bg-background/60 text-gray-200 hover:bg-cardBorder"
          }`}
          title="إدارة المصنع"
          aria-label="إدارة المصنع"
        >
          ⚙️{fit === "full" && <span> إدارة المصنع</span>}
        </button>
      )}
    </div>
  );
}
