"use client";

import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { currentMonth, isMonth } from "@/lib/month";

const AR_MONTHS = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"
];

// حجم الـ popover التقريبي (عشان يختار يفتح لفوق لو مفيش مكان تحت) - approximate popover size
const POPOVER_W = 256;
const POPOVER_H = 320;

export interface MonthPickerProps {
  value: string; // YYYY-MM format
  onChange: (month: string) => void;
  className?: string;
  onOpenChange?: (open: boolean) => void; // عشان التقليب يوقف وهو مفتوح - lets the carousel pause while open
  compact?: boolean; // نسخة أصغر (~20px) لما المساحة ضيقة - smaller variant when space is tight
  // "header" = جوه الهيدر بنفس ارتفاع أزرار الهيدر (38px) - inside the header at the header buttons' height (38px)
  variant?: "chip" | "header";
  loading?: boolean; // الشهر الجديد لسه بيتحمل - the new month is still loading
}

export default function MonthPicker({ value, onChange, className = "", onOpenChange, compact = false, variant = "chip", loading = false }: MonthPickerProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const todayMonth = currentMonth();
  const isCurrentMonth = value === todayMonth;

  const [selYear, selMonth] = value.split("-").map(Number);
  const [viewYear, setViewYear] = useState(selYear);
  const displayValue = `${AR_MONTHS[selMonth - 1]} ${selYear}`;

  const setOpenState = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };

  // مكان الـ popover: fixed على الـ viewport (portal، عشان ميتقصش في المودال أو أول الجدول) ومحاذى للحرف الأول (يمين في RTL)
  // The popover's spot: fixed on the viewport (portal, never clipped by the modal or the table top), aligned to the start edge
  const toggle = () => {
    if (!open && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const left = Math.max(8, Math.min(rect.right - POPOVER_W, window.innerWidth - POPOVER_W - 8));
      const below = rect.bottom + 6 + POPOVER_H <= window.innerHeight;
      const top = below ? rect.bottom + 6 : Math.max(8, rect.top - POPOVER_H - 6);
      setPos({ top, left });
      setViewYear(selYear);
    }
    setOpenState(!open);
  };

  // Close on click outside (الـ popover في portal فمحتاج يتفحص لوحده) - click outside closes it (portal needs its own check)
  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (boxRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpenState(false);
    };
    const close = () => setOpenState(false);
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleMonthClick = (m: number) => {
    const newMonth = `${viewYear}-${String(m).padStart(2, "0")}`;
    // Don't allow future months
    if (newMonth > todayMonth) return;
    onChange(newMonth);
    setOpenState(false);
  };

  const handleReset = () => {
    onChange(todayMonth);
    setOpenState(false);
  };

  return (
    <div ref={boxRef} className={`relative ${className}`}>
      {variant === "header" ? (
        <button
          ref={buttonRef}
          type="button"
          onClick={toggle}
          aria-haspopup="dialog"
          aria-expanded={open}
          title={isCurrentMonth ? "اختار شهر" : `عرض بيانات: ${displayValue}`}
          className={`h-[38px] flex items-center gap-2 px-3 max-[1599px]:gap-1.5 max-[1599px]:px-2.5 max-[1599px]:text-[14px] rounded-xl border text-[15px] font-bold whitespace-nowrap transition-colors ${
            isCurrentMonth ? "border-cardBorder bg-background text-gray-200 hover:bg-cardBorder" : "border-brandOrange/60 bg-brandOrange/15 text-brandOrange hover:bg-brandOrange/25"
          } ${open ? "ring-1 ring-brandOrange/60" : ""}`}
        >
          <Calendar size={17} className={`text-brandOrange shrink-0 ${loading ? "animate-pulse" : ""}`} />
          <span>{displayValue}</span>
          <ChevronDown size={15} className={`shrink-0 text-gray-400 max-[1599px]:hidden transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      ) : (
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        title={!isCurrentMonth ? `عرض بيانات: ${displayValue}` : undefined}
        className={`flex items-center gap-1 rounded-lg border font-bold whitespace-nowrap transition-colors ${
          compact ? "px-1.5 py-0 text-[11px] leading-4" : "px-2 py-0.5 text-[12px] leading-5"
        } ${
          isCurrentMonth
            ? "border-cardBorder bg-card text-gray-200 hover:bg-white/5"
            : "border-brandOrange/60 bg-brandOrange/15 text-brandOrange"
        }`}
      >
        <Calendar size={compact ? 12 : 13} className="text-brandOrange" />
        <span>{displayValue}</span>
      </button>
      )}

      {open && pos && typeof document !== "undefined" && createPortal(
        <div
          ref={popoverRef}
          className="fixed z-[120] w-64 rounded-xl border border-cardBorder bg-card shadow-2xl p-3"
          style={{ top: pos.top, left: pos.left }}
        >
          {/* Year navigation */}
          <div className="flex items-center justify-between mb-3">
            <button
              type="button"
              onClick={() => setViewYear((prev) => prev - 1)}
              className="p-1 rounded-lg hover:bg-white/5 text-gray-300"
            >
              <ChevronRight size={16} />
            </button>
            <span className="text-white font-bold">{viewYear}</span>
            <button
              type="button"
              onClick={() => setViewYear((prev) => prev + 1)}
              className="p-1 rounded-lg hover:bg-white/5 text-gray-300"
              disabled={viewYear >= Number(todayMonth.slice(0, 4))}
            >
              <ChevronLeft size={16} />
            </button>
          </div>

          {/* Month grid */}
          <div className="grid grid-cols-3 gap-1.5 mb-3">
            {AR_MONTHS.map((monthName, idx) => {
              const monthNum = idx + 1;
              const monthStr = `${viewYear}-${String(monthNum).padStart(2, "0")}`;
              const isFuture = !isMonth(monthStr) || monthStr > todayMonth;
              const isSelected = value === monthStr;
              const isCurrent = todayMonth === monthStr;

              return (
                <button
                  key={monthNum}
                  type="button"
                  onClick={() => handleMonthClick(monthNum)}
                  disabled={isFuture}
                  className={`px-2 py-1.5 rounded-lg text-[12px] font-bold transition-colors ${
                    isSelected
                      ? "bg-brandOrange text-white"
                      : isCurrent
                        ? "bg-brandOrange/20 text-brandOrange"
                        : isFuture
                          ? "bg-card text-gray-600 cursor-not-allowed"
                          : "bg-card text-gray-200 hover:bg-white/5"
                  }`}
                >
                  {monthName}
                </button>
              );
            })}
          </div>

          {/* Reset button */}
          {!isCurrentMonth && (
            <button
              type="button"
              onClick={handleReset}
              className="w-full px-3 py-1.5 rounded-lg border border-cardBorder bg-card text-gray-300 hover:bg-white/5 text-[13px] font-bold transition-colors"
            >
              الشهر الحالي
            </button>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}
