// 👁️ بيانات شاشة المعاينة: المستخدم وصلاحياته الفعلية (نفس دوال السيرفر اللي بتمنع) - the preview screen's data: the user and the
// effective permissions (from the very functions that enforce them)
import { dashboardConfig } from "@/config/dashboard.config";
import { apiAllowed, can, firstScreenHref, manages, sellAccounts, SELL_ACCOUNTS, SCREEN_IDS, SCREENS, sectionOn, seesControl, viewerScope, type Viewer } from "./access";
import { controlSnapshot, controlSettings } from "./control-store";
import { ACTIONS, MANAGE, SECTIONS } from "./perms";
import { appUsers, isFactory } from "./rep-auth";
import { VIEW_AS_REP_URL, type ViewAs } from "./view-as";
import { photoUrl } from "./viewer";

export interface ViewAsInfo {
  id: string;
  kind: "user" | "rep";
  name: string;
  photo: string | null;
  color: string | null;
  start: number;
  end: number;
  url: string; // أول صفحة بيشوفها - the first page this user sees
  scope: string;
  pages: { title: string; on: boolean; sections: { title: string; on: boolean }[] }[];
  actions: { title: string; on: boolean }[];
}

// العملية شغالة فعلا؟ مسموحة + السيرفر بيقبل طلبها - really available? allowed and the server accepts its request
const works = (v: Viewer, a: (typeof ACTIONS)[number]) =>
  can(v, a.id) && a.apis.some((api) => apiAllowed(v, api.replace(/\/\*$/, ""), a.read ? "GET" : "POST", new URLSearchParams(), a.body?.[0]));

export async function viewAsInfo(va: ViewAs, viewer: Viewer | null): Promise<ViewAsInfo | null> {
  const { photo, name: chosen } = (await controlSnapshot()).users[va.target] ?? {};
  const base = { id: va.target, start: va.start, end: va.end };
  if (va.target.startsWith("rep:")) {
    const rep = appUsers().find((r) => `rep:${r.id}` === va.target);
    if (!rep) return null;
    const factory = isFactory(rep);
    const messages = (await controlSettings()).repMessages;
    const page = (title: string, on = true) => ({ title, on, sections: [] });
    const act = (title: string, on = true) => ({ title, on });
    return {
      ...base, kind: "rep", name: chosen ?? rep.name, photo: photo ? `/api/rep/photo?r=2&v=${photo}` : factory ? null : `/reps/${rep.id}.jpg`, color: (dashboardConfig.customers.repColors as Record<string, string>)[rep.id] ?? "#FF7A00", url: VIEW_AS_REP_URL,
      scope: factory ? "تطبيق الفواتير بس — مبيعات المصنع" : `تطبيق المناديب بس — بياناته هو (${rep.van})`,
      pages: [page("👤 بروفايلي"), page("🧾 فاتورة جديدة"), page("📋 فواتيري النهارده"), page("🚚 تحميل", !factory), page("💵 تحصيل"), page("💼 خزنتي", !factory), page("👥 عملائي", !factory), page("💸 التحويلات"), page("💬 الرسايل", messages), page("🖥️ الداشبورد", false)],
      actions: [act("🧾 يعمل فاتورة"), act("🏷️ خصم على الفاتورة", (rep.discount as { enabled?: boolean } | undefined)?.enabled !== false), act("💵 يسجل تحصيل"), act("👥 يضيف / يعدّل عميل"), act("🚚 يطلب تحميل / تفريغ", !factory), act("💸 يبعت تحويل للتأكيد"), act("✏️ يعدّل فاتورته / يطلب إلغاء")],
    };
  }
  if (!viewer) return null;
  const scope = viewerScope(viewer);
  const sections = (screen: string) => SECTIONS.filter((s) => s.screen === screen).map((s) => ({ title: s.title, on: sectionOn(viewer, s.id) }));
  const pages = SCREEN_IDS.map((s) => {
    const on = viewer.screens.includes(s);
    return { title: SCREENS[s].title, on, sections: on ? sections(s) : [] };
  });
  const control = seesControl(viewer);
  const level = (title: string) => {
    const m = MANAGE.find((x) => x.title === title);
    return viewer.admin || !m ? title : `${title} — ${manages(viewer, m.id) ? "تحكم" : "مشاهدة"}`;
  };
  pages.push({ title: viewer.admin ? "⚙️ إدارة المصنع (تحكم كامل)" : "⚙️ إدارة المصنع", on: control, sections: control ? sections("control").map((s) => (s.on ? { ...s, title: level(s.title) } : s)) : [] });
  const sells = sellAccounts(viewer);
  pages.push({ title: "🧾 أبلكيشن البيع", on: sells.length > 0, sections: sells.length ? SELL_ACCOUNTS.map((a) => ({ title: a.name, on: sells.includes(a.id) })) : [] });
  return {
    // نفس صفحة البداية بعد الدخول - the same first page as after a login
    ...base, kind: "user", name: viewer.name, photo: photo ? photoUrl(viewer.name, photo) : null, color: null, url: !scope || scope.tiles.length > 1 ? "/?page=home" : firstScreenHref(viewer),
    scope: viewer.admin ? "أدمن — تحكم كامل" : viewer.all ? "صلاحيات كاملة في config + اختياراتك" : "صفحات محددة بس",
    pages, actions: ACTIONS.map((a) => ({ title: a.title, on: works(viewer, a) })),
  };
}
