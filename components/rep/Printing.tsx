"use client";

// الطباعة في تطبيق المناديب: الأساسي = ملف الفاتورة بيتشارك لأبلكيشن 4Barcode، والاحتياطي = بلوتوث مباشر
// Printing in the rep app: main = the receipt file shared to the 4Barcode app; backup = direct Bluetooth
import { useCallback, useEffect, useRef, useState } from "react";
import { Bluetooth, Copy, ExternalLink, FileDown, Printer, Share2, Usb, X } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import {
  bluetoothSupported, forgetPrinter, loadPaper, loadPrintMethod, loadSendMode, PrintBusyError, saveSendMode, SendMode, printSmallTest, loadPrinter, needsBluefy, NoPrinterError, PaperWidth, pickPrinter, printNormally,
  printReceipt, PrintMethod, ReceiptFiles, receiptFiles, savePaper, savePrintMethod, SavedPrinter, shareReceiptFiles, ShareResult, testReceipt, usbSupported,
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

const btn = "h-14 rounded-2xl text-[18px] font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] disabled:opacity-50";


// رسالة نتيجة المشاركة - the share result message
function shareMessage(result: ShareResult): { ok: boolean; text: string } | null {
  if (result === "shared") return { ok: true, text: "✓ اتبعتت لـ 4Barcode" };
  if (result === "downloaded") return { ok: true, text: "الملف نزل — افتح الملف من 4Barcode" };
  if (result === "blocked") return { ok: false, text: "اضغط «🖨️ اطبع (4Barcode)» واختار 4Barcode" };
  return null; // cancelled
}

// بعد "حفظ وطباعة" (وأي إعادة طباعة): 4Barcode = الملف بيتجهز وقائمة المشاركة بتفتح على طول (ولو اتقفلت الزرار الكبير
// موجود)؛ بلوتوث مباشر = بتطبع لوحدها لو فيه طابعة محفوظة
// After "حفظ وطباعة" (and any reprint): 4Barcode = the file is prepared and the share sheet opens right away (the big
// button stays in case it was dismissed); direct Bluetooth = prints on its own when a printer is saved
export function ReceiptSheet({ receipt, autoPrint, onClose, onSettings }: { receipt: RepReceipt; autoPrint: boolean; onClose: () => void; onSettings: () => void }) {
  const [method, setMethod] = useState<PrintMethod | null>(null);
  const [files, setFiles] = useState<ReceiptFiles | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [noPrinter, setNoPrinter] = useState(false);
  const [bluefy, setBluefy] = useState(false);
  const autoShared = useRef(false);
  const busyRef = useRef(false);
  useEffect(() => {
    setBluefy(needsBluefy());
    setMethod(loadPrintMethod());
  }, []);

  // الملف بيتجهز قبل الضغطة (الآيفون والأندرويد لازم share جوه الضغطة على طول) - the file is ready before the tap
  useEffect(() => {
    let stopped = false;
    setFiles(null);
    receiptFiles(receipt)
      .then((f) => {
        if (stopped) return;
        setFiles(f);
        setPreview(f.preview);
      })
      .catch((e) => !stopped && setError(`مقدرتش أجهز ملف الفاتورة: ${errText(e)}`));
    return () => {
      stopped = true;
    };
  }, [receipt]);

  const share = useCallback(
    (f: ReceiptFiles | null = files) => {
      if (!f) return;
      setError(null);
      setStatus(null);
      // من غير await قبل share - no await before share
      shareReceiptFiles(f)
        .then((result) => {
          const m = shareMessage(result);
          if (!m) return;
          if (m.ok) setStatus(m.text);
          else setError(m.text);
        })
        .catch((e) => setError(`المشاركة فشلت: ${errText(e)}`));
    },
    [files]
  );

  // 4Barcode: قائمة المشاركة بتفتح لوحدها أول ما الملف يجهز (مرة واحدة) - opens by itself once the file is ready
  useEffect(() => {
    if (!autoPrint || method !== "4barcode" || !files || autoShared.current) return;
    autoShared.current = true;
    share(files);
  }, [autoPrint, method, files, share]);

  const thermal = useCallback(async () => {
    if (busyRef.current) return; // ضغطة تانية وهي بتطبع = بتتجاهل - a second tap while printing is ignored
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNoPrinter(false);
    setStatus("بيطبع…");
    try {
      await printReceipt(receipt);
      setStatus("✓ اتطبعت");
    } catch (e) {
      if (e instanceof PrintBusyError) return;
      setStatus(null);
      setNoPrinter(e instanceof NoPrinterError && bluetoothSupported());
      setError(e instanceof NoPrinterError ? e.message : `الطباعة فشلت: ${errText(e)}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [receipt]);

  useEffect(() => {
    if (autoPrint && method === "bluetooth" && loadPrinter() && !needsBluefy()) thermal();
  }, [autoPrint, method, thermal]);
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

  const shareButton = (
    <button type="button" disabled={!files} onClick={() => share()} className={`${btn} h-16 text-[21px] bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white`}>
      {files ? "🖨️ اطبع (4Barcode)" : "بيجهز الفاتورة…"}
    </button>
  );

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
        {status && <p className="text-center text-[17px] font-bold text-statusGreen">{status}</p>}
        {error && (
          <p className="text-center text-[16px] font-bold text-statusRed">
            {error}{" "}
            {method === "bluetooth" && (
              <button type="button" onClick={onSettings} className="underline underline-offset-4">
                الإعدادات
              </button>
            )}
          </p>
        )}
        {method === "4barcode" && shareButton}
        {method === "bluetooth" && (
          <>
            {noPrinter && (
              <button type="button" disabled={busy} onClick={reconnect} className={`${btn} bg-brandBlue/90 text-white`}>
                <Bluetooth size={22} /> وصّل الطابعة واطبع
              </button>
            )}
            {bluefy ? (
              <BluefyGuide />
            ) : (
              <button type="button" disabled={busy} onClick={thermal} className={`${btn} bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white`}>
                <Printer size={22} /> اطبع (بلوتوث)
              </button>
            )}
          </>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => printNormally(receipt).catch((e) => setError(errText(e)))} className={`${btn} border border-cardBorder bg-card text-gray-100 text-[16px]`}>
            <Printer size={20} /> طباعة عادية
          </button>
          {method === "bluetooth" ? (
            <button type="button" disabled={!files} onClick={() => share()} className={`${btn} border border-cardBorder bg-card text-gray-100 text-[16px]`}>
              <Share2 size={20} /> 4Barcode
            </button>
          ) : (
            <button type="button" disabled={!files} onClick={() => share()} className={`${btn} border border-cardBorder bg-card text-gray-100 text-[16px]`}>
              <FileDown size={20} /> مشاركة PDF
            </button>
          )}
        </div>
        <button type="button" onClick={onClose} className={`${btn} bg-statusGreen/90 text-black`}>
          {receipt.copy ? "قفل" : "فاتورة جديدة"}
        </button>
      </div>
    </div>
  );
}

// الإعدادات: طريقة الطباعة (4Barcode / بلوتوث مباشر) + 🧪 جرّب لكل واحدة، وللبلوتوث: عرض الورق والطابعة
// Settings: the print method (4Barcode / direct Bluetooth) + 🧪 a test for each; for Bluetooth: paper width and printer
export function PrinterSettings({ rep, companyName, thanks }: { rep: RepInfo; companyName: string; thanks: string }) {
  const [method, setMethod] = useState<PrintMethod>("4barcode");
  const [paper, setPaper] = useState<PaperWidth>(58);
  const [printer, setPrinter] = useState<SavedPrinter | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [support, setSupport] = useState({ bt: false, usb: false, bluefy: false });
  const [testFiles, setTestFiles] = useState<ReceiptFiles | null>(null);
  const [sendMode, setSendMode] = useState<SendMode>("original");
  const busyRef = useRef(false);
  useEffect(() => {
    setMethod(loadPrintMethod());
    setSendMode(loadSendMode());
    setPaper(loadPaper());
    setPrinter(loadPrinter());
    setSupport({ bt: bluetoothSupported(), usb: usbSupported(), bluefy: needsBluefy() });
  }, []);
  // ملف التجربة جاهز قبل الضغطة - the test file is ready before the tap
  useEffect(() => {
    let stopped = false;
    receiptFiles(testReceipt(rep.name, rep.van, companyName, thanks))
      .then((f) => !stopped && setTestFiles(f))
      .catch(() => {});
    return () => {
      stopped = true;
    };
  }, [rep.name, rep.van, companyName, thanks]);

  const choose = (m: PrintMethod) => {
    setMethod(m);
    savePrintMethod(m);
    setMsg(null);
  };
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
  // small = 🧪 طباعة اختبار القصيرة بطريقة إرسال معينة - the short test in a given send mode
  const test = async (small: boolean, mode: SendMode = sendMode) => {
    if (busyRef.current) return; // ضغطة تانية وهي بتطبع = بتتجاهل - a second tap while printing is ignored
    busyRef.current = true;
    setBusy(true);
    setMsg(null);
    try {
      if (small) await printSmallTest(paper, mode);
      else await printReceipt(testReceipt(rep.name, rep.van, companyName, thanks), paper, mode);
      setMsg({ ok: true, text: `✓ ورقة التجربة اتبعتت (${mode === "lines" ? "سطر بسطر" : "الطريقة الأصلية"})` });
    } catch (e) {
      if (!(e instanceof PrintBusyError)) setMsg({ ok: false, text: errText(e) });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const chooseSend = (m: SendMode) => {
    setSendMode(m);
    saveSendMode(m);
  };
  const test4Barcode = () => {
    if (!testFiles) return;
    setMsg(null);
    shareReceiptFiles(testFiles)
      .then((result) => setMsg(shareMessage(result)))
      .catch((e) => setMsg({ ok: false, text: errText(e) }));
  };
  const option = (m: PrintMethod, label: string) => (
    <button
      type="button"
      onClick={() => choose(m)}
      className={`${btn} border text-[16px] ${method === m ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-background/60 text-gray-200"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl border border-cardBorder bg-card/80 p-4 flex flex-col gap-3">
        <h3 className="text-[19px] font-extrabold text-white">طريقة الطباعة</h3>
        <div className="grid grid-cols-2 gap-2">
          {option("4barcode", "4Barcode (موصى بيه)")}
          {option("bluetooth", "بلوتوث مباشر")}
        </div>
        {method === "4barcode" && (
          <>
            <p className="text-[15px] leading-[1.7] text-gray-300">بعد «حفظ وطباعة» قائمة المشاركة بتفتح: اختار 4Barcode واطبع.</p>
            <button type="button" disabled={!testFiles} onClick={test4Barcode} className={`${btn} border border-brandOrange/60 bg-brandOrange/10 text-brandOrange text-[16px]`}>
              {testFiles ? "🧪 جرّب 4Barcode" : "بيجهز ملف التجربة…"}
            </button>
          </>
        )}
        {method === "4barcode" && msg && <p className={`text-[16px] font-bold ${msg.ok ? "text-statusGreen" : "text-statusRed"}`}>{msg.text}</p>}
      </section>

      {method === "bluetooth" && (
        <>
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

          {/* طريقة الإرسال + 🧪 اختبار قصير لكل واحدة (تقارنهم) - the send mode + a short test for each (to compare) */}
          <section className="rounded-2xl border border-cardBorder bg-card/80 p-4 flex flex-col gap-3">
            <h3 className="text-[19px] font-extrabold text-white">طريقة الإرسال</h3>
            <div className="grid grid-cols-2 gap-2">
              {([["lines", "سطر بسطر (بدون خطوط)"], ["original", "الطريقة الأصلية"]] as [SendMode, string][]).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => chooseSend(m)}
                  className={`${btn} border text-[15px] ${sendMode === m ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-background/60 text-gray-200"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {([["lines", "🧪 اختبار: سطر بسطر"], ["original", "🧪 اختبار: الأصلية"]] as [SendMode, string][]).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  disabled={busy || !printer}
                  onClick={() => test(true, m)}
                  className={`${btn} border border-brandOrange/60 bg-brandOrange/10 text-brandOrange text-[15px]`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="text-[13px] text-gray-400">🧪 طباعة اختبار قصيرة: عنوان + 3 سطور + مربع + QR صغير. قارن الاتنين واختار اللي بيطلع أحسن.</p>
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
                الـ Bluetooth شغال على Chrome أندرويد بس (مش آيفون). استخدم 4Barcode.
              </p>
            )}
            {support.usb && (
              <button type="button" disabled={busy} onClick={() => pick("usb")} className={`${btn} border border-cardBorder bg-background/60 text-gray-100`}>
                <Usb size={22} /> طابعة USB (كابل OTG)
              </button>
            )}
            <button type="button" disabled={busy || !printer} onClick={() => test(false)} className={`${btn} bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white text-[16px]`}>
              <Printer size={20} /> {busy ? "بيطبع…" : "فاتورة تجربة"}
            </button>
            {printer && (
              <button type="button" onClick={() => (forgetPrinter(), setPrinter(null))} className="self-center rounded-lg border border-cardBorder px-3 py-1 text-[13px] font-bold text-gray-400">
                انسى الطابعة دي
              </button>
            )}
            {msg && <p className={`text-[16px] font-bold ${msg.ok ? "text-statusGreen" : "text-statusRed"}`}>{msg.text}</p>}
          </section>
        </>
      )}
    </div>
  );
}
