import type { Metadata, Viewport } from "next";
import "@fontsource-variable/cairo";
import "./globals.css";
import OfflineBanner from "@/components/OfflineBanner";
import MobileTableCards from "@/components/MobileTableCards";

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
    <html lang="ar" dir="rtl">
      <body className="antialiased">
        {children}
        <OfflineBanner />
        <MobileTableCards />
      </body>
    </html>
  );
}
