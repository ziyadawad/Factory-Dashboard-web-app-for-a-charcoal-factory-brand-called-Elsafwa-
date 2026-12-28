"use client";

import { useEffect } from "react";

// 🌐 بيعد زيارة واحدة لكل فتحة للصفحة (أرقام بس)، و«أول مرة النهارده» بتتعرف من الجهاز نفسه
// Counts one visit per page opening (numbers only); "first today" is known by the device itself
const KEY = "elsafwa:prices:visited";
let sent = false;
export default function VisitCounter() {
  useEffect(() => {
    if (sent || navigator.webdriver) return;
    sent = true;
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
    let first = true;
    try {
      first = window.localStorage.getItem(KEY) !== today;
      window.localStorage.setItem(KEY, today);
    } catch {}
    fetch("/api/order-requests/visit", { method: "POST", body: JSON.stringify({ first }), keepalive: true }).catch(() => {});
  }, []);
  return null;
}
