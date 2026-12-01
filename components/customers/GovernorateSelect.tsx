"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { ChevronDown, X } from "lucide-react";
import { EGYPT_GOVERNORATES, findClosestGovernorate, normalizeArabicForMatch, type Governorate } from "@/lib/governorates";

interface GovernorateSelectProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  autoFocus?: boolean;
}

export default function GovernorateSelect({
  value,
  onChange,
  placeholder = "اختر المحافظة",
  disabled = false,
  className = "",
  autoFocus = false,
}: GovernorateSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Filter governorates based on query
  const filteredGovs = useMemo(() => {
    if (!query) return EGYPT_GOVERNORATES;
    const normalizedQuery = normalizeArabicForMatch(query);
    return EGYPT_GOVERNORATES.filter((gov) => normalizeArabicForMatch(gov).includes(normalizedQuery));
  }, [query]);

  // Find closest match for existing value (for DB values that don't exactly match)
  const closestMatch = useMemo(() => {
    if (!value) return null;
    return findClosestGovernorate(value);
  }, [value]);

  // Use closest match if exact match not found
  const displayValue = value || query || "";

  // Reset selection when filtered options change
  useEffect(() => {
    setSelectedIndex(0);
  }, [filteredGovs]);

  // Close on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSelect = (gov: Governorate) => {
    onChange(gov);
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % filteredGovs.length);
        break;
      case "ArrowUp":
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + filteredGovs.length) % filteredGovs.length);
        break;
      case "Enter":
        e.preventDefault();
        if (filteredGovs[selectedIndex]) {
          handleSelect(filteredGovs[selectedIndex]);
        }
        break;
      case "Escape":
        e.preventDefault();
        setOpen(false);
        setQuery("");
        break;
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          value={displayValue}
          placeholder={placeholder}
          disabled={disabled}
          autoFocus={autoFocus}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          className="w-full px-3 py-2 pr-10 rounded-lg border border-cardBorder bg-background text-white text-[13px] outline-none focus:border-brandOrange disabled:opacity-50 disabled:cursor-not-allowed"
        />
        <button
          type="button"
          onClick={() => {
            if (value) {
              onChange("");
              setQuery("");
            } else {
              setOpen(!open);
              inputRef.current?.focus();
            }
          }}
          disabled={disabled}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {value ? <X size={16} /> : <ChevronDown size={16} />}
        </button>
      </div>

      {open && !disabled && (
        <div className="absolute z-50 w-full mt-1 max-h-60 overflow-y-auto rounded-lg border border-cardBorder bg-card shadow-xl">
          {filteredGovs.length === 0 ? (
            <div className="px-3 py-2 text-gray-400 text-[13px]">مفيش نتائج</div>
          ) : (
            filteredGovs.map((gov, idx) => {
              const isSelected = idx === selectedIndex;
              const isClosestMatch = closestMatch === gov;

              return (
                <button
                  key={gov}
                  type="button"
                  onClick={() => handleSelect(gov)}
                  className={`w-full px-3 py-2 text-right text-[13px] flex items-center gap-2 transition-colors ${
                    isSelected ? "bg-brandOrange/20 text-white" : "text-gray-200 hover:bg-white/5"
                  }`}
                >
                  <span className="truncate">{gov}</span>
                  {isClosestMatch && value !== gov && (
                    <span className="text-[11px] text-gray-500 shrink-0">(مطابقة تقريبية)</span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
