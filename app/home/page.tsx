import type { Metadata, Viewport } from "next";
import HomeLauncher from "@/components/home/HomeLauncher";

// شاشة البداية للمس (لابتوب رئيس مجلس الإدارة): كروت كبيرة بتفتح الصفحات. ورا الـ middleware زي الداشبورد
// The touch launcher (the chairman's laptop): big tiles that open the pages. Behind the middleware like the dashboard
export const metadata: Metadata = {
  title: "الصفوة - الشاشة الرئيسية",
  robots: { index: false, follow: false },
};

// من غير زووم بالصوابع - no pinch zoom
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function Page() {
  return <HomeLauncher />;
}
