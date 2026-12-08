"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Loader2, Lock, X } from "lucide-react";
import { KilnStatus } from "@/lib/types";
import { toEnglishDigits } from "@/lib/format";
import { useIdleClose } from "@/lib/useIdleClose";

// تغيير حالة فرن (بيتفتح من شارة الحالة على كارت الفرن): 3 اختيارات + ملاحظة + مين بيغيّر، ورقم المدير السري
// (أول مرة بس على الجهاز، بعدها 12 ساعة)، وتأكيد "هتغيّر فرن 2 لـ شغالة؟". الحفظ بيكتب Workstation.status في ERPNext
// Change a kiln's status (opened from the status chip on a kiln tile): 3 choices + a note + who, the manager PIN (once
// per device, then 12h), and a confirm step. Saving writes Workstation.status in ERPNext

const CHOICES: {
  status: KilnStatus;
  icon: string;
  label: string;
  ring: string;
  bg: string;
}[] = [
  {
    status: "working",
    icon: "🟢",
    label: "شغالة",
    ring: "border-statusGreen",
    bg: "bg-statusGreen/15",
  },
  {
    status: "maintenance",
    icon: "🟡",
    label: "صيانة",
    ring: "border-[#FFC400]",
    bg: "bg-[#FFC400]/15",
  },
  {
    status: "stopped",
    icon: "🔴",
    label: "متوقفة",
    ring: "border-statusRed",
    bg: "bg-statusRed/15",
  },
];
export const KILN_LABEL: Record<KilnStatus, string> = {
  working: "شغالة",
  maintenance: "صيانة",
  stopped: "متوقفة",
};
const BY_KEY = "elsafwa:kiln-status:by";
const WIDTH = 330;

export default function KilnStatusEditor({
  kiln,
  current,
  anchor,
  onClose,
  onSaved,
}: {
  kiln: string;
  current: KilnStatus;
  anchor: DOMRect;
  onClose: () => void;
  onSaved: (status: KilnStatus) => void;
}) {
  useIdleClose(onClose);
  const [choice, setChoice] = useState<KilnStatus>(current);
  const [note, setNote] = useState("");
  const [by, setBy] = useState("");
  const [pin, setPin] = useState("");
  const [needPin, setNeedPin] = useState<boolean | null>(null); // null = لسه بنسأل - still checking
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({
    top: anchor.bottom + 6,
    left: anchor.left,
  });

  useEffect(() => {
    try {
      setBy(localStorage.getItem(BY_KEY) ?? "");
    } catch {}
    fetch("/api/kiln-status", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { authed?: boolean; pinSet?: boolean }) => {
        setNeedPin(!j.authed);
        if (j.pinSet === false) setError("KILN_PIN مش متظبط على السيرفر (Vercel → Environment Variables)");
      })
      .catch(() => setNeedPin(true));
  }, []);

  // جنب الشارة، وجوه الشاشة دايما - next to the chip, always inside the viewport
  useLayoutEffect(() => {
    const h = box.current?.offsetHeight ?? 360;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // RTL: الحافة اليمين للبوب أوفر على يمين الشارة - RTL: the popover's right edge on the chip's right edge
    let left = anchor.right - WIDTH;
    left = Math.max(8, Math.min(left, vw - WIDTH - 8));
    let top = anchor.bottom + 6;
    if (top + h > vh - 8) top = Math.max(8, anchor.top - h - 6);
    setPos({ top, left });
  }, [anchor, confirming, needPin, error]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      localStorage.setItem(BY_KEY, by.trim());
    } catch {}
    try {
      const response = await fetch("/api/kiln-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kiln,
          status: choice,
          note,
          by,
          ...(needPin ? { pin } : {}),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        needPin?: boolean;
      };
      if (response.ok && body.ok) {
        onSaved(choice);
        onClose();
        return;
      }
      if (body.needPin) {
        setNeedPin(true);
        setPin("");
      } else if (response.status !== 401) setNeedPin(false); // الرقم اتقبل - the PIN was accepted
      setError(body.error === "pin required" ? "اكتب الرقم السري" : (body.error ?? "حصل خطأ — جرّب تاني"));
      setConfirming(false);
    } catch {
      setError("مفيش اتصال — جرّب تاني");
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  const changed = choice !== current;
  const canSave = changed && !busy && needPin !== null && (!needPin || pin.trim().length > 0);
  const kilnName = toEnglishDigits(kiln);

  return (
    <div className="fixed inset-0 below-hdr z-[60]" onClick={onClose} role="presentation">
      <div
        ref={box}
        role="dialog"
        aria-label={`تغيير حالة ${kilnName}`}
        onClick={(e) => e.stopPropagation()}
        className="fixed rounded-2xl border border-cardBorder bg-card shadow-2xl p-3 text-[15px] text-gray-200"
        style={{ top: pos.top, left: pos.left, width: WIDTH }}
      >
        <div className="flex items-center gap-2 mb-2">
          <p className="font-extrabold text-white text-[17px]">حالة {kilnName}</p>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="ms-auto p-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/5">
            <X size={18} />
          </button>
        </div>

        {confirming ? (
          <div className="py-2 text-center">
            <p className="text-[18px] font-bold text-white leading-[1.8]">
              هتغيّر {kilnName} لـ {KILN_LABEL[choice]}؟
            </p>
            <p className="text-gray-400 text-[13px]">
              من «{KILN_LABEL[current]}»{note.trim() ? ` · ${note.trim()}` : ""}
            </p>
            <div className="flex gap-2 mt-3">
              <button
                type="button"
                disabled={busy}
                onClick={save}
                className="flex-1 rounded-xl bg-brandOrange text-black font-extrabold py-2 hover:brightness-110 disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                {busy && <Loader2 size={16} className="animate-spin" />}
                تأكيد
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirming(false)}
                className="flex-1 rounded-xl border border-cardBorder py-2 hover:bg-white/5"
              >
                رجوع
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              {CHOICES.map((c) => (
                <button
                  key={c.status}
                  type="button"
                  onClick={() => setChoice(c.status)}
                  className={`rounded-xl border-2 py-2 font-bold flex flex-col items-center gap-0.5 ${
                    choice === c.status ? `${c.ring} ${c.bg} text-white` : "border-cardBorder text-gray-300 hover:bg-white/5"
                  }`}
                >
                  <span className="text-[18px] leading-none">{c.icon}</span>
                  {c.label}
                  {c.status === current && <span className="text-[11px] text-gray-500 font-normal">(دلوقتي)</span>}
                </button>
              ))}
            </div>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={choice === "maintenance" ? "سبب الصيانة… (اختياري)" : "ملاحظة… (اختياري)"}
              rows={2}
              maxLength={300}
              className="mt-2 w-full resize-none rounded-xl bg-background/70 border border-cardBorder px-3 py-1.5 outline-none focus:border-gray-500 placeholder:text-gray-500"
            />
            <input
              value={by}
              onChange={(e) => setBy(e.target.value)}
              placeholder="مين بيغيّر؟ (اسمك)"
              maxLength={60}
              className="mt-1.5 w-full rounded-xl bg-background/70 border border-cardBorder px-3 py-1.5 outline-none focus:border-gray-500 placeholder:text-gray-500"
            />
            {needPin && (
              <label className="mt-1.5 flex items-center gap-2 rounded-xl bg-background/70 border border-cardBorder px-3 py-1.5 focus-within:border-gray-500">
                <Lock size={15} className="text-gray-400 shrink-0" />
                <input
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="رقم المدير السري"
                  className="flex-1 min-w-0 bg-transparent outline-none placeholder:text-gray-500"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && canSave) setConfirming(true);
                  }}
                />
              </label>
            )}
            {error && <p className="mt-2 rounded-lg bg-statusRed/10 border border-statusRed/40 text-statusRed px-2 py-1 text-[13px] leading-[1.7]">{error}</p>}
            <button
              type="button"
              disabled={!canSave}
              onClick={() => setConfirming(true)}
              className="mt-2 w-full rounded-xl bg-brandOrange text-black font-extrabold py-2 hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {needPin === null ? "…" : changed ? `حفظ — ${KILN_LABEL[choice]}` : "اختار حالة جديدة"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
