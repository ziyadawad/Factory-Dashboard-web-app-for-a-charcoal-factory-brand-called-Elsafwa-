"use client";

// 📍 رفع لوكيشن العميل من GPS الموبايل بس (مفيش كتابة إحداثيات بالإيد): بيستنى أدق نقطة لحد 15 ثانية، وبيرفض لو الدقة أسوأ من
// maxAccuracyM، وبيبيّن الخريطة والدقة وتحذير لو في عميل متسجل قريب جداً، وشرح فتح الـ GPS للأندرويد والآيفون
// The customer's location from the phone GPS only (no typed coordinates): waits up to 15 s for the best fix, refuses one worse
// than maxAccuracyM, shows the map, the accuracy and a warning about a very close customer, and how to turn the GPS on
import { useEffect, useRef, useState } from "react";
import { Loader2, LocateFixed } from "lucide-react";
import { mapEmbed, NEW_CUSTOMERS, type NearCustomer } from "@/lib/new-customers-types";
import { repFetch } from "./api";

export type Pin = { lat: number; lng: number; accuracy: number; at: number };
export const pinBody = (p: Pin) => ({ lat: p.lat, lng: p.lng, accuracy: p.accuracy, ageMs: Math.max(0, Date.now() - p.at) });

const GOOD_M = 20; // دقة كفاية: مش محتاج يستنى أكتر - good enough: no need to wait longer
const BEST_MS = 15_000;
const NO_FIX_MS = 30_000;
type Problem = "denied" | "off" | "slow" | "far" | "none";
const PROBLEMS: Record<Problem, string> = {
  denied: "الموقع (GPS) مقفول أو مش مسموح للتطبيق",
  off: "الموبايل مش قادر يحدد مكانه — اتأكد إن الموقع (GPS) مفتوح",
  slow: "الموقع اتأخر — اطلع مكان مفتوح وحاول تاني",
  far: "قرّب من المحل وحاول تاني",
  none: "الموبايل / المتصفح ده مش بيدعم تحديد الموقع",
};

function Help() {
  const box = "rounded-xl bg-background/70 px-3 py-2.5 text-[14px] leading-relaxed text-gray-200";
  return (
    <div className="flex flex-col gap-2">
      <div className={box}>
        <p className="font-extrabold text-white">🤖 أندرويد</p>
        <p>١. اسحب من فوق الشاشة وشغّل «الموقع» (Location).</p>
        <p>٢. الإعدادات ← التطبيقات ← Chrome ← الأذونات ← الموقع ← «السماح» وشغّل «الموقع الدقيق».</p>
        <p>٣. في Chrome: اضغط القفل 🔒 جنب العنوان ← الأذونات ← الموقع ← سماح.</p>
      </div>
      <div className={box}>
        <p className="font-extrabold text-white">🍏 آيفون</p>
        <p>١. الإعدادات ← الخصوصية والأمن ← خدمات الموقع ← شغّلها.</p>
        <p>٢. من نفس الصفحة: مواقع Safari ← «أثناء استخدام التطبيق» وشغّل «الموقع الدقيق».</p>
      </div>
      <p className="text-[14px] font-bold text-gray-300">بعدها ارجع هنا واضغط «حاول تاني».</p>
    </div>
  );
}

export default function GpsPin({ value, onChange, customerId, label = "📍 ارفع لوكيشن العميل", checkNear = true }: { value: Pin | null; onChange: (p: Pin | null) => void; customerId?: string; label?: string; checkNear?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState<number | null>(null); // أدق نقطة لحد دلوقتي - the best accuracy so far
  const [problem, setProblem] = useState<{ kind: Problem; meters?: number } | null>(null);
  const [near, setNear] = useState<NearCustomer[]>([]);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const locate = () => {
    stop.current?.();
    setProblem(null);
    setNear([]);
    onChange(null);
    if (!navigator.geolocation) return setProblem({ kind: "none" });
    setBusy(true);
    setSeen(null);
    let best: Pin | null = null;
    let done = false;
    const end = () => {
      done = true;
      navigator.geolocation.clearWatch(watch);
      clearTimeout(bestTimer);
      clearTimeout(lastTimer);
      stop.current = null;
    };
    const finish = (failed?: Problem) => {
      if (done) return;
      end();
      setBusy(false);
      if (!best) return setProblem({ kind: failed ?? "slow" });
      if (best.accuracy > NEW_CUSTOMERS.maxAccuracyM) return setProblem({ kind: "far", meters: best.accuracy });
      onChange(best);
      if (!checkNear) return; // الداشبورد: السيرفر بيرجّع القريبين مع الحفظ - the dashboard gets them with the save
      const p = best;
      repFetch<{ near: NearCustomer[] }>(`/api/rep/location?lat=${p.lat}&lng=${p.lng}${customerId ? `&id=${encodeURIComponent(customerId)}` : ""}`, { timeoutMs: 20_000 })
        .then((r) => setNear(r.near))
        .catch(() => {}); // السيرفر بيفحصها تاني وقت الحفظ - the server checks again when saving
    };
    const onFix = (p: GeolocationPosition) => {
      const accuracy = Math.ceil(p.coords.accuracy);
      if (done || !Number.isFinite(accuracy)) return;
      if (!best || accuracy <= best.accuracy) best = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy, at: Date.now() };
      setSeen(best.accuracy);
      if (best.accuracy <= GOOD_M) finish();
    };
    const onFail = (e: GeolocationPositionError) => {
      if (e.code === e.PERMISSION_DENIED) finish("denied");
      else if (e.code === e.POSITION_UNAVAILABLE && !best) finish("off");
    };
    const options: PositionOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: NO_FIX_MS };
    const watch = navigator.geolocation.watchPosition(onFix, onFail, options);
    // المتابعة لوحدها ممكن متبعتش حاجة لو الموبايل مش بيتحرك (المحاولة التانية) - the watch alone may stay silent on a still phone (a second try)
    navigator.geolocation.getCurrentPosition(onFix, onFail, options);
    const bestTimer = setTimeout(() => best && finish(), BEST_MS);
    const lastTimer = setTimeout(() => finish(), NO_FIX_MS);
    stop.current = end;
  };

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={locate}
        disabled={busy}
        className={`flex min-h-[56px] items-center justify-center gap-2 rounded-2xl border px-3 text-[17px] font-extrabold ${
          value ? "border-statusGreen/60 bg-statusGreen/10 text-statusGreen" : problem ? "border-statusRed/60 bg-statusRed/10 text-white" : "border-brandBlue/60 bg-brandBlue/15 text-sky-300"
        }`}
      >
        {busy ? <Loader2 size={20} className="animate-spin" /> : value || problem ? <LocateFixed size={20} /> : null}
        {busy ? (seen === null ? "بيحدد الموقع…" : `بيدقّق الموقع… ± ${seen} م`) : value ? "✓ اللوكيشن اترفع — حدده تاني" : problem ? "🔄 حاول تاني" : label}
      </button>
      {problem && (
        <div role="alert" className="flex flex-col gap-2 rounded-2xl border border-statusRed/50 bg-statusRed/10 p-3">
          <p className="text-[16px] font-extrabold text-statusRed">⚠️ {PROBLEMS[problem.kind]}</p>
          {problem.meters !== undefined && (
            <p className="text-[14px] font-bold text-gray-200">
              دقة الموقع ± <b className="font-numbers">{problem.meters}</b> متر، والمسموح لحد <b className="font-numbers">{NEW_CUSTOMERS.maxAccuracyM}</b> متر
            </p>
          )}
          {(problem.kind === "denied" || problem.kind === "off") && <Help />}
        </div>
      )}
      {value && (
        <div className="overflow-hidden rounded-2xl border border-cardBorder">
          <iframe title="لوكيشن العميل" src={mapEmbed(value)} className="pointer-events-none block h-44 w-full" loading="lazy" />
          <p className="bg-background/80 px-3 py-1.5 text-[14px] font-bold text-gray-300">
            الدقة: ± <span className="font-numbers text-statusGreen">{value.accuracy}</span> متر
          </p>
        </div>
      )}
      {value && near.length > 0 && (
        <div role="alert" className="rounded-2xl border border-statusAmber/60 bg-statusAmber/10 px-3 py-2.5 text-[15px] font-bold text-statusAmber">
          {near.map((n) => (
            <p key={n.id}>
              ⚠️ في عميل متسجل قريب جداً: {n.name} (<span className="font-numbers">{n.meters}</span> م)
            </p>
          ))}
          <p className="mt-1 text-[13px] font-semibold text-gray-300">تقدر تكمل، والإدارة هتشوف التحذير ده.</p>
        </div>
      )}
    </div>
  );
}
