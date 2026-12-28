"use client";

// 👁️ معاينة قبل أي تنزيل: "🖼️ صورة" / "📄 PDF" / "🖨️ طباعة" بيفتحوا شاشة كاملة فيها نفس الملف اللي هيطلع بالظبط (صفحات الـ PDF
// هي نفس الصور اللي جواه)، وجواها: ⬇️ تنزيل · 📤 مشاركة (على الموبايل) · 🖨️ طباعة · ✖️ إغلاق. مفيش حاجة بتنزل قبل "تنزيل"
// A preview before any download: "🖼️ صورة" / "📄 PDF" / "🖨️ طباعة" open a full screen with exactly the file that will be
// produced (the PDF's pages are the very images inside it), and inside: ⬇️ download · 📤 share (phones) · 🖨️ print ·
// ✖️ close. Nothing downloads before "تنزيل"
import { useEffect, useMemo, useState } from "react";
import { createRoot, type Root } from "react-dom/client";

export type ExportFile = { kind: "png" | "pdf" | "print"; name: string; blob: Blob; pages: string[]; fullPage?: string[] };
// fullPage: صفحات A4 جاهزة بتتطبع بعرض الورقة كله (الهامش جوه الصورة نفسها) - ready A4 pages printed edge to edge (the margin is inside the picture)

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

// 🖨️ طباعة الصفحات (صور جوه iframe مخفي، كل صورة في صفحة) - print the pages (images in a hidden iframe, one per page)
const PRINT_CSS = "@page{size:A4;margin:8mm}html,body{margin:0}img{width:100%;display:block;break-after:page;page-break-after:always}img:last-child{break-after:auto;page-break-after:auto}";
// 794/1121 (مش 1123): شعرة أقصر من الورقة عشان متطلعش صفحة فاضية وراها - a hair shorter than A4, so no blank page follows
const FULL_CSS = "@page{size:A4 portrait;margin:0}html,body{margin:0;padding:0}img{width:100%;aspect-ratio:794/1121;display:block;break-inside:avoid;break-after:page;page-break-after:always}img:last-child{break-after:auto;page-break-after:auto}";
export async function printImages(srcs: string[], title: string, full = false) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(
    `<!doctype html><html><head><title>${title.replace(/[<>&]/g, "")}</title><style>${full ? FULL_CSS : PRINT_CSS}</style></head><body>${srcs.map((s) => `<img src="${s}">`).join("")}</body></html>`
  );
  doc.close();
  await Promise.all(
    Array.from(doc.querySelectorAll("img")).map(
      (img) =>
        new Promise<void>((ok) => {
          if (img.complete) ok();
          else {
            img.onload = () => ok();
            img.onerror = () => ok();
          }
        })
    )
  );
  frame.contentWindow?.focus();
  frame.contentWindow?.print();
  setTimeout(() => frame.remove(), 60_000);
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
function close() {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
}
// بيفتح المعاينة فوق أي حاجة (مستقلة عن الشاشة اللي فتحتها) - opens the preview above everything (independent of the caller)
export function openExportPreview(file: ExportFile) {
  close();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  root.render(<ExportPreview file={file} onClose={close} />);
}

const TITLES: Record<ExportFile["kind"], string> = { png: "🖼️ معاينة الصورة", pdf: "📄 معاينة الـ PDF", print: "🖨️ معاينة الطباعة" };

function ExportPreview({ file, onClose }: { file: ExportFile; onClose: () => void }) {
  const [note, setNote] = useState<string | null>(null);
  const type = file.kind === "pdf" ? "application/pdf" : "image/png";
  const shareFile = useMemo(() => (typeof File === "function" ? new File([file.blob], file.name, { type }) : null), [file, type]);
  const canShare = typeof navigator !== "undefined" && !!navigator.share && !!shareFile && (!navigator.canShare || navigator.canShare({ files: [shareFile] }));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      file.pages.forEach((p) => p.startsWith("blob:") && URL.revokeObjectURL(p));
    };
  }, [file, onClose]);
  const share = async () => {
    if (!shareFile) return;
    try {
      await navigator.share({ files: [shareFile], title: file.name });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) setNote("⚠️ المشاركة مش شغالة على الجهاز ده — نزّل الملف وابعته");
    }
  };
  const btn = "px-3 py-2 rounded-xl border text-[15px] font-extrabold whitespace-nowrap transition-colors";
  return (
    <div className="fixed inset-0 z-[300] flex flex-col bg-[#05070c]/[0.97]" dir="rtl" role="dialog" aria-modal="true" aria-label={TITLES[file.kind]}>
      <div className="shrink-0 flex flex-wrap items-center gap-2 border-b border-cardBorder bg-card px-3 py-2">
        <h3 className="text-[18px] font-extrabold text-white me-auto">
          {TITLES[file.kind]} <span className="text-[13px] font-numbers text-gray-400" dir="ltr">{file.name}</span>
          {file.pages.length > 1 && <span className="ms-2 text-[13px] text-gray-400">({file.pages.length} صفحات)</span>}
        </h3>
        <button type="button" onClick={() => saveBlob(file.blob, file.name)} className={`${btn} border-brandOrange bg-brandOrange/20 text-white hover:bg-brandOrange/30`}>
          ⬇️ تنزيل
        </button>
        {canShare && (
          <button type="button" onClick={share} className={`${btn} border-sky-400/60 bg-sky-400/10 text-sky-200 hover:bg-sky-400/20`}>
            📤 مشاركة
          </button>
        )}
        <button type="button" onClick={() => printImages(file.fullPage ?? file.pages, file.name, !!file.fullPage)} className={`${btn} border-cardBorder bg-background text-gray-100 hover:bg-cardBorder`}>
          🖨️ طباعة
        </button>
        <button type="button" onClick={onClose} className={`${btn} border-cardBorder bg-background text-gray-300 hover:bg-cardBorder`} aria-label="إغلاق">
          ✖️ إغلاق
        </button>
      </div>
      {note && (
        <button type="button" onClick={() => setNote(null)} className="shrink-0 bg-statusAmber/15 px-3 py-2 text-start text-statusAmber text-[14px]">
          {note}
        </button>
      )}
      {/* نفس الملف بالظبط: الصورة، أو صفحات الـ PDF واحدة تحت التانية - exactly the file: the image, or the PDF's pages stacked */}
      <div className="flex-1 min-h-0 overflow-auto p-3 sm:p-6">
        <div className="mx-auto flex max-w-[900px] flex-col items-center gap-4">
          {file.pages.map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={src} alt={`صفحة ${i + 1}`} className="w-full h-auto bg-white shadow-2xl rounded-sm" />
          ))}
        </div>
      </div>
    </div>
  );
}
