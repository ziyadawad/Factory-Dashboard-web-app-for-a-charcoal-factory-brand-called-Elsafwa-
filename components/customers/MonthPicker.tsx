"use client";

import { useState, useRef, useEffect } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";

const AR_MONTHS = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"
];

interface MonthPickerProps {
  value: string; // YYYY-MM format
  onChange: (month: string) => void;
  className?: string;
}

export default function MonthPicker({ value, onChange, className = "" }: MonthPickerProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const currentMonth = new Date().toISOString().slice(0, 7);
  const isCurrentMonth = value === currentMonth;

  const [selYear, selMonth] = value.split("-").map(Number);
  const [viewYear, setViewYear] = useState(selYear);
  const displayValue = `${AR_MONTHS[selMonth - 1]} ${selYear}`;

  // Close on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleMonthClick = (m: number) => {
    const newMonth = `${viewYear}-${String(m).padStart(2, "0")}`;
    // Don't allow future months
    if (newMonth > currentMonth) return;
    onChange(newMonth);
    setOpen(false);
  };

  const handleYearChange = (delta: number) => {
    setViewYear((prev) => prev + delta);
  };

  const handleReset = () => {
    onChange(currentMonth);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-cardBorder bg-card text-gray-200 hover:bg-white/5 text-[13px] font-bold transition-colors"
      >
        <Calendar size={14} className="text-brandOrange" />
        <span>{displayValue}</span>
        {!isCurrentMonth && (
          <span className="px-1.5 py-0.5 rounded-full bg-brandOrange/20 text-brandOrange text-[11px] font-bold">
            عرض بيانات
          </span>
        )}
      </button>

      {open && (
        <div className="absolute z-50 top-full mt-1 start-0 w-64 rounded-xl border border-cardBorder bg-card shadow-xl p-3">
          {/* Year navigation */}
          <div className="flex items-center justify-between mb-3">
            <button
              type="button"
              onClick={() => handleYearChange(-1)}
              className="p-1 rounded-lg hover:bg-white/5 text-gray-300"
            >
              <ChevronRight size={16} />
            </button>
            <span className="text-white font-bold">{viewYear}</span>
            <button
              type="button"
              onClick={() => handleYearChange(1)}
              className="p-1 rounded-lg hover:bg-white/5 text-gray-300"
              disabled={viewYear >= new Date().getFullYear()}
            >
              <ChevronLeft size={16} />
            </button>
          </div>

          {/* Month grid */}
          <div className="grid grid-cols-3 gap-1.5 mb-3">
            {AR_MONTHS.map((monthName, idx) => {
              const monthNum = idx + 1;
              const monthStr = `${viewYear}-${String(monthNum).padStart(2, "0")}`;
              const isFuture = monthStr > currentMonth;
              const isSelected = value === monthStr;
              const isCurrent = currentMonth === monthStr;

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
        </div>
      )}
    </div>
  );
}
