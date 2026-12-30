"use client";

import { useState } from "react";
import { useViewer } from "@/lib/share-context";

// صورة المندوب الدايرية بحلقة بلونه: public/reps/<id>.jpg (id من sales.reps في الكونفج). لو الصورة مش موجودة = أول حروف اسمه
// A rep's round photo with a ring in his color: public/reps/<id>.jpg (id from sales.reps in the config).
// If the file is missing, his initials are shown instead
export function repInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  // ZWNJ بين الحروف عشان ميتلزقوش في بعض - a ZWNJ between letters so they don't join
  return words
    .slice(0, 2)
    .map((w) => w[0])
    .join("‌");
}

export default function RepAvatar({ id, name, color, size, photo, waiting = false }: { id: string; name: string; color: string; size: number; photo?: string | null; waiting?: boolean }) {
  // المرفوعة من «إدارة المصنع» الأول، وإلا public/reps - the one uploaded on the control page first, else public/reps
  const uploaded = useViewer().repPhotos[id];
  const src = photo ?? uploaded ?? `/reps/${id}.jpg`;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  // waiting = لسه مش عارفين فيه صورة مرفوعة ولا لأ: الحروف، مش الصورة القديمة - not known yet whether one was uploaded: initials, never the old photo
  const failed = waiting || failedSrc === src;
  const ring = Math.max(2, Math.round(size / 18));
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-full overflow-hidden font-extrabold text-white select-none"
      style={{ width: size, height: size, boxShadow: `0 0 0 ${ring}px ${color}`, background: color, fontSize: Math.round(size * 0.4) }}
      title={name}
      aria-hidden
    >
      {failed ? (
        <span className="leading-none">{repInitials(name)}</span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="w-full h-full object-cover" onError={() => setFailedSrc(src)} draggable={false} />
      )}
    </span>
  );
}
