"use client";

// 🔳 QR الفاتورة: نفس الـ QR اللي بيتطبع على الفواتير (← صفحة /prices) كبير، مع اللوجو و"امسح وشوف منتجاتنا وأسعارنا"،
// وتحميل صورة PNG (1200px، خلفية بيضا) أو PDF بوستر A4 للطباعة (لوجو + QR + الكلام + أرقام التواصل)
// The receipt QR: the same QR printed on receipts (→ /prices) shown big with the logo and text, plus a PNG download
// (1200 px, white background) and a printable A4 PDF poster (logo, QR, text and the contact numbers)
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { X } from "lucide-react";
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

export default function ReceiptQrModal({ onClose }: { onClose: () => void }) {
  const qrRef = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState<"png" | "pdf" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const c = qrRef.current;
    if (!c) return;
    c.width = c.height = 600;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 600, 600);
    drawQr(ctx, 30, 30, 540);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = async (kind: "png" | "pdf") => {
    setBusy(kind);
    setError(null);
    try {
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

  return (
    <div className="fixed inset-0 below-hdr z-50 flex items-center justify-center bg-black/75 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="QR الفاتورة">
      <div className="relative bg-card border border-cardBorder rounded-2xl shadow-2xl p-6 flex flex-col items-center gap-4 max-w-full max-h-full overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق"
          className="absolute top-3 end-3 p-2 rounded-xl border border-cardBorder bg-background/70 text-gray-300 hover:text-white hover:border-gray-500"
        >
          <X className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-3">
          <img src={LOGO_SRC} alt="الصفوة" className="w-14 h-14 rounded-full" />
          <h2 className="text-[26px] font-extrabold text-white">{COMPANY}</h2>
        </div>
        <canvas ref={qrRef} className="bg-white rounded-xl w-[min(calc(52*var(--vh,1vh)),420px)] h-[min(calc(52*var(--vh,1vh)),420px)]" aria-label={`QR: ${URL_}`} />
        <p className="text-[24px] font-extrabold text-brandOrange">{TEXT}</p>
        <a href={URL_} target="_blank" rel="noreferrer" dir="ltr" className="font-numbers text-[16px] text-gray-400 hover:underline">
          {URL_.replace(/^https?:\/\//, "")}
        </a>
        <div className="grid grid-cols-2 gap-3 w-full max-w-[460px]">
          <button type="button" disabled={busy !== null} onClick={() => save("png")} className="h-14 rounded-2xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-white text-[18px] font-extrabold disabled:opacity-50 hover:brightness-110">
            {busy === "png" ? "بيتعمل…" : "⬇️ تحميل صورة"}
          </button>
          <button type="button" disabled={busy !== null} onClick={() => save("pdf")} className="h-14 rounded-2xl border border-brandOrange/70 bg-brandOrange/10 text-brandOrange text-[18px] font-extrabold disabled:opacity-50 hover:bg-brandOrange/20">
            {busy === "pdf" ? "بيتعمل…" : "⬇️ تحميل PDF"}
          </button>
        </div>
        {error && <p className="text-statusRed font-bold">{error}</p>}
      </div>
    </div>
  );
}
