"use client";

// 🔳 QR الويب سايت (نفس اللي بيتطبع على الفواتير ← صفحة /prices): اللينك، وتحميل صورة PNG أو بوستر PDF، وطباعة البوستر A4
// The website QR (the one printed on receipts → /prices): the link, a PNG or PDF-poster download, and printing the A4 poster
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { dashboardConfig } from "@/config/dashboard.config";

const URL_ = dashboardConfig.publicPrices.url;
const TEXT = "امسح وشوف منتجاتنا وأسعارنا";
const COMPANY = dashboardConfig.sales.repApp.companyName;
const CONTACTS = dashboardConfig.company.contacts;
const LOGO_SRC = "/rep/logo-round.png";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// الـ QR مربعات سودا على أبيض (EC M زي الفاتورة) - the QR as black modules on white (EC M, like the receipt)
function drawQr(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const qr = QRCode.create(URL_, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const cell = Math.floor(size / n);
  const off = Math.round((size - cell * n) / 2);
  ctx.fillStyle = "#000";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.modules.get(r, c)) ctx.fillRect(x + off + c * cell, y + off + r * cell, cell, cell);
}

// البوستر على canvas (العربي بخط الصفحة نفسه) - the poster on a canvas (Arabic in the page's own font)
async function renderPoster(kind: "png" | "pdf"): Promise<HTMLCanvasElement> {
  await document.fonts?.ready;
  const font = getComputedStyle(document.body).fontFamily;
  const W = kind === "png" ? 1200 : 1240; // PDF = A4 بـ 150 نقطة في البوصة - A4 at 150 dpi
  const H = kind === "png" ? 1560 : 1754;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  ctx.direction = "rtl";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const text = (t: string, y: number, size: number, color = "#111", weight = 800) => {
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.fillStyle = color;
    ctx.fillText(t, W / 2, y);
  };
  const logo = await loadImage(LOGO_SRC).catch(() => null);
  let y = 60;
  if (logo) {
    const s = kind === "png" ? 230 : 260;
    ctx.drawImage(logo, (W - s) / 2, y, s, s);
    y += s + 20;
  }
  text(COMPANY, y + 64, 66, "#111", 900);
  y += 100;
  // شريط برتقاني رفيع - a thin orange rule
  ctx.fillStyle = "#FF7A00";
  ctx.fillRect(W / 2 - 120, y, 240, 8);
  // هامش أبيض حوالين الـ QR (≥ 3 مربعات) عشان يتقري بسهولة - white quiet zone around the QR (≥ 3 modules) for easy scanning
  y += 90;
  const qrSize = kind === "png" ? 780 : 660;
  drawQr(ctx, (W - qrSize) / 2, y, qrSize);
  y += qrSize + 130;
  text(TEXT, y, kind === "png" ? 64 : 60, "#111", 900);
  y += 60;
  ctx.direction = "ltr";
  text(URL_.replace(/^https?:\/\//, ""), y, 30, "#666", 600);
  ctx.direction = "rtl";
  if (kind === "pdf" && CONTACTS.length) {
    y += 90;
    text("📞 للتواصل والطلبات", y, 50, "#E85D04", 900);
    y += 30;
    for (const c of CONTACTS) {
      y += 80;
      ctx.direction = "ltr";
      text(c.display, y, 64, "#111", 900);
      ctx.direction = "rtl";
    }
  }
  return canvas;
}

function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}

// 🖨️ البوستر A4 من شباك طباعة المتصفح (iframe مستخبي) - the A4 poster through the browser's print dialog (a hidden iframe)
async function printPoster(): Promise<void> {
  const src = (await renderPoster("pdf")).toDataURL("image/jpeg", 0.92);
  document.getElementById("site-qr-print")?.remove();
  const frame = document.createElement("iframe");
  frame.id = "site-qr-print";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;left:-9999px";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.write(`<!doctype html><title>QR الصفوة</title><style>@page{size:A4;margin:0}html,body{margin:0}img{display:block;width:210mm;height:296mm}</style><img alt="">`);
  doc.close();
  const img = doc.querySelector("img")!;
  img.src = src;
  await img.decode();
  frame.contentWindow!.focus();
  frame.contentWindow!.print();
}

export default function SiteQr() {
  const qrRef = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState<"png" | "pdf" | "print" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const c = qrRef.current;
    if (!c) return;
    c.width = c.height = 600;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 600, 600);
    drawQr(ctx, 30, 30, 540);
  }, []);
  const run = async (kind: "png" | "pdf" | "print") => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "print") return await printPoster();
      const canvas = await renderPoster(kind);
      if (kind === "png") {
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
        if (!blob) throw new Error("الصورة ما اتعملتش");
        download(blob, "QR-الصفوة-منتجاتنا-وأسعارنا.png");
      } else {
        const { jsPDF } = await import("jspdf");
        const pdf = new jsPDF({ unit: "mm", format: "a4" });
        // JPEG عالي الجودة (PNG كان بيطلع ملف 6 ميجا) - high-quality JPEG (PNG made a 6 MB file)
        pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 210, 297);
        download(pdf.output("blob"), "QR-الصفوة-بوستر.pdf");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  const copy = () =>
    navigator.clipboard
      ?.writeText(URL_)
      .then(() => (setCopied(true), window.setTimeout(() => setCopied(false), 2000)))
      .catch(() => setError("النسخ مش متاح في المتصفح ده"));
  const btn = "flex min-h-[44px] items-center justify-center rounded-xl border px-2 text-[15px] font-extrabold disabled:opacity-50";
  return (
    <section data-site-qr className="flex shrink-0 flex-col items-center gap-2.5 rounded-2xl border border-cardBorder bg-card p-4">
      <h2 className="flex items-center gap-2 text-[19px] font-extrabold text-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={LOGO_SRC} alt="" className="h-9 w-9 rounded-full" /> لينك الويب سايت
      </h2>
      <canvas ref={qrRef} className="h-[min(calc(30*var(--vh,1vh)),290px)] w-[min(calc(30*var(--vh,1vh)),290px)] rounded-xl bg-white" aria-label={`QR: ${URL_}`} />
      <p className="text-[16px] font-extrabold text-brandOrange">{TEXT}</p>
      <a href={URL_} target="_blank" rel="noreferrer" dir="ltr" className="max-w-full truncate font-numbers text-[15px] text-sky-300 hover:underline">
        {URL_.replace(/^https?:\/\//, "")}
      </a>
      <div className="grid w-full grid-cols-2 gap-2">
        <a href={URL_} target="_blank" rel="noreferrer" className={`${btn} border-transparent bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white`}>🌐 افتح الموقع</a>
        <button type="button" onClick={copy} className={`${btn} border-cardBorder bg-background text-gray-200 hover:bg-cardBorder`}>{copied ? "✓ اتنسخ" : "📋 انسخ اللينك"}</button>
      </div>
      <div className="grid w-full grid-cols-3 gap-2">
        {([["png", "⬇️ صورة"], ["pdf", "⬇️ PDF"], ["print", "🖨️ طباعة"]] as const).map(([kind, label]) => (
          <button key={kind} type="button" disabled={busy !== null} onClick={() => run(kind)} className={`${btn} border-brandOrange/60 bg-brandOrange/10 text-brandOrange hover:bg-brandOrange/20`}>
            {busy === kind ? "بيتجهز…" : label}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="font-bold text-statusRed">{error}</p>}
    </section>
  );
}
