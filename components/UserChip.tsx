"use client";

// 👤 المستخدم الداخل في الهيدر: حبة واحدة (الصورة + الاسم + شارة الدور) بتفتح «بروفايلي»، وجنبها 💬 و⚙️ وخروج زراير مدورة لوحدها بنفس
// مقاس باقي زراير الهيدر. المقاس (fit) من الهيدر: full وcompact = كله (compact من غير اسم اللوحة جنب اللوجو)، mini = الاسم مختصر، photo = الصورة والشارة بس
// The signed-in user in the header: one pill (photo + name + role badge) that opens "my profile"; 💬, ⚙️ and sign out are separate
// round buttons beside it, the size of the other header buttons. The size (fit) comes from the header: full and compact = everything
// (compact drops the dashboard's title beside the logo), mini = a shortened name, photo = the photo and the badge only
import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Settings } from "lucide-react";
import { inPreview } from "@/lib/view-as-client";
import { useShareScope, useViewer } from "@/lib/share-context";
import RolePill from "./control/RolePill";
import MessageBell from "./control/MessageBell";
import { Avatar } from "./control/ui";
import ProfileSheet from "./profile/ProfileSheet";

export type UserFit = "full" | "compact" | "mini" | "photo";
const round = "grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full border transition-colors disabled:opacity-50";
const plain = "border-cardBorder bg-background text-gray-300 hover:bg-cardBorder";

export default function UserChip({ fit = "full", onAudit, auditActive = false, bell = true }: {
  fit?: UserFit;
  onAudit?: () => void;
  auditActive?: boolean;
  bell?: boolean; // صفحة العملاء فيها الشارة مرتين: جرس واحد بس - the customers page shows the chip twice: one bell only
}) {
  const viewer = useViewer();
  const share = useShareScope();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState(false);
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
  const small = fit === "photo";
  return (
    <div className={`flex shrink-0 items-center ${fit === "full" || fit === "compact" ? "gap-2" : "gap-1.5"}`} dir="rtl">
      <button
        type="button" data-user-pill onClick={() => !viewer.legacy && setProfile(true)} title={`${viewer.display} — بروفايلي`} aria-label={`بروفايلي: ${viewer.display}`}
        className={`flex shrink-0 items-center rounded-full border bg-background/60 transition-colors hover:bg-cardBorder ${viewer.admin ? "border-amber-400/50" : "border-cardBorder"} ${small ? "flex-col gap-0.5 !rounded-2xl px-1.5 py-1" : `gap-2 py-1 ps-1 ${fit === "mini" ? "pe-2.5" : "pe-3.5"}`}`}
      >
        <Avatar src={viewer.photo} name={viewer.display} color={viewer.admin ? "#FBBF24" : "#4B5563"} size={small ? 32 : 38} />
        {small ? (
          viewer.role && <RolePill role={viewer.role} short className="!px-1.5 text-[10px] leading-[14px]" />
        ) : (
          <span className="flex min-w-0 flex-col items-start gap-0.5">
            <b dir="auto" className={`truncate font-extrabold leading-[18px] text-white ${fit === "mini" ? "max-w-[104px] text-[12px]" : "max-w-[170px] text-[14px]"}`}>{viewer.display}</b>
            {viewer.role && <RolePill role={viewer.role} short={fit === "mini"} className="text-[11px] leading-[16px]" />}
          </span>
        )}
      </button>
      {bell && <MessageBell className={`${round} !rounded-full !p-0`} />}
      {viewer.control && (
        <button type="button" onClick={() => (onAudit ? onAudit() : router.push("/?page=audit"))} aria-current={auditActive ? "page" : undefined} className={`${round} ${auditActive ? "border-amber-400/80 bg-amber-400/15 text-amber-200" : plain}`} title="إدارة المصنع" aria-label="إدارة المصنع">
          <Settings className="h-5 w-5" />
        </button>
      )}
      <button type="button" onClick={logout} disabled={busy} className={`${round} ${plain}`} title="خروج" aria-label="خروج">
        <LogOut className="h-5 w-5" />
      </button>
      {/* الاسم والصورة بيتغيروا في كل حتة من غير تحميل - the name and photo change everywhere without a reload */}
      {profile && <ProfileSheet api="/api/profile" onClose={() => setProfile(false)} onSaved={() => router.refresh()} />}
    </div>
  );
}
