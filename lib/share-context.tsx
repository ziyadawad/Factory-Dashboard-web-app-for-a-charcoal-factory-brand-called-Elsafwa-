"use client";

// النطاق الحالي للواجهة (null = صاحب الداشبورد = كل حاجة زي ما هي). الحماية الحقيقية على السيرفر (middleware + الـ APIs)؛
// ده عشان الواجهة تخبي اللي برّه النطاق وأزرار التعديل، وكل تنقل وكل طلب API يفضل تحت /link/<اللينك>
// The current scope for the UI (null = the dashboard owner = everything as it was). The real protection is on the
// server (middleware + APIs); this lets the UI hide out-of-scope items and edit buttons, and keeps every navigation and
// every API request under /link/<link>
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { SHARE_SCOPES, shareUrl, type ShareScope, type ShareScopeId } from "./share-scopes";
import type { ScopeView } from "./access";
import { dashboardConfig } from "@/config/dashboard.config";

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

// 👤 المستخدم الداخل (من السيرفر): الاسم، الصلاحيات، والشاشات (scope = null = كل الشاشات)
// The signed-in user (from the server): name, permissions and screens (scope null = every screen)
export interface ViewerInfo {
  name: string;
  all: boolean;
  admin: boolean;
  legacy: boolean;
  scope: ScopeView | null;
  profile: { photo: string; title: string; name: string } | null;
}
const OPEN_VIEWER: ViewerInfo = { name: "", all: true, admin: false, legacy: false, scope: null, profile: null };
const ViewerContext = createContext<ViewerInfo>(OPEN_VIEWER);

export function ShareScopeProvider({ share, viewer = null, children }: { share: { scope: ShareScopeId; base: string } | null; viewer?: ViewerInfo | null; children: ReactNode }) {
  if (share) installShareFetch(share.base);
  const scope = share?.scope ?? null;
  const base = share?.base ?? null;
  const value = useMemo(() => (scope && base ? { ...SHARE_SCOPES[scope], base } : null), [scope, base]);
  return (
    <ShareScopeContext.Provider value={value}>
      <ViewerContext.Provider value={viewer ?? OPEN_VIEWER}>{children}</ViewerContext.Provider>
    </ShareScopeContext.Provider>
  );
}

export const useViewer = () => useContext(ViewerContext);
// الشاشات المسموحة للتنقل (لينك المشاركة، أو مستخدم مش ALL)؛ null = كل حاجة
// The screens allowed for navigation (a share link, or a non-ALL user); null = everything
export type AccessView = Pick<ShareScope, "tiles" | "pages" | "routes" | "views" | "treasury">;
export function useAccess(): AccessView | null {
  const share = useContext(ShareScopeContext);
  const viewer = useContext(ViewerContext);
  return share ?? viewer.scope;
}
// 💰 عمليات الفلوس (تصفير، تغيير طريقة دفع، تعديل خصم / تصحيح فاتورة، تحويلات آجل): ALL بس، ومش من لينك مشاركة
// Money actions (settlement, payment-method change, discount / invoice corrections, deferred transfers): ALL only, never a share link
export function useCanMoney(): boolean {
  const share = useContext(ShareScopeContext);
  const viewer = useContext(ViewerContext);
  return !share && viewer.all;
}

// 💰 ziyad / hamada (users.treasurers): التوريد للخزنة الرئيسية وتأكيد المحافظ. السيرفر بيفحص تاني
// ziyad / hamada (users.treasurers): deposits into the main treasury and confirming wallet receipts. The server checks again
export function useIsTreasurer(): boolean {
  const share = useContext(ShareScopeContext);
  const viewer = useContext(ViewerContext);
  const list = ((dashboardConfig.users as { treasurers?: string[] }).treasurers ?? []).map((u) => u.toLowerCase());
  return !share && !viewer.legacy && !!viewer.name && list.includes(viewer.name.toLowerCase());
}

// ⬆️ التوريد للخزنة الرئيسية + 💸 تنزيل الصرف: مستخدمين "ALL" (مش لينك). السيرفر بيفحص تاني
// Deposits into the main treasury + posting expenses: "ALL" users (no link). The server checks again
export function useCanDeposit(): boolean {
  const share = useContext(ShareScopeContext);
  const viewer = useContext(ViewerContext);
  return !share && !viewer.legacy && viewer.all;
}
// 📅 تغيير تاريخ العملية: أي حد عنده صفحة مبيعات المناديب - changing a date: anyone with the reps' sales page
export function useCanMoveDates(): boolean {
  const share = useContext(ShareScopeContext);
  const viewer = useContext(ViewerContext);
  return !share && !viewer.legacy && (viewer.admin || viewer.all || !!viewer.scope?.pages.includes("sales"));
}

// 📥 تأكيد فلوس المحافظ من المناديب: أي حد عنده صفحة الخزن والمحافظ - confirming wallet receipts: anyone with the wallets page
export function useCanConfirmWallets(): boolean {
  const share = useContext(ShareScopeContext);
  const viewer = useContext(ViewerContext);
  return !share && !viewer.legacy && (viewer.all || !!viewer.scope?.pages.includes("wallets"));
}

export const useShareScope = () => useContext(ShareScopeContext);

// رابط داخلي: على لينك مشاركة بيفضل تحت /link/<اللينك>، وإلا زي ما هو - an internal link: kept under /link/<link> on a share link
export function useShareHref() {
  const share = useShareScope();
  const base = share?.base ?? null;
  return useCallback((path: string) => (base ? shareUrl(base, path) : path), [base]);
}
