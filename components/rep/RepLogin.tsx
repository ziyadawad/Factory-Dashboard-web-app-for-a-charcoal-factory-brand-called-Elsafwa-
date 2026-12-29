"use client";

import { useEffect, useState } from "react";
import Keypad from "../operator/Keypad";
import OperatorShell from "../operator/OperatorShell";
import BackToDashboard from "./BackToDashboard";

// factory = 🏭 المصنع (بيع مباشر)، وvan بتاعه = "بيع مباشر من المصنع" - factory = the factory card; its van = the subtitle
type RepChoice = { id: string; name: string; van: string; ready: boolean; factory?: boolean };

// الدخول: اختار المندوب، وبعدين الرقم السري (4 أرقام) بيتبعت أول ما الرابع يتكتب - pick the rep, then the 4-digit PIN
// first = من «أبلكيشن البيع» في الداشبورد: رقم اليوزر ده على طول - from the dashboard's sell page: straight to that user's PIN
export default function RepLogin({ configured, reps, first, fromDashboard = false }: { configured: boolean; reps: RepChoice[]; first?: string; fromDashboard?: boolean }) {
  const [rep, setRep] = useState<RepChoice | null>(() => reps.find((r) => r.id === first && r.ready && configured) ?? null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(configured ? null : "الأرقام السرية لسه متظبطتش على السيرفر (REP_PINS)");

  useEffect(() => {
    if (!rep || pin.length !== 4 || busy) return;
    setBusy(true);
    fetch("/api/rep/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rep: rep.id, pin }) })
      .then(async (res) => {
        if (res.ok) {
          // نسخة الموبايل بتاعة مندوب تاني متتعرضش (كل مندوب بيشوف عملاؤه بس) - never show another rep's cached copy
          try {
            window.localStorage.removeItem("elsafwa:rep:options");
          } catch {}
          window.location.reload();
          return;
        }
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "حصلت مشكلة — جرب تاني");
        setPin("");
        setBusy(false);
      })
      .catch(() => {
        setError("مفيش نت — جرب تاني");
        setPin("");
        setBusy(false);
      });
  }, [pin, busy, rep]);

  return (
    <OperatorShell>
      {fromDashboard && <BackToDashboard className="absolute start-4 top-[max(1rem,env(safe-area-inset-top))] z-10" />}
      <div className="flex min-h-[calc(100dvh-3rem)] flex-col items-center justify-center gap-6">
        <div className="flex flex-col items-center gap-3">
          {/* اللوجو بيلف ببطء وبينوّر وهو بيكتب الرقم (ونبضة مع كل رقم) - the logo turns slowly and glows while the PIN is typed (a pulse per digit) */}
          <span className={`rep-logo ${rep ? "rep-logo-live" : ""}`} style={{ ["--glow" as string]: String(0.35 + pin.length * 0.12) }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img key={pin.length} src="/rep/logo-round.png" alt="الصفوة" className={`h-24 w-24 rounded-full ${rep && pin.length ? "rep-logo-beat" : ""}`} />
          </span>
          <h1 className="text-[28px] font-extrabold text-white">🧾 فواتير مصنع الصفوة</h1>
          <p className="text-gray-400 text-[17px]">{rep ? `${rep.name} — اكتب رقمك السري` : "انت مين؟"}</p>
        </div>

        {!rep ? (
          <div className="grid w-full grid-cols-2 gap-3">
            {reps.map((r) => (
              // كلهم شكل واحد وبيتضغطوا (والمصنع الخامس بعرض الصفين)؛ اللي ملوش رقم سري على السيرفر بيقول كده لما يتضغط
              // All look the same and are tappable (the 5th, the factory, spans both columns); one with no PIN says so
              <button
                key={r.id}
                type="button"
                onClick={() => {
                  if (!configured || !r.ready) {
                    setError(`${r.name} ملوش رقم سري متسجل على السيرفر لسه — كلّم الإدارة`);
                    return;
                  }
                  setError(null);
                  setRep(r);
                }}
                className={`flex flex-col items-center gap-1 rounded-2xl border border-cardBorder bg-card/80 px-3 py-5 active:scale-[0.98] ${r.factory ? "col-span-2" : ""}`}
              >
                <span className="text-[34px]">{r.factory ? "🏭" : "🚚"}</span>
                <span className="text-[19px] font-extrabold text-white text-center">{r.name}</span>
                <span className="text-[14px] text-gray-400">{r.van}</span>
              </button>
            ))}
          </div>
        ) : (
          <>
            <div dir="ltr" className="flex gap-4">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={`h-5 w-5 rounded-full border-2 ${i < pin.length ? "border-brandOrange bg-brandOrange" : "border-gray-500"}`} />
              ))}
            </div>
            <div className="w-full max-w-[340px]">
              <Keypad
                value={pin}
                maxLength={4}
                disabled={busy}
                onChange={(v) => {
                  setError(null);
                  setPin(v);
                }}
              />
            </div>
            <button type="button" onClick={() => (setRep(null), setPin(""), setError(null))} className="text-[16px] font-bold text-gray-400 underline underline-offset-4">
              مش أنا — رجوع
            </button>
          </>
        )}
        <p className={`min-h-[28px] text-center text-[17px] font-bold ${error ? "text-statusRed" : "text-transparent"}`} role="alert">
          {error ?? "."}
        </p>
      </div>
    </OperatorShell>
  );
}
