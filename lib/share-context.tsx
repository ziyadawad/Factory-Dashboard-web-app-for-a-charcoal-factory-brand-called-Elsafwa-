"use client";

// النطاق الحالي للواجهة (null = صاحب الداشبورد = كل حاجة زي ما هي). الحماية الحقيقية على السيرفر (middleware + الـ APIs)؛
// ده عشان الواجهة تخبي اللي برّه النطاق وأزرار التعديل، وكل تنقل وكل طلب API يفضل تحت /link/<اللينك>
// The current scope for the UI (null = the dashboard owner = everything as it was). The real protection is on the
// server (middleware + APIs); this lets the UI hide out-of-scope items and edit buttons, and keeps every navigation and
// every API request under /link/<link>
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { SHARE_SCOPES, shareUrl, type ShareScope, type ShareScopeId } from "./share-scopes";
import type { RoleTag } from "@/components/control/RolePill";
import type { ScopeView } from "./access";
import { settingsWith, type ActionId, type ManageId, type ControlSettings, type SectionId } from "./perms";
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
  name: string; // اسم الدخول - the login name
  display: string; // الاسم اللي بيظهر (من «بروفايلي») - the shown name (from "my profile")
  all: boolean;
  admin: boolean;
  legacy: boolean;
  scope: ScopeView | null;
  profile: { photo: string; title: string; name: string } | null;
  role: RoleTag | null; // 🎭 الدور زي «المستخدمين والصلاحيات» - the role as on the users page
  photo: string | null; // صورته جنب اسمه - the photo beside the name
  control: boolean; // ⚙️ بيشوف صفحة «إدارة المصنع» - sees the control page
  sells: string[]; // 🧾 الحسابات اللي بيفتحها في «أبلكيشن البيع» (فاضي = ملوش) - the sales app accounts this user opens (empty = none)
  manage: ManageId[]; // 🎛️ أقسام إدارة المصنع اللي بيتحكم فيها - the control-page sections this user controls
  hide: SectionId[]; // أجزاء مستخبية عنه - sections hidden from this user
  can: Partial<Record<ActionId, boolean>>; // العمليات المسموحة - the allowed actions
  settings: ControlSettings;
  repNames: Record<string, string>; // id المندوب ← الاسم اللي اختاره - rep id → the chosen display name
  repPhotos: Record<string, string>; // id المندوب ← صورة مرفوعة - rep id → an uploaded photo
}
const OPEN_VIEWER: ViewerInfo = { name: "", display: "", all: true, admin: false, legacy: false, scope: null, profile: null, role: null, photo: null, control: false, sells: [], manage: [], hide: [], can: {}, settings: settingsWith(null, dashboardConfig.erp.refreshSeconds), repPhotos: {}, repNames: {} };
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
// العملية مسموحة للمستخدم الداخل؟ (config + اختيارات الأدمن، محسوبة على السيرفر). لينك المشاركة: لأ. السيرفر بيفحص تاني
// Is the action allowed for the signed-in user? (config + the admin's choices, computed on the server). Never on a share link. The server checks again
export function useCan(id: ActionId): boolean {
  const share = useContext(ShareScopeContext);
  return !!useContext(ViewerContext).can[id] && !share;
}
// نفس الحاجة، ولينك المشاركة زي ما كان (نطاقه هو اللي بيحكم) - the same, with share links as before (their scope decides)
export function useAllowed(id: ActionId): boolean {
  const share = useContext(ShareScopeContext);
  const allowed = useContext(ViewerContext).can[id] ?? false;
  return !!share || allowed;
}
// الجزء ده ظاهر؟ (على لينك المشاركة: زي ما هو) - is this section shown? (share links: as before)
export function useSection(id: SectionId): boolean {
  const share = useContext(ShareScopeContext);
  return !useContext(ViewerContext).hide.includes(id) || !!share;
}
// 💰 تعديل فاتورة / دفعة (خصم، مرتجع، طريقة دفع) - correcting an invoice / payment (discount, return, payment method)
export const useCanMoney = () => useCan("invoice_edit");
// 🧾 التسوية - moving a rep's تسوية
export const useIsTreasurer = () => useCan("tasweya");
// ⬆️ التوريد للخزنة الرئيسية - deposits into the main treasury
export const useCanDeposit = () => useCan("deposit");
// 📅 تغيير تاريخ العملية - changing an operation's date
export const useCanMoveDates = () => useCan("date_move");
// 📥 تأكيد فلوس المحافظ من المناديب - confirming wallet receipts
export const useCanConfirmWallets = () => useCan("wallet_confirm");

export const useShareScope = () => useContext(ShareScopeContext);

// رابط داخلي: على لينك مشاركة بيفضل تحت /link/<اللينك>، وإلا زي ما هو - an internal link: kept under /link/<link> on a share link
export function useShareHref() {
  const share = useShareScope();
  const base = share?.base ?? null;
  return useCallback((path: string) => (base ? shareUrl(base, path) : path), [base]);
}
