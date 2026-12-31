"use client";

// 📅 يوم القاهرة دلوقتي، وبيتغيّر لوحده بعد نص الليل والشاشة مفتوحة - today in Cairo; changes by itself after midnight while the screen is open
import { useEffect, useState } from "react";
import { cairoToday } from "./cairo-day";

export function useCairoDay(): string {
  const [day, setDay] = useState(cairoToday);
  useEffect(() => {
    const check = () => setDay(cairoToday());
    const timer = setInterval(check, 15_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return day;
}
