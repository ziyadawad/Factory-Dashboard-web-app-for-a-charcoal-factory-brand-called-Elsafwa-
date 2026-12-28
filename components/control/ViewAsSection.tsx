"use client";

// 👁️ شوف السيستم بعين أي يوزر (الأدمن الأساسي بس، مشاهدة فقط) - see the system through any user's eyes (the primary admin only, read-only)
import { useState } from "react";
import type { ControlUser } from "@/lib/control-types";
import { VIEW_AS_API } from "@/lib/view-as";
import { clearPreviewStorage, tellTabs } from "@/lib/view-as-client";
import { Avatar, btnMain, card, errorText, LOGO_USER, postJson } from "./ui";

export default function ViewAsSection({ users, me }: { users: ControlUser[]; me: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      const { url } = await postJson<{ url: string }>(VIEW_AS_API, { action: "start", id });
      clearPreviewStorage();
      tellTabs();
      window.location.assign(url);
    } catch (e) {
      setError(errorText(e));
      setBusy(null);
    }
  };
  return (
    <section className={`${card} flex flex-col gap-3 p-4`}>
      <div>
        <h2 className="text-[18px] font-extrabold text-white">👁️ شوف السيستم بعين أي يوزر</h2>
        <p className="text-[14px] text-gray-400">نفس صفحاته وزرايره وبياناته بالظبط — مشاهدة فقط، ومحدش بيتبلّغ. بتخلص لوحدها بعد ساعتين وبتتسجل في سجل العمليات.</p>
      </div>
      {error && <p role="alert" className="rounded-xl border border-statusRed/50 px-3 py-2 text-[15px] font-bold text-statusRed">{error}</p>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-3">
        {users.filter((u) => u.id !== me).map((u) => (
          <div key={u.id} className="flex flex-col justify-between gap-2 rounded-2xl border border-cardBorder bg-background/40 p-3">
            <div className="flex items-center gap-3">
              <Avatar src={u.photo} name={u.name} color={u.color} size={48} contain={u.id === LOGO_USER} />
              <span className="min-w-0 flex-1">
                <b data-user-name className="block break-words text-[17px] text-white">{u.name}</b>
                <span className="block break-words text-[13px] text-gray-400">{u.control.off ? "⛔ متوقف" : u.role}</span>
              </span>
            </div>
            <button type="button" disabled={!!busy || !!u.control.off} onClick={() => open(u.id)} className={btnMain}>
              {busy === u.id ? "بيفتح…" : <span className="min-w-0 break-words">👁️ افتح كـ {u.name}</span>}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
