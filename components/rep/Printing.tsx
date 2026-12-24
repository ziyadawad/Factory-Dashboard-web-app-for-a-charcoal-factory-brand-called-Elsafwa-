"use client";

// الطباعة في تطبيق المناديب: 🖨️ طباعة بلوتوث مباشرة للطابعة الحرارية (ESC/POS)
// Printing in the rep app: direct Bluetooth printing to the thermal printer (ESC/POS)
import { useCallback, useEffect, useRef, useState } from "react";
import { Bluetooth, Copy, ExternalLink, Usb, X } from "lucide-react";
import { dashboardConfig } from "@/config/dashboard.config";
import {
  bluetoothSupported, connectForPrint, connectPrinterEarly, forgetPrinter, loadNativeQr, loadPaper, loadPrinter, NativeQrState, needsBluefy, NoPrinterError, PaperWidth, pickPrinter,
  PrintBusyError, printErrorText, printQrTest, printReceipt, PrintStats, receiptPreview, saveNativeQr, savePaper, SavedPrinter, testReceipt, usbSupported,
} from "@/lib/rep-print";
import { RepInfo, RepReceipt } from "@/lib/rep-types";
import type { InvoicePayments } from "@/lib/invoice-payments";
import { EditHistory } from "../InvoicePayments";
import { repFetch } from "./api";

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


const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

// 📄 التفاصيل على الشاشة بس (العميل، الأصناف بسعر الشريحة، الخصم، الدفع، الباقي، الرصيد، ملاحظة) - the details on screen only
function ReceiptDetails({ receipt: r }: { receipt: RepReceipt }) {
  const row = (label: string, value: string, cls = "text-white") => (
    <p className="flex justify-between gap-3 text-[16px]">
      <span className="text-gray-400">{label}</span>
      <span className={`font-numbers font-bold ${cls}`}>{value}</span>
    </p>
  );
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-cardBorder bg-card/80 p-3">
      <p className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-[19px] font-extrabold text-white">{r.kind === "expense" ? `💸 ${r.expenseType ?? "صرف"}` : `👤 ${r.customerName}`}</span>
        <span dir="ltr" className="shrink-0 font-numbers text-[13px] text-gray-400">
          {r.date} {r.time}
        </span>
      </p>
      {r.customerAddress && <p className="text-[14px] text-gray-400">📍 {r.customerAddress}</p>}
      {r.kind === "expense" && r.expenseDate && (
        <p className={`text-[15px] font-bold ${r.late ? "text-statusAmber" : "text-gray-300"}`}>
          📅 تاريخ الصرف: <span className="font-numbers">{Number(r.expenseDate.slice(8, 10))}/{Number(r.expenseDate.slice(5, 7))}</span>
          {r.late ? " · متأخر" : ""} — وقت التسجيل: <span className="font-numbers" dir="ltr">{r.enteredAt ? `${Number(r.enteredAt.slice(8, 10))}/${Number(r.enteredAt.slice(5, 7))} ${r.enteredAt.slice(11, 16)}` : ""}</span>
        </p>
      )}
      <p dir="ltr" className="text-end font-numbers text-[13px] text-gray-500">{r.name}</p>
      {r.items.length > 0 && (
        <table className="w-full text-[15px]">
          <thead>
            <tr className="text-[13px] text-gray-400">
              <th className="py-1 text-start font-bold">الصنف</th>
              <th className="py-1 font-bold">الكمية</th>
              <th className="py-1 font-bold">السعر</th>
              <th className="py-1 text-end font-bold">الإجمالي</th>
            </tr>
          </thead>
          <tbody>
            {r.items.map((it, i) => (
              <tr key={i} className="border-t border-white/5">
                <td className="py-1.5 text-start font-bold text-white">{it.name}</td>
                <td className="py-1.5 text-center font-numbers text-gray-200">{fmt(it.qty)}</td>
                <td className="py-1.5 text-center font-numbers text-gray-200">{fmt(it.rate)}</td>
                <td className="py-1.5 text-end font-numbers font-bold text-white">{fmt(it.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="flex flex-col gap-1 border-t border-white/10 pt-2">
        {r.items.length > 0 && row("قبل الخصم", fmt(r.subtotal))}
        {r.discount > 0 && row(`الخصم${r.discountReason ? ` (${r.discountReason})` : ""}`, `− ${fmt(r.discount)}`, "text-statusAmber")}
        {row(r.kind === "collection" ? "مبلغ التحصيل" : r.kind === "expense" ? "مبلغ الصرف (نقدي)" : "الإجمالي", fmt(r.total), "text-white text-[19px]")}
        {(r.payments ?? []).map((p, i) => (
          <p key={i} className={`flex justify-between gap-3 text-[15px] ${p.failed ? "text-statusRed" : "text-statusGreen"}`}>
            <span className="min-w-0">
              {p.failed ? "⚠ " : "✓ "}
              {p.text}
              {p.numbers?.length ? <span dir="ltr" className="ms-1 font-numbers text-[12px] text-gray-400">{p.numbers.join(" / ")}</span> : null}
            </span>
            <span className="shrink-0 font-numbers font-bold">{fmt(p.amount)}</span>
          </p>
        ))}
        {(r.transfer ?? 0) > 0 && row("⏳ تحويل آجل", fmt(r.transfer ?? 0), "text-sky-300")}
        {(r.pendingPay ?? 0) > 0 && row("⏳ دفعة مستنية (مش آجل)", fmt(r.pendingPay ?? 0), "text-statusRed")}
        {(r.settlementDiscount ?? 0) > 0 && row("🏷️ خصم تسوية", `− ${fmt(r.settlementDiscount ?? 0)}`, "text-statusAmber")}
        {r.kind !== "collection" && r.kind !== "expense" && row("الباقي (آجل)", fmt(Math.max(0, r.remaining - (r.pendingPay ?? 0))), r.remaining - (r.pendingPay ?? 0) > 0.009 ? "text-statusAmber" : "text-statusGreen")}
        {r.previousBalance !== null && row(r.kind === "collection" ? "المديونية قبل" : r.kind === "expense" ? "خزنتك قبل" : "رصيد العميل قبل", fmt(r.previousBalance), "text-gray-200")}
        {r.newBalance !== null && row(r.kind === "collection" ? "الباقي بعد" : r.kind === "expense" ? "خزنتك بعد" : r.balanceNote ?? "رصيد العميل بعد", fmt(r.newBalance), "text-white")}
        {r.note && <p className="text-[14px] text-gray-300">{r.kind === "expense" ? "📝 السبب: " : "📝 "}{r.note}</p>}
      </div>
    </div>
  );
}

// ✏️ سجل التصحيحات (الفاتورة بس) - the corrections history (invoices only)
function Corrections({ invoice }: { invoice: string }) {
  const [data, setData] = useState<InvoicePayments | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    repFetch<InvoicePayments>(`/api/rep/invoice-payments?name=${encodeURIComponent(invoice)}`)
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e instanceof Error ? e.message : "مش متاح دلوقتي"));
    return () => {
      live = false;
    };
  }, [invoice]);
  if (error) return <p className="text-[13px] text-gray-500">سجل التعديلات مش متاح: {error}</p>;
  if (!data) return <p className="text-[13px] text-gray-500">بيجيب سجل التعديلات…</p>;
  if (!data.edits.length && !data.changes.length) return <p className="text-[14px] text-gray-400">✏️ مفيش تعديلات على الفاتورة دي</p>;
  return (
    <div className="rounded-2xl border border-cardBorder bg-card/80 p-3">
      <EditHistory data={data} compact />
    </div>
  );
}

// 🧾 الإيصال: mode "print" = 🖨️ بتطبع على البلوتوث لوحدها (لو فيه طابعة متوصلة)، mode "details" = 📄 على الشاشة بس (عمرها ما
// بتطبع ولا بتفتح البلوتوث لوحدها)، وزرار «🖨️ طباعة» تحت لو عايز
// The receipt: "print" = prints over Bluetooth by itself (when a printer is connected); "details" = on screen only (never
// prints or opens Bluetooth by itself), with an optional «🖨️ طباعة» at the bottom
export function ReceiptSheet({ receipt, autoPrint, onClose, onSettings, details = false, invoice = null, browserPrint = false }: {
  receipt: RepReceipt;
  autoPrint: boolean;
  onClose: () => void;
  onSettings: () => void;
  details?: boolean;
  invoice?: string | null; // للتفاصيل: سجل التعديلات - for details: the corrections history
  browserPrint?: boolean; // الداشبورد: 58/80 مم + طباعة من المتصفح (وبلوتوث لو متوصلة) - the dashboard: 58/80mm + browser print
}) {
  const [paper, setPaper] = useState<PaperWidth | null>(null);
  useEffect(() => {
    if (browserPrint) setPaper(loadPaper());
  }, [browserPrint]);
  const [preview, setPreview] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [noPrinter, setNoPrinter] = useState(false);
  const [bluefy, setBluefy] = useState(false);
  const busyRef = useRef(false);
  const autoPrinted = useRef(false);
  useEffect(() => setBluefy(needsBluefy()), []);

  // المعاينة - the preview
  useEffect(() => {
    let stopped = false;
    setPreview(null);
    (paper ? receiptPreview(receipt, paper) : receiptPreview(receipt))
      .then((url) => !stopped && setPreview(url))
      .catch((e) => {
        console.error("[print] preview:", e);
        if (!stopped) setError("مقدرتش أرسم الفاتورة — حاول تاني");
      });
    return () => {
      stopped = true;
    };
  }, [receipt, paper]);
  // 🖨️ طباعة من المتصفح: صورة الإيصال بعرض الورق - browser print: the receipt image at the paper width
  const printInBrowser = () => {
    if (!preview) return;
    const mm = paper ?? 80;
    const w = window.open("", "_blank", "width=420,height=700");
    if (!w) return setError("المتصفح منع النافذة — اسمح بالـ popups");
    w.document.write(`<!doctype html><html><head><title>${receipt.name}</title><style>@page{size:${mm}mm auto;margin:0}html,body{margin:0}img{width:${mm}mm;display:block}</style></head><body><img src="${preview}" onload="setTimeout(function(){window.print();window.close()},100)"></body></html>`);
    w.document.close();
  };

  const print = useCallback(async () => {
    if (busyRef.current) return; // ضغطة تانية وهي بتطبع = بتتجاهل - a second tap while printing is ignored
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNoPrinter(false);
    setStatus("بيطبع…");
    try {
      const st = await printReceipt(receipt, paper ?? undefined);
      setStatus(`✓ اتطبعت · ${st.seconds} ث · ${st.bytes.toLocaleString("en-US")} بايت`);
    } catch (e) {
      if (e instanceof PrintBusyError) return;
      setStatus(null);
      setNoPrinter(e instanceof NoPrinterError && bluetoothSupported());
      setError(await printErrorText(e));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [receipt, paper]);

  useEffect(() => {
    if (details || !autoPrint || autoPrinted.current || !loadPrinter() || needsBluefy()) return;
    autoPrinted.current = true;
    print();
  }, [details, autoPrint, print]);
  // وصّل الطابعة وهي الفاتورة بتترسم - connect while the receipt renders
  useEffect(() => {
    if (!details && !needsBluefy()) connectPrinterEarly();
  }, [details]);
  // 🖨️ من التفاصيل: يوصّل الطابعة الأول (أو يفتح القايمة) وبعدين يطبع - from the details: connect first (or the chooser), then print
  const printFromDetails = async () => {
    if (busyRef.current) return;
    setError(null);
    try {
      await connectForPrint();
    } catch (e) {
      setError(await printErrorText(e));
      return;
    }
    await print();
  };
  // وصّل الطابعة تاني واطبع (ضغطة واحدة؛ Bluefy مش بيفتكر الطابعة بعد ما الصفحة تتقفل) - reconnect and print in one tap
  const reconnect = async () => {
    setError(null);
    try {
      await pickPrinter("bluetooth");
      await print();
    } catch (e) {
      setError(await printErrorText(e));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background/95 backdrop-blur" role="dialog" aria-modal="true">
      <div className="mx-auto flex w-full max-w-[560px] flex-1 min-h-0 flex-col gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-[22px] font-extrabold text-white">{details ? (receipt.kind === "collection" ? "📄 تفاصيل التحصيل" : receipt.kind === "expense" ? "📄 تفاصيل الصرف" : "📄 تفاصيل الفاتورة") : receipt.kind === "expense" ? (receipt.copy ? "🖨️ نسخة من إيصال الصرف" : "✓ الصرف اتسجل") : receipt.kind === "collection" ? (receipt.copy ? "🖨️ نسخة من إيصال التحصيل" : "✓ التحصيل اتسجل") : receipt.copy ? "🖨️ نسخة من الفاتورة" : receipt.temporary ? "⏳ فاتورة مؤقتة" : "✓ الفاتورة اتسجلت"}</h2>
          <button type="button" onClick={onClose} className="rounded-xl border border-cardBorder p-2 text-gray-300" aria-label="إغلاق">
            <X size={24} />
          </button>
        </div>
        {receipt.edited && (
          <p className="rounded-xl border border-sky-400/50 bg-sky-400/10 px-3 py-2 text-[15px] font-bold text-sky-300">{receipt.kind === "expense" ? "✏️ اتصحح من الإدارة — الأرقام بعد التصحيح" : "✏️ معدّلة — الأرقام بعد التعديل (مرتجع / خصم / طريقة دفع)"}</p>
        )}
        {receipt.addTo && (
          <p className="rounded-xl border border-brandBlue/60 bg-brandBlue/10 px-3 py-2 text-[15px] font-bold text-sky-300">
            ➕ إضافة على فاتورة <span dir="ltr" className="font-numbers">{receipt.addTo}</span>
          </p>
        )}
        {receipt.temporary && (
          <p className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">
            مفيش نت دلوقتي — الفاتورة محفوظة على الموبايل وهتتبعت لوحدها أول ما النت يرجع
          </p>
        )}
        {receipt.paymentError && <p className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">⚠ {receipt.paymentError}</p>}
        {details ? (
          <div className="flex-1 min-h-0 overflow-auto flex flex-col gap-3">
            <ReceiptDetails receipt={receipt} />
            {invoice && <Corrections invoice={invoice} />}
            <p className="text-[14px] font-bold text-gray-400">🧾 شكل الإيصال</p>
            <div className="rounded-2xl bg-white p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {preview ? <img src={preview} alt="الفاتورة" className="mx-auto w-full max-w-[384px]" /> : <p className="py-10 text-center text-gray-500">بيجهز الإيصال…</p>}
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-auto rounded-2xl bg-white p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {preview ? <img src={preview} alt="الفاتورة" className="mx-auto w-full max-w-[384px]" /> : <p className="py-10 text-center text-gray-500">بيجهز الفاتورة…</p>}
          </div>
        )}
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
        {browserPrint ? (
          // 🖥️ الداشبورد: عرض الورق + المتصفح + بلوتوث (Chrome) - the dashboard: paper width + browser + Bluetooth (Chrome)
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2">
              {([58, 80] as PaperWidth[]).map((p) => (
                <button key={p} type="button" onClick={() => (setPaper(p), savePaper(p))} className={`${btn} border ${paper === p ? "border-brandOrange bg-brandOrange/15 text-brandOrange" : "border-cardBorder bg-background/60 text-gray-200"}`}>
                  {p} مم
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={!preview} onClick={printInBrowser} className={`${btn} bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white disabled:opacity-50`}>
                🖨️ طباعة من المتصفح
              </button>
              {bluetoothSupported() ? (
                <button type="button" disabled={busy} onClick={printFromDetails} className={`${btn} bg-brandBlue text-white`}>
                  {busy ? "بيطبع…" : "🔵 طابعة بلوتوث"}
                </button>
              ) : (
                <button type="button" onClick={onClose} className={`${btn} bg-statusGreen/90 text-black`}>
                  قفل
                </button>
              )}
            </div>
          </div>
        ) : details ? (
          // 📄 التفاصيل: الطباعة اختيارية من هنا - the details: printing is optional from here
          <div className="grid grid-cols-2 gap-2">
            {bluefy ? (
              <span className="col-span-2">
                <BluefyGuide />
              </span>
            ) : (
              <button type="button" disabled={busy} onClick={printFromDetails} className={`${btn} bg-brandBlue text-white`}>
                {busy ? "بيطبع…" : "🖨️ طباعة"}
              </button>
            )}
            <button type="button" onClick={onClose} className={`${btn} ${bluefy ? "col-span-2" : ""} bg-statusGreen/90 text-black`}>
              قفل
            </button>
          </div>
        ) : (
          <>
            {bluefy ? (
              <BluefyGuide />
            ) : (
              <button type="button" disabled={busy} onClick={print} className={`${btn} h-16 text-[21px] bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white`}>
                {busy ? "بيطبع…" : "🖨️ طباعة بلوتوث"}
              </button>
            )}
            <button type="button" onClick={onClose} className={`${btn} bg-statusGreen/90 text-black`}>
              {receipt.copy ? "قفل" : "فاتورة جديدة"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// الإعدادات: عرض الورق والطابعة و🧪 طباعة اختبار (فاتورة TEST كاملة + الوقت والبايتات) و🧪 اختبار QR
// Settings: paper width, the printer, a test print (the full TEST receipt + seconds and bytes) and the QR test
export function PrinterSettings({ rep, companyName, thanks }: { rep: RepInfo; companyName: string; thanks: string }) {
  const [paper, setPaper] = useState<PaperWidth>(80);
  const [printer, setPrinter] = useState<SavedPrinter | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [support, setSupport] = useState({ bt: false, usb: false, bluefy: false });
  const [speed, setSpeed] = useState<PrintStats | null>(null);
  const [nativeQr, setNativeQr] = useState<NativeQrState>("unknown");
  const [qrAsked, setQrAsked] = useState(false);
  const busyRef = useRef(false);
  useEffect(() => {
    setPaper(loadPaper());
    setPrinter(loadPrinter());
    setNativeQr(loadNativeQr());
    setSupport({ bt: bluetoothSupported(), usb: usbSupported(), bluefy: needsBluefy() });
  }, []);

  const pick = async (kind: "bluetooth" | "usb") => {
    setBusy(true);
    setMsg(null);
    try {
      setPrinter(await pickPrinter(kind));
      setNativeQr(loadNativeQr());
      setMsg({ ok: true, text: "✓ الطابعة اتوصلت واتحفظت" });
    } catch (e) {
      setMsg({ ok: false, text: await printErrorText(e) });
    } finally {
      setBusy(false);
    }
  };
  // شغلانة واحدة في المرة - one job at a time
  const run = async (job: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMsg(null);
    try {
      await job();
    } catch (e) {
      if (!(e instanceof PrintBusyError)) setMsg({ ok: false, text: await printErrorText(e) });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  // 🧪 طباعة اختبار: فاتورة TEST كاملة - the test print: the full TEST receipt
  const test = () =>
    run(async () => {
      setSpeed(null);
      setSpeed(await printReceipt(testReceipt(rep.name, rep.van, companyName, thanks, !!rep.factory), paper));
      setMsg({ ok: true, text: "✓ ورقة التجربة اتطبعت" });
    });
  // 🧪 اختبار QR: الطابعة بترسم QR بتاعها، والمندوب بيقول طلع ولا لأ (بيتحفظ للطابعة دي) - the printer QR test; the rep
  // confirms whether it printed (saved for this printer)
  const testQr = () =>
    run(async () => {
      setQrAsked(false);
      setSpeed(await printQrTest(paper));
      setQrAsked(true);
    });
  const answerQr = (state: NativeQrState) => {
    saveNativeQr(state);
    setNativeQr(state);
    setQrAsked(false);
    setMsg({ ok: true, text: state === "yes" ? "✓ الـ QR هيتطبع من الطابعة (أسرع)" : "تمام — الـ QR هيتطبع صورة" });
  };

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl border border-cardBorder bg-card/80 p-4 flex flex-col gap-3">
        <h3 className="text-[19px] font-extrabold text-white">عرض الورق</h3>
        <div className="grid grid-cols-2 gap-2">
          {([80, 58] as PaperWidth[]).map((p) => (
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
        <h3 className="text-[19px] font-extrabold text-white">🖨️ طباعة بلوتوث — الطابعة</h3>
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
          <p className="rounded-xl bg-statusAmber/10 px-3 py-2 text-[15px] text-statusAmber">الطباعة شغالة على Chrome أندرويد، أو متصفح Bluefy على الآيفون.</p>
        )}
        {support.usb && (
          <button type="button" disabled={busy} onClick={() => pick("usb")} className={`${btn} border border-cardBorder bg-background/60 text-gray-100`}>
            <Usb size={22} /> طابعة USB (كابل OTG)
          </button>
        )}
        <button type="button" disabled={busy || !printer} onClick={test} className={`${btn} bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white`}>
          {busy ? "بيطبع…" : "🧪 طباعة اختبار"}
        </button>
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
        {/* نتيجة آخر طباعة - the last print's numbers */}
        {speed && (
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl border border-cardBorder bg-background/60 px-3 py-2 text-[15px] text-gray-300">
            <span>الوقت</span>
            <b className="font-numbers text-white">{speed.seconds} ث</b>
            <span>البايتات</span>
            <b className="font-numbers text-white">{speed.bytes.toLocaleString("en-US")}</b>
            <span>QR</span>
            <b className="text-white">{speed.nativeQr ? "من الطابعة" : "صورة"}</b>
            {speed.mode !== "fast" && <span className="col-span-2 text-statusAmber">الطابعة دي مش بتدعم الإرسال السريع — اتبعتت كل حتة بتأكيد</span>}
          </div>
        )}
        {printer && (
          <button type="button" onClick={() => (forgetPrinter(), setPrinter(null), setNativeQr("unknown"))} className="self-center rounded-lg border border-cardBorder px-3 py-1 text-[13px] font-bold text-gray-400">
            انسى الطابعة دي
          </button>
        )}
        {msg && <p className={`text-[16px] font-bold ${msg.ok ? "text-statusGreen" : "text-statusRed"}`}>{msg.text}</p>}
      </section>
    </div>
  );
}
