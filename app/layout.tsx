import type { Metadata, Viewport } from "next";
import "@fontsource-variable/cairo";
import "./globals.css";
import OfflineBanner from "@/components/OfflineBanner";
import MobileTableCards from "@/components/MobileTableCards";

// 📱 قبل أول رسم: لو موبايل / تابلت، الصفحة بتستخبى ورا لوجو لحد ما تصميم الموبايل يركب (السيرفر مايعرفش مقاس
// الشاشة فبيرسم الديسكتوب) — كده مفيش ومضة لتصميم الديسكتوب. ولو الجافاسكريبت اتأخر قوي بتظهر بعد 6 ثواني
// Before the first paint: on a phone / tablet the page hides behind the logo until the mobile layout is in (the server
// can't know the screen size so it renders desktop) — no flash of the desktop layout. If JS is very late it shows after 6 s
// (نفس MOBILE_QUERY في lib/useViewportFit.ts - the same as MOBILE_QUERY in lib/useViewportFit.ts)
const PRE_MOBILE = `try{if(matchMedia("(max-width: 1023px), (max-width: 1099px) and (orientation: portrait)").matches){var d=document.documentElement;d.classList.add("m-pre");setTimeout(function(){d.classList.add("m-hyd")},6000)}}catch(e){}`;

export const metadata: Metadata = {
  title: "لوحة متابعة المصنع - الصفوة",
  description: "لوحة متابعة المصنع في الوقت الفعلي",
  // 📲 تتثبت على الشاشة الرئيسية (أندرويد كروم + آيفون سفاري) - installable on the home screen (Android Chrome + iPhone Safari)
  manifest: "/manifest.webmanifest",
  applicationName: "الصفوة",
  appleWebApp: { capable: true, title: "الصفوة", statusBarStyle: "black-translucent" },
  icons: { icon: [{ url: "/pwa/icon-192.png", sizes: "192x192", type: "image/png" }], apple: [{ url: "/pwa/apple-touch-icon.png", sizes: "180x180" }] },
  formatDetection: { telephone: false },
};

// 🔍 التكبير بالصباعين مسموح (مفيش maximum-scale ولا user-scalable=no)، وviewport-fit=cover عشان النوتش / شريط الهوم
// Pinch-zoom allowed (no maximum-scale nor user-scalable=no); viewport-fit=cover for the notch / home bar (safe areas)
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0B0F1A",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRE_MOBILE }} />
      </head>
      <body className="antialiased">
        {children}
        <OfflineBanner />
        <MobileTableCards />
      </body>
    </html>
  );
}
