// Safe security headers for the reps app and the public price page only (the dashboard is left as it was).
// The reps app needs geolocation (new customer), Bluetooth and USB (receipt printers), so those stay allowed for itself
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), payment=(), geolocation=(self), bluetooth=(self), usb=(self), serial=(self)" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // 🔄 نسخة البيلد (commit) جوه الكود: تطبيق المناديب بيقارنها بالنسخة الشغالة ويحدّث نفسه - the build's version (commit)
  // baked into the client: the rep app compares it with the live one and reloads itself
  env: { NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA || "dev" },
  // 🖼️ صور /prices (WebP صغيرة، اسمها بيتغير لو اتغيرت) بتتكاش سنة في الـ CDN والمتصفح - cached for a year (immutable)
  async headers() {
    return [
      { source: "/prices/:file(.+\\.webp)", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      ...["/prices/:path*", "/api/rep/:path*"].map((source) => ({ source, headers: securityHeaders })),
      // 👁️ معاينة تطبيق المناديب بتفتحه في إطار من نفس الموقع بس - the admin's preview frames the rep app, from this site only
      { source: "/rep/:path*", headers: securityHeaders.map((h) => (h.key === "X-Frame-Options" ? { ...h, value: "SAMEORIGIN" } : h)) },
    ];
  },
  // exceljs (كشوف Excel) بيتحمّل من node_modules على السيرفر من غير bundling - loaded from node_modules, not bundled
  experimental: {
    serverComponentsExternalPackages: ["exceljs", "playwright-core", "@sparticuz/chromium"],
    // لوجوهات الكشوف لازم تتشحن مع السيرفر (public مش بيتحط في الـ function) - ship the sheet logos with the server
    outputFileTracingIncludes: {
      "/api/salaries/export": ["./public/brand/**"],
      "/api/salaries/export-daily": ["./public/brand/**"],
      // 🗓️ كروم اللي بيعمل PDF التقارير اليومية - the Chrome that makes the daily reports' PDF
      "/api/factory-wa/run": ["./node_modules/@sparticuz/chromium/**", "./node_modules/playwright-core/**"], // 📲 صورة فاتورة المصنع - the factory invoice's picture
      "/api/daily-reports/run": ["./node_modules/@sparticuz/chromium/**", "./node_modules/playwright-core/**"],
    },
  },
};

export default nextConfig;
