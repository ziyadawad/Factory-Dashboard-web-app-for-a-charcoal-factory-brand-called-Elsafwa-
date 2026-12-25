"use client";

import { useEffect } from "react";

// 📱 الجداول اللي عليها data-m-cards بتبقى كروت على الموبايل (CSS في globals.css): هنا بس بنحط اسم العمود
// على كل خانة (data-label) من عناوين الجدول، عشان الكارت يكتب «العمود: القيمة». مفيش أي تغيير في البيانات.
// Tables marked data-m-cards become cards on a phone (CSS in globals.css). This only copies each column's header
// onto its cells (data-label) so a card reads "column: value". The data itself is untouched.
function label(table: HTMLTableElement) {
  const head = table.tHead?.rows[0];
  if (!head) return;
  const names: string[] = [];
  for (const th of Array.from(head.cells)) {
    const text = (th.textContent ?? "").replace(/\s+/g, " ").trim();
    for (let i = 0; i < (th.colSpan || 1); i++) names.push(text);
  }
  for (const body of [...Array.from(table.tBodies), ...(table.tFoot ? [table.tFoot] : [])]) {
    for (const row of Array.from(body.rows)) {
      let col = 0;
      for (const cell of Array.from(row.cells)) {
        const name = names[col] ?? "";
        if (cell.getAttribute("data-label") !== name) cell.setAttribute("data-label", name);
        col += cell.colSpan || 1;
      }
    }
  }
}

export default function MobileTableCards() {
  useEffect(() => {
    let queued = false;
    const run = () => {
      queued = false;
      document.querySelectorAll<HTMLTableElement>("table[data-m-cards]").forEach(label);
    };
    const queue = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(run);
    };
    run();
    // 📱 تصميم الموبايل ركب (الـ state اتظبط قبل الرسم ده) → الصفحة تبان - the mobile layout is in → show the page
    const shown = requestAnimationFrame(() => document.documentElement.classList.add("m-hyd"));
    const mo = new MutationObserver(queue);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(shown);
      mo.disconnect();
    };
  }, []);
  return null;
}
