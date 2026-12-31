"use client";

// 🧭 أرقام ونقط وأسهم الصفحات لصفحة برّه الداشبورد (العملاء): نفس الترتيب والعدد - the page number, dots and arrows for a page outside the dashboard (customers): the same order and count
import { useCallback, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useAccess, useShareHref, useShareScope, useViewer } from "@/lib/share-context";
import { HOME_PAGE_ID } from "@/lib/home-launch";
import { markNav, navPages, pageHref } from "@/lib/nav-pages";
import { usePageSwipe } from "@/lib/usePageSwipe";
import PageNav from "./PageNav";

const noop = () => {};
// free = مفيش حاجة مفتوحة جوه الصفحة (الكيبورد والسحب شغالين) - free = nothing is open inside the page (keyboard and swipe on)
export function usePagesNav(id: string, free: boolean, mobile: boolean) {
  const access = useAccess();
  const { control, sells } = useViewer();
  const sell = sells.length > 0;
  const share = useShareScope();
  const router = useRouter();
  const shareHref = useShareHref();
  const pages = useMemo(() => navPages(access, control && !share, sell).filter((p) => p.id !== HOME_PAGE_ID), [access, control, sell, share]);
  const current = pages.findIndex((p) => p.id === id);
  const go = useCallback((i: number) => { markNav("step"); router.push(shareHref(pageHref(pages[i].id))); }, [pages, router, shareHref]);
  const step = useCallback((by: 1 | -1) => { if (current >= 0 && pages.length > 1) go((current + by + pages.length) % pages.length); }, [current, pages, go]);
  usePageSwipe(mobile && free, step);
  useEffect(() => {
    if (!free || mobile) return;
    const onKey = (e: KeyboardEvent) => {
      const by = e.key === "ArrowLeft" || e.key === "PageDown" ? 1 : e.key === "ArrowRight" || e.key === "PageUp" ? -1 : 0;
      const el = e.target as HTMLElement | null;
      if (!by || document.querySelector("[role='dialog']") || (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)))) return;
      e.preventDefault();
      step(by);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [free, mobile, step]);
  if (current < 0) return {};
  return {
    pageNumber: current + 1, pageCount: pages.length, pageTitles: pages.map((p) => p.title), onPageChange: go,
    nav: <PageNav pages={pages} current={current} onChange={go} pinned={false} onTogglePin={noop} showPin={false} />,
  };
}
