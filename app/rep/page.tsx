import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { dashboardConfig } from "@/config/dashboard.config";
import RepApp from "@/components/rep/RepApp";
import RepLogin from "@/components/rep/RepLogin";
import ViewAsGuard from "@/components/view-as/ViewAsGuard";
import { appOpenerOk } from "@/lib/access";
import { controlSnapshot } from "@/lib/control-store";
import { pageViewer } from "@/lib/viewer";
import { currentRep, isFactory, REP_COOKIE, repOpenedBy, repPins, repsConfigured } from "@/lib/rep-auth";
import { viewAsOf } from "@/lib/view-as-server";

// تطبيق "فواتير مصنع الصفوة": برّه تقليب صفحات التلفزيون وليه رقم سري لكل مندوب وللمصنع (الـ middleware سايبه)
// The rep invoices app: outside the TV rotation, a PIN per rep (the middleware leaves it alone)
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "فواتير مصنع الصفوة",
  description: "فواتير البيع من الموبايل والطباعة على طابعة حرارية",
  manifest: "/rep/manifest.webmanifest",
  icons: { icon: "/rep/icon-192.png", apple: "/rep/apple-touch-icon.png" },
  // اسم الأيقونة على الآيفون (قصير عشان ميتقصش) - the iPhone home-screen label (short so it isn't cut)
  appleWebApp: { capable: true, title: "فواتير الصفوة", statusBarStyle: "black-translucent" },
  applicationName: "فواتير مصنع الصفوة",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0B0F1A",
};

export default async function RepPage({ searchParams }: { searchParams: { login?: string; from?: string } }) {
  const cookieStore = await cookies();
  const rep = currentRep(cookieStore);
  const start = viewAsOf(cookieStore)?.start ?? null;
  // 🔑 مفتوح من الداشبورد: لو صلاحية اللي فتحه اتشالت بيرجع لشاشة الرقم - opened from the dashboard: back to the PIN screen once the opener loses the permission
  const opener = start === null ? repOpenedBy(cookieStore.get(REP_COOKIE)?.value) : null;
  const ended = !!opener && !appOpenerOk(opener, (await controlSnapshot()).users, rep?.id);
  const openerName = opener && ((await controlSnapshot()).users[opener]?.name ?? opener);
  const back = start === null && (!!opener || searchParams.from === "dashboard"); // ↩️ اتفتح من «أبلكيشن البيع» - opened from the dashboard's sell page
  // الداشبورد طلب يوزر تاني غير اللي داخل على الجهاز ده: شاشة رقمه - the dashboard asked for another user than the one signed in here: that user's PIN
  const wanted = start === null ? [...dashboardConfig.sales.reps, dashboardConfig.sales.factory].find((r) => r.id === searchParams.login)?.id : undefined;
  if (rep && !ended && (!wanted || wanted === rep.id)) return <ViewAsGuard start={start}><RepApp factoryUser={isFactory(rep)} fromDashboard={back} opener={openerName} userName={rep.name} /></ViewAsGuard>;
  const pins = repPins();
  const reps = dashboardConfig.sales.reps.map((r) => ({ id: r.id, name: r.name, van: r.van, ready: !!pins[r.id] }));
  // 🏭 الكارت الخامس: المصنع (بيع مباشر) - the 5th card: the factory (direct sales)
  const f = dashboardConfig.sales.factory;
  const factory = { id: f.id, name: f.name, van: f.subtitle, ready: !!pins[f.id], factory: true };
  // 🔒 بيظهر بس لما يكون واحد من الأربعة داخل الداشبورد على الجهاز ده - shown only while one of the four is signed in to the dashboard on this device
  const viewer = await pageViewer();
  const sells = !!viewer && !viewer.legacy && appOpenerOk(viewer.name, (await controlSnapshot()).users, f.id);
  return <ViewAsGuard start={start}><RepLogin configured={repsConfigured()} reps={sells ? [...reps, factory] : reps} first={wanted} fromDashboard={back} /></ViewAsGuard>;
}
