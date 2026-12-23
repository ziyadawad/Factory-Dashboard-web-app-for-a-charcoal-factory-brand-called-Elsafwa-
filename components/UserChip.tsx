"use client";

// 👤 المستخدم الداخل في الهيدر + 🚪 خروج. شارة الأدمن (صورته + "Administrator" + اسمه) في صفحة سجل العمليات بس
// (showProfile)، وباقي الصفحات: الاسم الصغير + خروج زي أي مستخدم
// The signed-in user in the header + sign out. The admin badge (photo + "Administrator" + name) only on the operations-log
// page (showProfile); every other page: the small name + sign out like any user
import { useEffect, useRef, useState } from "react";
import { LogOut, UserRound } from "lucide-react";
import { useShareScope, useViewer } from "@/lib/share-context";

export default function UserChip({ compact = false, showProfile = false }: { compact?: boolean; showProfile?: boolean }) {
  const viewer = useViewer();
  const share = useShareScope();
  const [photoOk, setPhotoOk] = useState(true);
  // الصورة ممكن تفشل قبل ما React يمسك onError: نفحصها بعد التحميل كمان - the photo may fail before React attaches onError
  const imgRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0) setPhotoOk(false);
  }, []);
  const [busy, setBusy] = useState(false);
  // لينك مشاركة / من غير دخول (تجربة): مفيش - a share link / no login (dev): nothing
  if (share || !viewer.name) return null;
  const logout = async () => {
    if (busy || !window.confirm("تخرج من الداشبورد؟")) return;
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.href = "/login";
    }
  };
  const profile = showProfile ? viewer.profile : null;
  return (
    <div className="flex items-center gap-1.5 shrink-0 rounded-xl border border-cardBorder bg-background/60 ps-1.5 pe-1 py-1" dir="rtl">
      {profile ? (
        <>
          {photoOk ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img ref={imgRef} src={profile.photo} alt="" onError={() => setPhotoOk(false)} className="w-9 h-9 rounded-full object-cover border border-amber-400/70" />
          ) : (
            <span className="w-9 h-9 rounded-full grid place-items-center bg-cardBorder border border-amber-400/70">
              <UserRound className="w-5 h-5 text-gray-300" />
            </span>
          )}
          {!compact && (
            <span className="flex flex-col leading-tight text-start" dir="ltr">
              <span className="text-[11px] font-bold tracking-wide text-amber-300">{profile.title}</span>
              <span className="text-[13px] font-extrabold text-white whitespace-nowrap">{profile.name}</span>
            </span>
          )}
        </>
      ) : (
        <span className="flex items-center gap-1 text-[14px] font-bold text-gray-200 whitespace-nowrap" dir="ltr" title="المستخدم الداخل">
          <UserRound className="w-4 h-4 text-gray-400" />
          {viewer.name}
        </span>
      )}
      <button type="button" onClick={logout} disabled={busy} className="p-1.5 rounded-lg hover:bg-cardBorder transition-colors disabled:opacity-50" title="خروج" aria-label="خروج">
        <LogOut className="w-4 h-4 text-gray-300" />
      </button>
    </div>
  );
}
