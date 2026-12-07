"use client";

// الطباعة في تطبيق المناديب: شاشة الفاتورة بعد الحفظ (معاينة + اطبع / طباعة عادية / PDF)، وإعدادات الطابعة
// Printing in the rep app: the receipt sheet after saving (preview + print / normal print / PDF) and printer settings
import { useCallback, useEffect, useState } from "react";
import { Bluetooth, Copy, ExternalLink, FileDown, Printer, Usb, X } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import {
  bluetoothSupported, CHUNK_SIZES, forgetPrinter, loadChunkOverride, loadPaced, loadPaper, printSmallTest, loadPrinter, monoPreview, needsBluefy, NoPrinterError, PaperWidth,
  pickPrinter, printNormally, printReceipt, renderReceipt, saveChunkOverride, savedChunk, savePaced, savePaper, SavedPrinter, sharePdf, testReceipt, usbSupported,
} from "@/lib/rep-print";
import { RepInfo, RepReceipt } from "@/lib/rep-types";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const BLUEFY = dashboardConfig.sales.repApp.bluefy;

// 🍏 الآيفون من غير Web Bluetooth: نزّل Bluefy وافتح الأبلكيشن منه - iPhone without Web Bluetooth: get Bluefy and open the app in it
export function BluefyGuide() {
  const [copied, setCopied] = useState<boolean | null>(null);
  const [url, setUrl] = useState("");
  useEffect(() => setUrl(`${window.location.origin}/rep`), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // من غير clipboard API: تحديد النص ونسخه - without the clipboard API: select and copy
      const t = document.createElement("textarea");
      t.value = url;
      t.setAttribute("readonly", "");
      t.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(t);
      t.select();
      t.setSelectionRange(0, url.length);
      setCopied(document.execCommand("copy"));
      t.remove();
    }
  };
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-brandBlue/50 bg-brandBlue/10 p-4" dir="rtl">
      <p className="text-[18px] font-extrabold leading-[1.6] text-white">🍏 عشان تطبع من الآيفون: نزّل متصفح Bluefy من App Store وافتح الأبلكيشن منه</p>
      <ol className="list-decimal ps-5 text-[15px] leading-[1.8] text-gray-300">
        <li>نزّل «Bluefy – Web BLE Browser» (ببلاش)</li>
        <li>انسخ رابط الأبلكيشن وافتحه في Bluefy، وادخل برقمك السري</li>
        <li>الإعدادات ← «اختار طابعة Bluetooth» ← اطبع</li>
      </ol>
      <a href={BLUEFY.appStore} target="_blank" rel="noopener noreferrer" className={`${btn} bg-white text-black text-[17px]`}>
         نزّل Bluefy من App Store
      </a>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={copy} disabled={!url} className={`${btn} border border-cardBorder bg-card text-gray-100 text-[16px]`}>
          <Copy size={20} /> {copied ? "✓ اتنسخ" : "انسخ الرابط"}
        </button>
        <a href={url ? BLUEFY.openLink.replace("{url}", encodeURIComponent(url)) : undefined} className={`${btn} bg-brandBlue/90 text-white text-[16px]`}>
          <ExternalLink size={20} /> افتح في Bluefy
        </a>
      </div>
      {copied === false && <p className="text-[14px] font-bold text-statusAmber">مقدرتش أنسخ — انسخ ده بإيدك:</p>}
      <p dir="ltr" className="select-all break-all rounded-xl bg-background/70 px-3 py-2 text-center font-numbers text-[14px] text-gray-300">
        {url}
      </p>
    </section>
  );
}

// شريط "جاري الطباعة…" بالنسبة - the "printing…" bar with a percentage
function PrintProgress({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  return (
    <div className="flex flex-col gap-1" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <p className="flex justify-between text-[16px] font-bold text-white">
        <span>جاري الطباعة…</span>
        <span className="font-numbers">{pct}%</span>
      </p>
      <div className="h-3 overflow-hidden rounded-full bg-cardBorder">
        <div className="h-full rounded-full bg-brandOrange transition-[width] duration-150" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

const btn = "h-14 rounded-2xl text-[18px] font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] disabled:opacity-50";

// بعد "حفظ وطباعة": بتطبع لوحدها لو فيه طابعة محفوظة - after "حفظ وطباعة": prints on its own when a printer is saved
export function ReceiptSheet({ receipt, autoPrint, onClose, onSettings }: { receipt: RepReceipt; autoPrint: boolean; onClose: () => void; onSettings: () => void }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [noPrinter, setNoPrinter] = useState(false);
  const [bluefy, setBluefy] = useState(false);
  useEffect(() => setBluefy(needsBluefy()), []);

  useEffect(() => {
    let stopped = false;
    renderReceipt(receipt, loadPaper())
      .then((c) => !stopped && setPreview(monoPreview(c)))
      .catch(() => {});
    return () => {
      stopped = true;
    };
  }, [receipt]);

  const thermal = useCallback(async () => {
    setBusy(true);
    setError(null);
    setNoPrinter(false);
    setStatus(null);
    setProgress(0);
    try {
      await printReceipt(receipt, undefined, setProgress);
      setStatus("✓ اتطبعت");
    } catch (e) {
      setStatus(null);
      setNoPrinter(e instanceof NoPrinterError && bluetoothSupported());
      setError(e instanceof NoPrinterError ? e.message : `الطباعة فشلت: ${errText(e)}`);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }, [receipt]);

  useEffect(() => {
    if (autoPrint && loadPrinter() && !needsBluefy()) thermal();
  }, [autoPrint, thermal]);
  // وصّل الطابعة تاني واطبع (ضغطة واحدة؛ Bluefy مش بيفتكر الطابعة بعد ما الصفحة تتقفل) - reconnect and print in one tap
  const reconnect = async () => {
    setError(null);
    try {
      await pickPrinter("bluetooth");
      await thermal();
    } catch (e) {
      if (!(e instanceof Error && e.name === "NotFoundError")) setError(errText(e));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background/95 backdrop-blur" role="dialog" aria-modal="true">
      <div className="mx-auto flex w-full max-w-[560px] flex-1 min-h-0 flex-col gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-[22px] font-extrabold text-white">{receipt.copy ? "🖨️ نسخة من الفاتورة" : receipt.temporary ? "⏳ فاتورة مؤقتة" : "✓ الفاتورة اتسجلت"}</h2>
          <button type="button" onClick={onClose} className="rounded-xl border border-cardBorder p-2 text-gray-300" aria-label="إغلاق">
            <X size={24} />
          </button>
        </div>
        {receipt.temporary && (
          <p className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">
            مفيش نت دلوقتي — الفاتورة محفوظة على الموبايل وهتتبعت لوحدها أول ما النت يرجع
          </p>
        )}
        {receipt.paymentError && <p className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">⚠ {receipt.paymentError}</p>}
        <div className="flex-1 min-h-0 overflow-auto rounded-2xl bg-white p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {preview ? <img src={preview} alt="الفاتورة" className="mx-auto w-full max-w-[384px]" /> : <p className="py-10 text-center text-gray-500">بيجهز الفاتورة…</p>}
        </div>
        {progress !== null && <PrintProgress value={progress} />}
        {status && <p className="text-center text-[17px] font-bold text-statusGreen">{status}</p>}
        {error && (
          <p className="text-center text-[16px] font-bold text-statusRed">
            {error}{" "}
            <button type="button" onClick={onSettings} className="underline underline-offset-4">
              الإعدادات
            </button>
          </p>
        )}
        {noPrinter && (
          <button type="button" disabled={busy} onClick={reconnect} className={`${btn} bg-brandBlue/90 text-white`}>
            <Bluetooth size={22} /> وصّل الطابعة واطبع
          </button>
        )}
        {bluefy ? (
          <BluefyGuide />
        ) : (
          <button type="button" disabled={busy} onClick={thermal} className={`${btn} bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white`}>
            <Printer size={22} /> اطبع
          </button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => printNormally(receipt).catch((e) => setError(errText(e)))} className={`${btn} border border-cardBorder bg-card text-gray-100 text-[16px]`}>
            <Printer size={20} /> طباعة عادية
          </button>
          <button type="button" onClick={() => sharePdf(receipt).catch((e) => setError(errText(e)))} className={`${btn} border border-cardBorder bg-card text-gray-100 text-[16px]`}>
            <FileDown size={20} /> مشاركة PDF
          </button>
        </div>
        <button type="button" onClick={onClose} className={`${btn} bg-statusGreen/90 text-black`}>
          {receipt.copy ? "قفل" : "فاتورة جديدة"}
        </button>
      </div>
    </div>
  );
}

// الإعدادات: عرض الورق، الطابعة، طباعة تجربة - settings: paper width, printer, test print
export function PrinterSettings({ rep, companyName, thanks }: { rep: RepInfo; companyName: string; thanks: string }) {
  const [paper, setPaper] = useState<PaperWidth>(58);
  const [printer, setPrinter] = useState<SavedPrinter | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [support, setSupport] = useState({ bt: false, usb: false, bluefy: false });
  const [progress, setProgress] = useState<number | null>(null);
  const [chunk, setChunk] = useState(0);
  const [paced, setPaced] = useState(false);
  const [autoChunk, setAutoChunk] = useState(0);
  useEffect(() => {
    setPaper(loadPaper());
    setPrinter(loadPrinter());
    setChunk(loadChunkOverride());
    setPaced(loadPaced());
    setAutoChunk(savedChunk());
    setSupport({ bt: bluetoothSupported(), usb: usbSupported(), bluefy: needsBluefy() });
  }, []);

  const pick = async (kind: "bluetooth" | "usb") => {
    setBusy(true);
    setMsg(null);
    try {
      setPrinter(await pickPrinter(kind));
      setMsg({ ok: true, text: "✓ الطابعة اتوصلت واتحفظت" });
    } catch (e) {
      if (!(e instanceof Error && e.name === "NotFoundError")) setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };
  const test = async (small = false) => {
    setBusy(true);
    setMsg(null);
    setProgress(0);
    try {
      if (small) await printSmallTest(paper, setProgress);
      else await printReceipt(testReceipt(rep.name, rep.van, companyName, thanks), paper, setProgress);
      setMsg({ ok: true, text: "✓ ورقة التجربة اتبعتت للطابعة" });
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
      setProgress(null);
      setAutoChunk(savedChunk());
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl border border-cardBorder bg-card/80 p-4 flex flex-col gap-3">
        <h3 className="text-[19px] font-extrabold text-white">عرض الورق</h3>
        <div className="grid grid-cols-2 gap-2">
          {([58, 80] as PaperWidth[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => (setPaper(p), savePaper(p))}
              className={`${btn} border ${paper === p ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-background/60 text-gray-200"}`}
            >
              <span className="font-numbers">{p}mm</span>
            </button>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-cardBorder bg-card/80 p-4 flex flex-col gap-3">
        <h3 className="text-[19px] font-extrabold text-white">الطابعة</h3>
        <p className="text-[16px] text-gray-300">
          {printer ? (
            <>
              {printer.kind === "bluetooth" ? "🔵 Bluetooth" : "🔌 USB"}: <b className="text-white">{printer.name}</b>
            </>
          ) : (
            "مفيش طابعة محفوظة"
          )}
        </p>
        {support.bt ? (
          <button type="button" disabled={busy} onClick={() => pick("bluetooth")} className={`${btn} bg-brandBlue/90 text-white`}>
            <Bluetooth size={22} /> اختار طابعة Bluetooth
          </button>
        ) : support.bluefy ? (
          <BluefyGuide />
        ) : (
          <p className="rounded-xl bg-statusAmber/10 px-3 py-2 text-[15px] text-statusAmber">
            الـ Bluetooth شغال على Chrome أندرويد بس (مش آيفون). استخدم «طباعة عادية» أو «مشاركة PDF».
          </p>
        )}
        {support.usb && (
          <button type="button" disabled={busy} onClick={() => pick("usb")} className={`${btn} border border-cardBorder bg-background/60 text-gray-100`}>
            <Usb size={22} /> طابعة USB (كابل OTG)
          </button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={busy || !printer} onClick={() => test(true)} className={`${btn} border border-brandOrange/60 bg-brandOrange/10 text-brandOrange text-[16px]`}>
            🧪 طباعة تجربة صغيرة
          </button>
          <button type="button" disabled={busy || !printer} onClick={() => test()} className={`${btn} bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white text-[16px]`}>
            <Printer size={20} /> فاتورة تجربة
          </button>
        </div>
        {printer && (
          <button type="button" onClick={() => (forgetPrinter(), setPrinter(null))} className="self-center rounded-lg border border-cardBorder px-3 py-1 text-[13px] font-bold text-gray-400">
            انسى الطابعة دي
          </button>
        )}
        {progress !== null && <PrintProgress value={progress} />}
        {msg && <p className={`text-[16px] font-bold ${msg.ok ? "text-statusGreen" : "text-statusRed"}`}>{msg.text}</p>}
      </section>

      {/* سرعة الإرسال: تلقائي، أو مقاس ثابت لو الطابعة طلّعت حروف غريبة - send speed: automatic, or a fixed size if the printer garbles */}
      <section className="rounded-2xl border border-cardBorder bg-card/80 p-4 flex flex-col gap-3">
        <h3 className="text-[19px] font-extrabold text-white">سرعة الإرسال</h3>
        <div className="grid grid-cols-5 gap-1">
          {[0, ...CHUNK_SIZES].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => (setChunk(n), saveChunkOverride(n))}
              className={`h-11 rounded-xl border text-[14px] font-bold ${chunk === n ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-background/60 text-gray-300"}`}
            >
              {n ? <span className="font-numbers">{n}</span> : "تلقائي"}
            </button>
          ))}
        </div>
        <p className="text-[13px] text-gray-400">
          حجم الحتة بالبايت{!chunk && autoChunk ? <> — شغال دلوقتي على <span className="font-numbers">{autoChunk}</span></> : null}. لو الفاتورة طلعت حروف غريبة: اختار رقم أصغر أو شغّل التهدئة.
        </p>
        <label className="flex items-center gap-2 text-[15px] font-bold text-gray-200">
          <input type="checkbox" checked={paced} onChange={(e) => (setPaced(e.target.checked), savePaced(e.target.checked))} className="h-5 w-5 accent-brandOrange" />
          تهدئة (راحة صغيرة كل 4KB)
        </label>
      </section>
    </div>
  );
}
