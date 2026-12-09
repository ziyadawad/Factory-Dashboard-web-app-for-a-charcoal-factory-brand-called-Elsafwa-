"use client";

// الطباعة في تطبيق المناديب: الأساسي = ملف الفاتورة بيتشارك لأبلكيشن 4Barcode، والاحتياطي = بلوتوث مباشر
// Printing in the rep app: main = the receipt file shared to the 4Barcode app; backup = direct Bluetooth
import { useCallback, useEffect, useRef, useState } from "react";
import { Bluetooth, Copy, ExternalLink, FileDown, Printer, Share2, Usb, X } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import {
  bluetoothSupported, forgetPrinter, loadPaper, connectPrinterEarly, FastModeError, isBluetoothMethod, isIOS, loadNativeQr, openRawbt, RAWBT_PLAY_URL, RawbtJob, rawbtReceipt, rawbtSmallTest, loadPrintMethod, NativeQrState, PrintBusyError, printQrTest, PrintStats, saveNativeQr, printSmallTest, loadPrinter, needsBluefy, NoPrinterError, PaperWidth, pickPrinter, printNormally,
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
  const [rawbt, setRawbt] = useState<RawbtJob | null>(null);
  const autoShared = useRef(false);
  const autoRawbt = useRef(false);
  const busyRef = useRef(false);
  useEffect(() => {
    setBluefy(needsBluefy());
    setMethod(loadPrintMethod());
  }, []);
  const bt = isBluetoothMethod(method);

  // RawBT: البايتات بتتجهز قبل الضغطة، وبتتبعت لوحدها بعد الحفظ (ولو أندرويد منعها الزرار موجود)
  // RawBT: the bytes are ready before the tap and sent by themselves after saving (the button stays if Android blocks it)
  useEffect(() => {
    if (method !== "rawbt") return;
    let stopped = false;
    setRawbt(null);
    rawbtReceipt(receipt)
      .then((job) => !stopped && setRawbt(job))
      .catch((e) => !stopped && setError(`مقدرتش أجهز الفاتورة: ${errText(e)}`));
    return () => {
      stopped = true;
    };
  }, [method, receipt]);
  const sendRawbt = useCallback(
    (job: RawbtJob | null = rawbt) => {
      if (!job) return;
      setError(null);
      setStatus(`اتبعتت لـ RawBT · ${job.bytes.toLocaleString("en-US")} بايت`);
      openRawbt(job);
    },
    [rawbt]
  );
  useEffect(() => {
    if (!autoPrint || method !== "rawbt" || !rawbt || autoRawbt.current) return;
    autoRawbt.current = true;
    sendRawbt(rawbt);
  }, [autoPrint, method, rawbt, sendRawbt]);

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
      const st = await printReceipt(receipt, undefined, method === "bt-fast" ? "fast" : "safe");
      setStatus(`✓ اتطبعت · ${st.seconds} ث · ${st.bytes.toLocaleString("en-US")} بايت · ${st.bands} شريحة · حتة ${st.chunk}${st.mode === "fast" ? " · ⚡" : ""}`);
    } catch (e) {
      if (e instanceof PrintBusyError) return;
      if (e instanceof FastModeError) {
        // السريع فشل: نرجع للمضمون على طول - the fast mode failed: back to the reliable one right away
        savePrintMethod("bt-safe");
        setMethod("bt-safe");
      }
      setStatus(null);
      setNoPrinter(e instanceof NoPrinterError && bluetoothSupported());
      setError(e instanceof NoPrinterError ? e.message : `الطباعة فشلت: ${errText(e)}`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [receipt, method]);

  const autoThermal = useRef(false);
  useEffect(() => {
    if (!autoPrint || !bt || autoThermal.current || !loadPrinter() || needsBluefy()) return;
    autoThermal.current = true;
    thermal();
  }, [autoPrint, bt, thermal]);
  // بلوتوث: وصّل الطابعة وهي الفاتورة بتترسم - Bluetooth: connect while the receipt renders
  useEffect(() => {
    if (bt && !needsBluefy()) connectPrinterEarly();
  }, [bt]);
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
            {bt && (
              <button type="button" onClick={onSettings} className="underline underline-offset-4">
                الإعدادات
              </button>
            )}
          </p>
        )}
        {method === "4barcode" && shareButton}
        {method === "rawbt" && (
          <>
            <button type="button" disabled={!rawbt} onClick={() => sendRawbt()} className={`${btn} h-16 text-[21px] bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white`}>
              {rawbt ? "🖨️ اطبع (RawBT)" : "بيجهز الفاتورة…"}
            </button>
            <a href={RAWBT_PLAY_URL} target="_blank" rel="noopener noreferrer" className="text-center text-[14px] text-gray-400 underline underline-offset-4">
              RawBT مش متسطب؟ نزّله من Google Play
            </a>
          </>
        )}
        {bt && (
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
                <Printer size={22} /> {method === "bt-fast" ? "⚡ اطبع (بلوتوث سريع)" : "اطبع (بلوتوث)"}
              </button>
            )}
          </>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => printNormally(receipt).catch((e) => setError(errText(e)))} className={`${btn} border border-cardBorder bg-card text-gray-100 text-[16px]`}>
            <Printer size={20} /> طباعة عادية
          </button>
          {method !== "4barcode" ? (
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

// الإعدادات: طريقة الطباعة (بلوتوث مضمون / ⚡ بلوتوث سريع / RawBT / 4Barcode) + 🧪 تجربة لكل واحدة، وللبلوتوث: الورق والطابعة
// Settings: the print method (reliable BT / fast BT / RawBT / 4Barcode) + a test for each; for Bluetooth: paper and printer
export function PrinterSettings({ rep, companyName, thanks }: { rep: RepInfo; companyName: string; thanks: string }) {
  const [method, setMethod] = useState<PrintMethod>("bt-safe");
  const [paper, setPaper] = useState<PaperWidth>(58);
  const [printer, setPrinter] = useState<SavedPrinter | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [support, setSupport] = useState({ bt: false, usb: false, bluefy: false });
  const [testFiles, setTestFiles] = useState<ReceiptFiles | null>(null);
  const [speed, setSpeed] = useState<PrintStats | null>(null);
  const [nativeQr, setNativeQr] = useState<NativeQrState>("unknown");
  const [qrAsked, setQrAsked] = useState(false);
  const [fastAsked, setFastAsked] = useState(false);
  const [ios, setIos] = useState(false);
  const [rawbtTests, setRawbtTests] = useState<{ small: RawbtJob; full: RawbtJob } | null>(null);
  const busyRef = useRef(false);
  const bt = isBluetoothMethod(method);
  useEffect(() => {
    setMethod(loadPrintMethod());
    setPaper(loadPaper());
    setPrinter(loadPrinter());
    setNativeQr(loadNativeQr());
    setSupport({ bt: bluetoothSupported(), usb: usbSupported(), bluefy: needsBluefy() });
    setIos(isIOS());
  }, []);
  // RawBT: ورق التجربة جاهز قبل الضغطة - RawBT: the test jobs are ready before the tap
  useEffect(() => {
    if (method !== "rawbt") return;
    let stopped = false;
    setRawbtTests(null);
    Promise.all([rawbtSmallTest(paper), rawbtReceipt(testReceipt(rep.name, rep.van, companyName, thanks), paper)])
      .then(([small, full]) => !stopped && setRawbtTests({ small, full }))
      .catch((e) => !stopped && setMsg({ ok: false, text: errText(e) }));
    return () => {
      stopped = true;
    };
  }, [method, paper, rep.name, rep.van, companyName, thanks]);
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
    setFastAsked(false);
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
  // small = 🧪 طباعة اختبار قصيرة، وإلا 🧪 اختبار السرعة (فاتورة TEST كاملة + الأرقام على الشاشة)
  // small = the short test; else the speed test (the full TEST receipt + the numbers on screen)
  const test = async (small: boolean) => {
    if (busyRef.current) return; // ضغطة تانية وهي بتطبع = بتتجاهل - a second tap while printing is ignored
    busyRef.current = true;
    setBusy(true);
    setMsg(null);
    if (!small) setSpeed(null);
    setFastAsked(false);
    const mode = method === "bt-fast" ? "fast" : "safe";
    try {
      const st = small ? await printSmallTest(paper, mode) : await printReceipt(testReceipt(rep.name, rep.van, companyName, thanks), paper, mode);
      setSpeed(st);
      setMsg({ ok: true, text: "✓ ورقة التجربة اتبعتت للطابعة" });
      // ⚡ السريع: المندوب بيأكد إن الورقة طلعت مظبوطة - fast: the rep confirms the paper came out right
      if (st.mode === "fast") setFastAsked(true);
    } catch (e) {
      if (e instanceof FastModeError) choose("bt-safe");
      if (!(e instanceof PrintBusyError)) setMsg({ ok: false, text: errText(e) });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  // 🧪 اختبار QR: الطابعة بترسم QR بتاعها، والمندوب بيقول طلع ولا لأ (بيتحفظ للطابعة دي) - the printer QR test; the rep
  // confirms whether it printed (saved for this printer)
  const testQr = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMsg(null);
    setQrAsked(false);
    try {
      setSpeed(await printQrTest(paper));
      setQrAsked(true);
    } catch (e) {
      if (!(e instanceof PrintBusyError)) setMsg({ ok: false, text: errText(e) });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const answerQr = (state: NativeQrState) => {
    saveNativeQr(state);
    setNativeQr(state);
    setQrAsked(false);
    setMsg({ ok: true, text: state === "yes" ? "✓ الـ QR هيتطبع من الطابعة (أسرع)" : "تمام — الـ QR هيتطبع صورة زي الأول" });
  };
  const test4Barcode = () => {
    if (!testFiles) return;
    setMsg(null);
    shareReceiptFiles(testFiles)
      .then((result) => setMsg(shareMessage(result)))
      .catch((e) => setMsg({ ok: false, text: errText(e) }));
  };
  const testRawbt = (job: RawbtJob | undefined) => {
    if (!job) return;
    setMsg({ ok: true, text: `اتبعتت لـ RawBT · ${job.bytes.toLocaleString("en-US")} بايت` });
    openRawbt(job);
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
          {option("bt-safe", "بلوتوث مضمون")}
          {option("bt-fast", "⚡ بلوتوث سريع (تجريبي)")}
          {!ios && option("rawbt", "RawBT (أندرويد)")}
          {option("4barcode", "4Barcode (مشاركة)")}
        </div>
        {method === "bt-fast" && (
          <p className="text-[14px] leading-[1.7] text-statusAmber">
            ⚡ تجريبي: اطبع «🧪 اختبار السرعة» الأول. لو الورقة طلعت فيها حروف غريبة اضغط «✗ فيها غلط» ويرجع للمضمون.
          </p>
        )}
        {method === "rawbt" && (
          <>
            <p className="text-[15px] leading-[1.7] text-gray-300">
              RawBT بيطبع على Bluetooth العادي (أسرع). نزّله، وصّل الطابعة من جوه RawBT مرة واحدة، وبعد «حفظ وطباعة» الفاتورة بتروحله لوحدها.
            </p>
            <a href={RAWBT_PLAY_URL} target="_blank" rel="noopener noreferrer" className={`${btn} border border-cardBorder bg-background/60 text-gray-100 text-[16px]`}>
              نزّل RawBT من Google Play
            </a>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={!rawbtTests} onClick={() => testRawbt(rawbtTests?.small)} className={`${btn} border border-brandOrange/60 bg-brandOrange/10 text-brandOrange text-[16px]`}>
                🧪 طباعة اختبار
              </button>
              <button type="button" disabled={!rawbtTests} onClick={() => testRawbt(rawbtTests?.full)} className={`${btn} bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white text-[16px]`}>
                🧪 فاتورة تجربة
              </button>
            </div>
          </>
        )}
        {method === "rawbt" && msg && <p className={`text-[16px] font-bold ${msg.ok ? "text-statusGreen" : "text-statusRed"}`}>{msg.text}</p>}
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

      {(bt || method === "rawbt") && (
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
      )}

      {bt && (
        <>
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
                الـ Bluetooth المباشر شغال على Chrome أندرويد (أو Bluefy على الآيفون). استخدم RawBT أو 4Barcode.
              </p>
            )}
            {support.usb && (
              <button type="button" disabled={busy} onClick={() => pick("usb")} className={`${btn} border border-cardBorder bg-background/60 text-gray-100`}>
                <Usb size={22} /> طابعة USB (كابل OTG)
              </button>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={busy || !printer} onClick={() => test(true)} className={`${btn} border border-brandOrange/60 bg-brandOrange/10 text-brandOrange text-[16px]`}>
                🧪 طباعة اختبار
              </button>
              <button type="button" disabled={busy || !printer} onClick={() => test(false)} className={`${btn} bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white text-[16px]`}>
                {busy ? "بيطبع…" : "🧪 اختبار السرعة"}
              </button>
            </div>
            <button type="button" disabled={busy || !printer} onClick={testQr} className={`${btn} border border-cardBorder bg-background/60 text-gray-100 text-[16px]`}>
              🧪 اختبار QR
            </button>
            <p className="text-[13px] text-gray-400">
              QR الفاتورة دلوقتي: {nativeQr === "yes" ? "من الطابعة (أسرع)" : "صورة"}
              {nativeQr !== "unknown" && (
                <button type="button" onClick={() => answerQr("unknown")} className="ms-2 underline underline-offset-4">
                  ارجع للصورة واسأل تاني
                </button>
              )}
            </p>
            {qrAsked && (
              <div className="flex flex-col gap-2 rounded-xl border border-brandOrange/50 bg-brandOrange/10 p-3">
                <p className="text-[16px] font-bold text-white">الـ QR طلع على الورقة؟</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => answerQr("yes")} className={`${btn} bg-statusGreen/90 text-black text-[16px]`}>
                    ✓ طلع
                  </button>
                  <button type="button" onClick={() => answerQr("no")} className={`${btn} border border-statusRed/60 bg-statusRed/10 text-statusRed text-[16px]`}>
                    ✗ مطلعش
                  </button>
                </div>
              </div>
            )}
            {/* ⚡ السريع: الورقة طلعت مظبوطة؟ ✗ = يرجع للمضمون - fast: did it print right? ✗ = back to the reliable mode */}
            {fastAsked && (
              <div className="flex flex-col gap-2 rounded-xl border border-brandOrange/50 bg-brandOrange/10 p-3">
                <p className="text-[16px] font-bold text-white">الورقة طلعت مظبوطة (من غير حروف غريبة)؟</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => (setFastAsked(false), setMsg({ ok: true, text: "✓ تمام — ⚡ السريع شغال" }))} className={`${btn} bg-statusGreen/90 text-black text-[16px]`}>
                    ✓ مظبوطة
                  </button>
                  <button type="button" onClick={() => (choose("bt-safe"), setMsg({ ok: true, text: "رجعنا للبلوتوث المضمون" }))} className={`${btn} border border-statusRed/60 bg-statusRed/10 text-statusRed text-[16px]`}>
                    ✗ فيها غلط
                  </button>
                </div>
              </div>
            )}
            {/* نتيجة اختبار السرعة - the speed test result */}
            {speed && (
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl border border-cardBorder bg-background/60 px-3 py-2 text-[15px] text-gray-300">
                <span>الطريقة</span>
                <b className="text-white">{speed.mode === "fast" ? "⚡ سريع" : "مضمون"}</b>
                <span>الوقت</span>
                <b className="font-numbers text-white">{speed.seconds} ث</b>
                <span>البايتات</span>
                <b className="font-numbers text-white">{speed.bytes.toLocaleString("en-US")}</b>
                <span>الشرايح</span>
                <b className="font-numbers text-white">{speed.bands}</b>
                <span>QR</span>
                <b className="text-white">{speed.nativeQr ? "من الطابعة" : "صورة"}</b>
                <span>حجم الحتة</span>
                <b className="font-numbers text-white">{speed.chunk}</b>
                <span>عدد الكتابات</span>
                <b className="font-numbers text-white">{speed.writes.toLocaleString("en-US")}</b>
                {!speed.withResponse && <span className="col-span-2 text-statusAmber">الطابعة مش بتقبل كتابة بتأكيد — اتبعتت بالطريقة الأصلية</span>}
              </div>
            )}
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
