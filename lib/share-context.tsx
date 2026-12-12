"use client";

// النطاق الحالي للواجهة (null = صاحب الداشبورد = كل حاجة زي ما هي). الحماية الحقيقية على السيرفر (middleware + الـ APIs)؛
// ده عشان الواجهة تخبي اللي برّه النطاق وأزرار التعديل، وكل تنقل وكل طلب API يفضل تحت /link/<اللينك>
// The current scope for the UI (null = the dashboard owner = everything as it was). The real protection is on the
// server (middleware + APIs); this lets the UI hide out-of-scope items and edit buttons, and keeps every navigation and
// every API request under /link/<link>
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { SHARE_SCOPES, shareUrl, type ShareScope, type ShareScopeId } from "./share-scopes";

export type ShareView = ShareScope & { base: string };
const ShareScopeContext = createContext<ShareView | null>(null);

// كل fetch لـ /api/... من صفحة لينك بيروح /link/<اللينك>/api/... (فالسيرفر بيفحص اللينك مع كل طلب). بيتركب وقت الـ
// render (قبل أي effect بيجيب داتا)
// Every fetch to /api/... from a share page goes to /link/<link>/api/... (so the server checks the link on every
// request). Installed during render (before any effect fetches data)
type ShareWindow = Window & { __shareFetchBase?: string; __plainFetch?: typeof fetch };
function installShareFetch(base: string) {
  if (typeof window === "undefined") return;
  const w = window as ShareWindow;
  if (w.__shareFetchBase === base) return;
  const plain = w.__plainFetch ?? window.fetch.bind(window);
  w.__plainFetch = plain;
  w.__shareFetchBase = base;
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, window.location.href);
    if (url.origin === window.location.origin && url.pathname.startsWith("/api/")) {
      const next = `${base}${url.pathname}${url.search}`;
      return plain(input instanceof Request ? new Request(next, input) : next, init);
    }
    return plain(input, init);
  };
}

export function ShareScopeProvider({ share, children }: { share: { scope: ShareScopeId; base: string } | null; children: ReactNode }) {
  if (share) installShareFetch(share.base);
  const scope = share?.scope ?? null;
  const base = share?.base ?? null;
  const value = useMemo(() => (scope && base ? { ...SHARE_SCOPES[scope], base } : null), [scope, base]);
  return <ShareScopeContext.Provider value={value}>{children}</ShareScopeContext.Provider>;
}

export const useShareScope = () => useContext(ShareScopeContext);

// رابط داخلي: على لينك مشاركة بيفضل تحت /link/<اللينك>، وإلا زي ما هو - an internal link: kept under /link/<link> on a share link
export function useShareHref() {
  const share = useShareScope();
  const base = share?.base ?? null;
  return useCallback((path: string) => (base ? shareUrl(base, path) : path), [base]);
}
