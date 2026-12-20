"use client";

// شريط الطابعة فوق زرار الحفظ: 🔴 مش متوصلة / ⏳ بيوصّل / 🟢 متوصل. الضغطة بتفتح قايمة البلوتوث على طول، والوصلة هي نفسها
// بتاعة الطباعة (lib/rep-print). مفيش زرار لإعدادات البلوتوث: كروم على أندرويد مش بيفتح إعدادات الموبايل من لينك
// (شاشة الإعدادات مش BROWSABLE)، فالكلام بس
// The printer bar above Save: not connected / connecting / connected. A tap opens the Bluetooth chooser at once, and the
// connection is the one printing uses (lib/rep-print). There is no "Bluetooth settings" button: Chrome on Android can't open
// that screen from a link (it isn't BROWSABLE), so only the text is shown
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  bluetoothOff, connectPrinterEarly, connectSavedPrinter, loadPrinter, needsBluefy, pickPrinter, printErrorText, printerStatus, printerStatusOnServer, watchBluetooth, watchPrinter,
} from "@/lib/rep-print";

const OFF_TEXT = "البلوتوث مقفول 📴 — افتح البلوتوث من الموبايل وارجع دوس هنا";
const TEXTS = { off: OFF_TEXT, cancelled: "مختارتش الطابعة — دوس هنا تاني واختار الطابعة", other: "حصلت مشكلة في توصيل الطابعة — حاول تاني" };

export default function PrinterBar({ busy, onSettings }: { busy: boolean; onSettings: () => void }) {
  const { phase, name } = useSyncExternalStore(watchPrinter, printerStatus, printerStatusOnServer);
  const [radioOff, setRadioOff] = useState(false); // البلوتوث نفسه مقفول - Bluetooth itself is off
  const [error, setError] = useState<string | null>(null);
  const [iphone, setIphone] = useState(false); // آيفون من غير Bluefy - an iPhone without Bluefy
  const picking = useRef(false);

  // أول ما الشاشة تتفتح والتطبيق يرجع قدام: نرجع للطابعة المسموحة في سكات - on open and on return: reconnect silently
  useEffect(() => {
    if (needsBluefy()) return setIphone(true);
    let stopped = false;
    const check = async () => {
      const off = await bluetoothOff();
      if (stopped) return;
      setRadioOff(off);
      if (off) return;
      setError((e) => (e === OFF_TEXT ? null : e));
      if (!picking.current) connectPrinterEarly();
    };
    const onShow = () => document.visibilityState === "visible" && check();
    check();
    document.addEventListener("visibilitychange", onShow);
    const unwatch = watchBluetooth(check);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onShow);
      unwatch();
    };
  }, []);

  // الاتصال وقع: ممكن البلوتوث نفسه اتقفل - the connection dropped: Bluetooth itself may have been turned off
  useEffect(() => {
    if (phase !== "off" || needsBluefy()) return;
    let stopped = false;
    bluetoothOff().then((off) => !stopped && setRadioOff(off));
    return () => {
      stopped = true;
    };
  }, [phase]);

  const connect = async (change = false) => {
    if (iphone) return onSettings(); // شرح Bluefy هناك - the Bluefy guide is there
    if (picking.current) return;
    picking.current = true;
    setError(null);
    try {
      // طابعة USB محفوظة بتتوصل من غير قايمة البلوتوث - a saved USB printer reconnects without the Bluetooth chooser
      if (!change && loadPrinter()?.kind === "usb") await connectSavedPrinter();
      else await pickPrinter("bluetooth");
      setRadioOff(false);
    } catch (e) {
      const text = await printErrorText(e, TEXTS);
      if (!change && printerStatus().phase === "connected") return; // المحفوظة اتوصلت لوحدها - the saved one connected by itself
      setError(text);
      setRadioOff(text === OFF_TEXT);
    } finally {
      picking.current = false;
    }
  };

  if (phase === "connected") {
    return (
      <div className="flex flex-col gap-1">
        <div role="status" className="flex min-h-[40px] items-center gap-2 rounded-full border border-statusGreen/60 bg-statusGreen/10 ps-4 pe-1 text-[14px] font-bold text-statusGreen">
          <span className="min-w-0 flex-1 truncate">
            🟢 متوصل بالطابعة: <bdi>{name}</bdi>
          </span>
          <button type="button" disabled={busy} onClick={() => connect(true)} className="h-9 shrink-0 px-3 text-[13px] text-gray-300 underline underline-offset-4 disabled:opacity-40">
            تغيير
          </button>
        </div>
        {error && <p className="text-center text-[13px] font-bold text-statusAmber">{error}</p>}
      </div>
    );
  }
  const waiting = phase === "connecting";
  const main = waiting ? "⏳ بيوصّل بالطابعة..." : iphone ? "🔴 الطابعة مش متوصلة — دوس هنا تعرف تطبع من الآيفون" : radioOff ? OFF_TEXT : "🔴 الطابعة مش متوصلة — دوس هنا عشان توصّل البلوتوث";
  // وهو بيوصّل في سكات الضغطة شغالة (ممكن يختار طابعة تانية) - during a silent reconnect the tap still works (he may pick another)
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => connect()}
      className={`min-h-[40px] w-full rounded-full border px-3 py-1.5 text-center text-[13px] font-bold [text-wrap:balance] min-[380px]:text-[14px] leading-[1.6] disabled:opacity-60 ${
        waiting ? "border-statusAmber/60 bg-statusAmber/10 text-statusAmber" : "rep-printer-off border-statusRed/70 bg-statusRed/10 text-red-200"
      }`}
    >
      <span role="status">{main}</span>
      {!waiting && error && error !== main && <span className="block text-[13px] text-statusAmber">{error}</span>}
    </button>
  );
}
