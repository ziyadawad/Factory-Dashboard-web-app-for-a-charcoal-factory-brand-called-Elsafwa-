"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { ChevronDown, Plus, X } from "lucide-react";
import { normalizeArabicForMatch } from "@/lib/governorates";

interface AreaComboboxProps {
  value: string;
  areas: string[];
  onChange: (value: string) => void;
  onCreate?: (newArea: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  autoFocus?: boolean;
}

export default function AreaCombobox({
  value,
  areas,
  onChange,
  onCreate,
  placeholder = "— اختار المنطقة —",
  disabled = false,
  className = "",
  autoFocus = false,
}: AreaComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Filter areas based on query (ignoring diacritics and variants)
  const filteredAreas = useMemo(() => {
    if (!query) return areas;
    const normalizedQuery = normalizeArabicForMatch(query);
    return areas.filter((area) => normalizeArabicForMatch(area).includes(normalizedQuery));
  }, [areas, query]);

  // Check if query matches an existing area (normalized)
  const queryMatchesExisting = useMemo(() => {
    if (!query) return false;
    const normalizedQuery = normalizeArabicForMatch(query);
    return areas.some((area) => normalizeArabicForMatch(area) === normalizedQuery);
  }, [areas, query]);

  // Check if we should show "create new" option
  const showCreateNew = query && !queryMatchesExisting && query.trim().length > 0;

  const options = showCreateNew ? [...filteredAreas, `__new__:${query}`] : filteredAreas;

  // Reset selection when filtered options change
  useEffect(() => {
    setSelectedIndex(0);
  }, [filteredAreas, showCreateNew]);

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

  const handleSelect = (area: string) => {
    if (area.startsWith("__new__:")) {
      const newArea = area.replace("__new__:", "").trim();
      if (newArea) {
        onCreate?.(newArea);
        onChange(newArea);
      }
    } else {
      onChange(area);
    }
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
        setSelectedIndex((prev) => (prev + 1) % options.length);
        break;
      case "ArrowUp":
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + options.length) % options.length);
        break;
      case "Enter":
        e.preventDefault();
        if (options[selectedIndex]) {
          handleSelect(options[selectedIndex]);
        }
        break;
      case "Escape":
        e.preventDefault();
        setOpen(false);
        setQuery("");
        break;
    }
  };

  const displayValue = value || query || "";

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
          {options.length === 0 ? (
            <div className="px-3 py-2 text-gray-400 text-[13px]">مفيش نتائج</div>
          ) : (
            options.map((area, idx) => {
              const isNew = area.startsWith("__new__:");
              const displayName = isNew ? area.replace("__new__:", "") : area;
              const isSelected = idx === selectedIndex;

              return (
                <button
                  key={area}
                  type="button"
                  onClick={() => handleSelect(area)}
                  className={`w-full px-3 py-2 text-right text-[13px] flex items-center gap-2 transition-colors ${
                    isSelected ? "bg-brandOrange/20 text-white" : "text-gray-200 hover:bg-white/5"
                  }`}
                >
                  {isNew ? (
                    <>
                      <Plus size={14} className="text-statusGreen shrink-0" />
                      <span className="truncate">إضافة منطقة جديدة: &quot;{displayName}&quot;</span>
                    </>
                  ) : (
                    <span className="truncate">{displayName}</span>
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
