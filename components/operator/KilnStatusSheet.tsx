"use client";

// "🔥 حالة الأفران" في شاشة الأوبريتر: كارت كبير لكل فرن بحالته ولونه و"آخر تعديل" (مين وامتى). الضغط على فرن ← اختار الحالة
// ← ملاحظة (اختياري) ← حفظ. نفس الـ API ونفس الحالات اللي الداشبورد بيستخدمها (/api/kiln-status ← Workstation.status في
// ERPNext + سجل kiln_status_log في Neon)، فأي تغيير من أي ناحية بيبان في التانية
// "🔥 حالة الأفران" on the operator screen: a big card per kiln with its status, color and "آخر تعديل" (who and when).
// Tap a kiln → pick the status → optional note → save. The same API and statuses the dashboard uses (/api/kiln-status →
// Workstation.status in ERPNext + the kiln_status_log in Neon), so a change on either side shows on the other

import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { formatTime12 } from "@/lib/format";
import { usePolling } from "@/lib/usePolling";
import { kilnNumber } from "@/lib/batches";
import { KilnStatus } from "@/lib/types";
import { OPERATOR_BY_KEY } from "./BatchEditSheet";

type Change = { kiln: string; from: KilnStatus; to: KilnStatus; note: string; by: string; at: string };
type Live = { kilns: { name: string; status: KilnStatus }[]; latest: Record<string, Change> };

// نفس الحالات والأسامي اللي في الداشبورد (KilnStatusEditor) - the same statuses and labels as the dashboard
const STATUS: Record<KilnStatus, { icon: string; label: string; ring: string; bg: string; text: string }> = {
  working: { icon: "🟢", label: "شغالة", ring: "border-statusGreen", bg: "bg-statusGreen/15", text: "text-statusGreen" },
  maintenance: { icon: "🟡", label: "صيانة", ring: "border-[#FFC400]", bg: "bg-[#FFC400]/15", text: "text-[#FFC400]" },
  stopped: { icon: "🔴", label: "متوقفة", ring: "border-statusRed", bg: "bg-statusRed/15", text: "text-statusRed" },
};
const ORDER: KilnStatus[] = ["working", "maintenance", "stopped"];

async function fetcher(url: string): Promise<Live> {
  const res = await fetch(url, { cache: "no-store" });
  if (res.status === 401) {
    window.location.reload();
    throw new Error("login required");
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const cairoDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(d);
function whenText(iso: string) {
  const d = new Date(iso);
  const day = cairoDay(d);
  const today = cairoDay(new Date());
  const yesterday = cairoDay(new Date(Date.now() - 86_400_000));
  return `${day === today ? "النهارده" : day === yesterday ? "امبارح" : day} ${formatTime12(iso)}`;
}

export default function KilnStatusSheet({ onClose }: { onClose: () => void }) {
  const live = usePolling<Live>("/api/kiln-status?live=1", fetcher, 10_000, true);
  const [picked, setPicked] = useState<string | null>(null);
  const [choice, setChoice] = useState<KilnStatus>("working");
  const [note, setNote] = useState("");
  const [by, setBy] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // الحالة اللي اتحفظت بتبان على طول لحد ما ERPNext يرجعها - a saved status shows at once until ERPNext returns it
  const [saved, setSaved] = useState<Record<string, KilnStatus>>({});

  useEffect(() => {
    try {
      setBy(localStorage.getItem(OPERATOR_BY_KEY) ?? "");
    } catch {}
  }, []);

  const kilns = (live.data?.kilns ?? []).map((k) => ({ ...k, status: saved[k.name] ?? k.status }));
  const current = kilns.find((k) => k.name === picked);

  const open = (name: string, status: KilnStatus) => {
    setPicked(name);
    setChoice(status);
    setNote("");
    setError(null);
  };

  const save = async () => {
    if (!picked) return;
    setBusy(true);
    setError(null);
    try {
      localStorage.setItem(OPERATOR_BY_KEY, by.trim());
    } catch {}
    try {
      const res = await fetch("/api/kiln-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kiln: picked, status: choice, note: note.trim(), by: by.trim() }),
      });
      if (res.status === 401) {
        window.location.reload();
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (res.ok && body.ok) {
        setSaved((s) => ({ ...s, [picked]: choice }));
        setPicked(null);
        await live.mutate();
        setSaved((s) => Object.fromEntries(Object.entries(s).filter(([name]) => name !== picked)));
        return;
      }
      setError(body.error ?? "حصل خطأ — جرّب تاني");
    } catch {
      setError("مفيش اتصال — جرّب تاني");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 overflow-y-auto overscroll-contain bg-background" role="dialog" aria-modal="true" aria-label="حالة الأفران">
      <div aria-hidden className="pointer-events-none fixed -top-40 left-1/2 -translate-x-1/2 h-[380px] w-[480px] rounded-full bg-brandOrange/15 blur-[120px]" />
      <div className="relative mx-auto flex min-h-full w-full max-w-[560px] flex-col gap-5 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-3">
          <div className="h-12 w-12" />
          <h2 className="text-[22px] font-extrabold text-white">🔥 حالة الأفران</h2>
          <button type="button" onClick={onClose} className="flex h-12 w-12 items-center justify-center rounded-2xl border border-cardBorder bg-card text-gray-200" aria-label="إغلاق">
            <X size={24} />
          </button>
        </div>

        {live.error && !live.data && <p className="text-center text-[15px] text-statusRed">ERPNext مش بيرد — بنحاول تاني…</p>}
        {!live.data && !live.error && <Loader2 size={28} className="mx-auto animate-spin text-gray-500" />}

        {/* الأفران: كارت كبير لكل فرن - the kilns: a big card each */}
        <div className="grid grid-cols-2 gap-3">
          {kilns.map((k) => {
            const s = STATUS[k.status];
            const last = live.data?.latest[k.name];
            return (
              <button
                key={k.name}
                type="button"
                onClick={() => open(k.name, k.status)}
                className={`flex min-h-[150px] flex-col items-center justify-center gap-1.5 rounded-3xl border-2 ${s.ring} ${s.bg} px-3 py-4 text-center`}
              >
                <span className="text-[17px] font-bold text-gray-200">فرن</span>
                <span className="font-numbers text-[44px] font-extrabold leading-none text-white">{kilnNumber(k.name)}</span>
                <span className={`text-[19px] font-extrabold ${s.text}`}>
                  {s.icon} {s.label}
                </span>
                <span className="text-[12px] leading-snug text-gray-400">
                  {last ? (
                    <>
                      آخر تعديل: <span className="font-numbers">{whenText(last.at)}</span>
                      {last.by && <span className="block">{last.by}</span>}
                    </>
                  ) : (
                    "آخر تعديل: —"
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* اختيار الحالة الجديدة - picking the new status */}
      {picked && current && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60" onClick={() => !busy && setPicked(null)}>
          <div
            className="flex w-full max-w-[560px] flex-col gap-4 rounded-t-3xl border border-cardBorder bg-card px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-center text-[21px] font-extrabold text-white">{picked}</h3>
            {live.data?.latest[picked]?.note && <p className="text-center text-[14px] text-gray-400">آخر ملاحظة: {live.data.latest[picked].note}</p>}
            <div className="grid grid-cols-3 gap-2">
              {ORDER.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setChoice(st)}
                  className={`flex h-[76px] flex-col items-center justify-center rounded-2xl border-2 text-[18px] font-extrabold ${choice === st ? `${STATUS[st].ring} ${STATUS[st].bg} text-white` : "border-cardBorder bg-background/60 text-gray-300"}`}
                >
                  <span className="text-[24px]">{STATUS[st].icon}</span>
                  {STATUS[st].label}
                </button>
              ))}
            </div>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={300}
              placeholder="ملاحظة (اختياري)"
              className="h-[52px] rounded-2xl border border-cardBorder bg-background/70 px-4 text-[17px] text-white outline-none focus:border-brandOrange"
            />
            <input
              value={by}
              onChange={(e) => setBy(e.target.value)}
              maxLength={40}
              placeholder="اسمك (اختياري)"
              className="h-[52px] rounded-2xl border border-cardBorder bg-background/70 px-4 text-[17px] text-white outline-none focus:border-brandOrange"
            />
            {error && <p className="text-center text-[15px] font-bold text-statusRed">{error}</p>}
            <div className="grid grid-cols-[2fr_1fr] gap-3">
              <button
                type="button"
                disabled={busy || choice === current.status}
                onClick={save}
                className="flex h-[60px] items-center justify-center rounded-2xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-[20px] font-extrabold text-white disabled:opacity-50"
              >
                {busy ? <Loader2 size={22} className="animate-spin" /> : "💾 حفظ"}
              </button>
              <button type="button" disabled={busy} onClick={() => setPicked(null)} className="h-[60px] rounded-2xl border border-cardBorder bg-background/60 text-[18px] font-bold text-gray-200">
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
