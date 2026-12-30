"use client";

// 🏭 طابعة المصنع: سطر الحالة الصغير، قسم «🖨️ الطابعة» في الإعدادات (وصّل / تجربة / افصل / إزاي توصّلها)، وزرار طباعة المتصفح الاحتياطي
// The factory's printer: the small status line, the «🖨️ الطابعة» settings section (connect / test / disconnect / how-to), and the fallback
// browser-print button
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  bluetoothSupported, connectSavedPrinter, forgetPrinter, loadPaper, loadPrinter, needsBluefy, NoPrinterError, type PaperWidth, type PrinterKind, printErrorText, printerStatus, printerStatusOnServer,
  receiptPreview, type SavedPrinter, savePaper, serialSupported, usbSupported, watchPrinter,
} from "@/lib/rep-print";
import { printFactory } from "@/lib/factory-print";
import { connectFactoryPrinter, PRINTER_OFF, printThermal } from "@/lib/factory-thermal";
import type { RepReceipt } from "@/lib/rep-types";
import { BluefyGuide } from "./Printing";

export const usePrinterStatus = () => useSyncExternalStore(watchPrinter, printerStatus, printerStatusOnServer);
const btn = "flex min-h-14 items-center justify-center gap-2 rounded-2xl px-3 text-[17px] font-extrabold active:scale-[0.98] disabled:opacity-50";

// 🟢 / 🔴 سطر واحد فوق الحفظ؛ الضغط بيودي لإعدادات الطابعة - one line above Save; a tap opens the printer settings
export function FactoryPrinterLine({ onSettings }: { onSettings: () => void }) {
  const { phase, name } = usePrinterStatus();
  return (
    <button
      type="button"
      data-printer-line={phase}
      onClick={onSettings}
      className={`h-8 w-full truncate rounded-full border px-3 text-[13px] font-bold ${phase === "connected" ? "border-statusGreen/50 bg-statusGreen/10 text-statusGreen" : phase === "connecting" ? "border-statusAmber/50 bg-statusAmber/10 text-statusAmber" : "border-statusRed/60 bg-statusRed/10 text-red-200"}`}
    >
      {phase === "connected" ? <>🟢 الطابعة: <bdi>{name}</bdi></> : phase === "connecting" ? "⏳ بيوصّل بالطابعة…" : `🔴 ${PRINTER_OFF}`}
    </button>
  );
}

// 🖥️ الاحتياطي: شباك المتصفح (A4 أو أي طابعة على الجهاز) - the fallback: the browser's dialog (A4 or any printer on the device)
export function BrowserPrintButton({ receipt, className = "" }: { receipt: RepReceipt; className?: string }) {
  return (
    <button type="button" data-browser-print onClick={() => void printFactory(receipt)} className={`h-10 w-full rounded-xl border border-cardBorder text-[14px] font-bold text-gray-300 ${className}`}>
      🖥️ طباعة عادية من المتصفح / A4
    </button>
  );
}

// المعاينة = نفس نقط الطابعة - the preview = the printer's own dots
export function ThermalPreview({ receipt, paper, note }: { receipt: RepReceipt; paper: PaperWidth; note: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stop = false;
    const id = setTimeout(() => {
      receiptPreview(receipt, paper, note.trim())
        .then((s) => !stop && (setSrc(s), setFailed(false)))
        .catch((e) => (console.error("[print] preview:", e), !stop && setFailed(true)));
    }, 150);
    return () => {
      stop = true;
      clearTimeout(id);
    };
  }, [receipt, paper, note]);
  if (failed) return <p className="py-4 text-center text-[14px] font-bold text-statusAmber">المعاينة ما ظهرتش — اتأكد من النت</p>;
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt="معاينة الورقة" data-thermal-preview={paper} className="mx-auto rounded-lg bg-white" style={{ width: paper === 80 ? 320 : 232, maxWidth: "100%" }} /> : <p className="py-4 text-center text-[14px] text-gray-400">بيجهز المعاينة…</p>;
}

const STEPS: { title: string; lines: string[] }[] = [
  {
    title: "💻 لابتوب ويندوز — بلوتوث (الأحسن: بيرجع لوحده)",
    lines: [
      "شغّل الطابعة، وافتح ويندوز ← الإعدادات ← البلوتوث ← إضافة جهاز، واختار الطابعة (الرقم السري غالبا 0000 أو 1234).",
      "ارجع هنا واضغط «بلوتوث لابتوب (COM)» واختار الطابعة باسمها.",
      "لو ظهرت أرقام COM بس: ويندوز ← البلوتوث ← «المزيد من خيارات البلوتوث» ← منافذ COM، وخد الرقم اللي قدام الطابعة واتجاهه «صادر». متختارش منفذ السماعة.",
    ],
  },
  { title: "📱 موبايل أندرويد", lines: ["افتح البلوتوث وشغّل الطابعة، واضغط «بلوتوث مباشر» واختارها."] },
  { title: "🔌 كابل USB", lines: ["وصّل الكابل واضغط «USB» واختارها. لو ويندوز رفض (الطابعة ليها تعريف عنده)، وصّلها بلوتوث أو اطبع من المتصفح."] },
];

export default function FactoryPrinter({ sample }: { sample: RepReceipt | null }) {
  const { phase, name } = usePrinterStatus();
  const [saved, setSaved] = useState<SavedPrinter | null>(null);
  const [paper, setPaper] = useState<PaperWidth>(80);
  const [can, setCan] = useState({ serial: false, bluetooth: false, usb: false, bluefy: false, phone: false });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    setPaper(loadPaper());
    setCan({ serial: serialSupported(), bluetooth: bluetoothSupported(), usb: usbSupported(), bluefy: needsBluefy(), phone: /Android|iPhone|iPad/i.test(navigator.userAgent) });
  }, []);
  useEffect(() => setSaved(loadPrinter()), [phase, name]);
  const run = async (ok: string, job: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await job();
      setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: await printErrorText(e) });
    } finally {
      setSaved(loadPrinter());
      setBusy(false);
    }
  };
  // كروم مش دايما بيفتكر البلوتوث المباشر بعد ما الصفحة تتقفل: ساعتها قايمة الاختيار بتتفتح - Chrome doesn't always remember a direct Bluetooth device
  // after a reload: then the chooser opens
  const reconnect = () =>
    connectSavedPrinter().catch((e) => {
      if (saved?.kind === "bluetooth" && e instanceof NoPrinterError) return connectFactoryPrinter("bluetooth");
      throw e;
    });
  // منافذ COM على اللابتوب بس؛ الموبايل بلوتوث مباشر - COM ports are for the laptop only; phones use direct Bluetooth
  const kinds: { kind: PrinterKind; label: string; hint: string; on: boolean }[] = [
    ...(can.phone ? [] : [{ kind: "serial" as const, label: "💻 بلوتوث لابتوب (COM)", hint: "متقرنة من إعدادات ويندوز", on: can.serial }]),
    { kind: "bluetooth", label: "🔵 بلوتوث مباشر", hint: "موبايل أندرويد، أو طابعة BLE", on: can.bluetooth },
    { kind: "usb", label: "🔌 USB", hint: "بكابل", on: can.usb },
  ];
  const connected = phase === "connected";
  return (
    <section data-factory-printer className="flex flex-col gap-3 rounded-2xl border border-cardBorder bg-card/80 p-4">
      <h3 className="text-[19px] font-extrabold text-white">🖨️ الطابعة</h3>
      <p role="status" data-phase={phase} className={`rounded-xl border px-3 py-2 text-[17px] font-extrabold ${connected ? "border-statusGreen/60 bg-statusGreen/10 text-statusGreen" : phase === "connecting" ? "border-statusAmber/60 bg-statusAmber/10 text-statusAmber" : "border-statusRed/60 bg-statusRed/10 text-red-200"}`}>
        {connected ? <>🟢 متوصلة: <bdi>{name}</bdi></> : phase === "connecting" ? "⏳ بيوصّل…" : `🔴 ${PRINTER_OFF}`}
        {!connected && saved && <span className="block text-[14px] font-bold text-gray-300">المحفوظة: <bdi>{saved.name}</bdi></span>}
      </p>
      {!connected && saved && (
        <button type="button" disabled={busy} onClick={() => run("✓ الطابعة اتوصلت", reconnect)} className={`${btn} border border-statusGreen/60 bg-statusGreen/10 text-statusGreen`}>
          🔄 وصّل المحفوظة تاني
        </button>
      )}
      <p className="text-[15px] font-bold text-gray-300">{connected || saved ? "وصّل طابعة تانية:" : "وصّل:"}</p>
      {can.bluefy ? (
        <BluefyGuide />
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none">
          {kinds.map((k) => (
            <button key={k.kind} type="button" data-connect={k.kind} disabled={busy || !k.on} onClick={() => run("✓ الطابعة اتوصلت واتحفظت", () => connectFactoryPrinter(k.kind))} className="flex min-h-16 flex-col items-center justify-center rounded-xl border border-brandBlue/60 bg-brandBlue/15 px-2 py-2 text-white active:scale-[0.98] disabled:opacity-45">
              <b className="text-[16px] leading-tight">{k.label}</b>
              <span className="text-[12px] text-gray-300">{k.on ? k.hint : "المتصفح ده مش بيدعمها"}</span>
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" data-test-print disabled={busy || !sample || !saved} onClick={() => sample && run("✓ ورقة التجربة اتبعتت للطابعة", () => printThermal(sample))} className={`${btn} bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white`}>
          {busy ? "ثواني…" : "🧪 طباعة تجربة"}
        </button>
        <button type="button" data-disconnect disabled={busy || !saved} onClick={() => (forgetPrinter(), setSaved(null), setMsg({ ok: true, text: "الطابعة اتفصلت" }))} className={`${btn} border border-statusRed/60 bg-statusRed/10 text-statusRed`}>
          ⛔ افصل
        </button>
      </div>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`text-center text-[15px] font-bold ${msg.ok ? "text-statusGreen" : "text-statusRed"}`}>
          {msg.text}
        </p>
      )}
      <button type="button" aria-expanded={help} onClick={() => setHelp(!help)} className="h-11 rounded-xl border border-cardBorder text-[15px] font-bold text-gray-300">
        ❓ إزاي أوصّلها {help ? "▲" : "▼"}
      </button>
      {help &&
        STEPS.map((s) => (
          <div key={s.title} className="rounded-xl bg-sky-400/10 px-3 py-2 text-[14px] leading-[1.8] text-sky-100">
            <b className="text-[15px]">{s.title}</b>
            <ol className="list-inside list-decimal">
              {s.lines.map((l) => <li key={l}>{l}</li>)}
            </ol>
          </div>
        ))}
      <p className="text-[15px] font-bold text-gray-300">عرض الرول</p>
      <div className="grid grid-cols-2 gap-2">
        {([80, 58] as PaperWidth[]).map((p) => (
          <button key={p} type="button" data-roll={p} aria-pressed={paper === p} onClick={() => (setPaper(p), savePaper(p))} className={`h-12 rounded-xl border text-[17px] font-extrabold ${paper === p ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-background/60 text-gray-200"}`}>
            {p} مم
          </button>
        ))}
      </div>
    </section>
  );
}
