"use client";

// ⛶ ملء الشاشة: بيظهر بس لو المتصفح بيدعمه (الآيفون لأ) والتطبيق مش متثبت - fullscreen: only where supported (not iPhone) and not installed
import { useEffect, useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";

export default function FullscreenButton({ className }: { className: string }) {
  const [can, setCan] = useState(false);
  const [full, setFull] = useState(false);
  useEffect(() => {
    setCan(!!document.fullscreenEnabled && !window.matchMedia("(display-mode: standalone)").matches);
    const read = () => setFull(!!document.fullscreenElement);
    read();
    document.addEventListener("fullscreenchange", read);
    return () => document.removeEventListener("fullscreenchange", read);
  }, []);
  if (!can) return null;
  const label = full ? "اخرج من ملء الشاشة" : "ملء الشاشة";
  const toggle = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  return (
    <button type="button" data-fullscreen aria-pressed={full} onClick={toggle} className={className} aria-label={label} title={label}>
      {full ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
    </button>
  );
}
