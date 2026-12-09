/** @type {import('next').NextConfig} */
const nextConfig = {
  // 🔄 نسخة البيلد (commit) جوه الكود: تطبيق المناديب بيقارنها بالنسخة الشغالة ويحدّث نفسه - the build's version (commit)
  // baked into the client: the rep app compares it with the live one and reloads itself
  env: { NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA || "dev" },
  // 🖼️ صور /prices (WebP صغيرة، اسمها بيتغير لو اتغيرت) بتتكاش سنة في الـ CDN والمتصفح - cached for a year (immutable)
  async headers() {
    return [{ source: "/prices/:file(.+\\.webp)", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] }];
  },
  // exceljs (كشوف Excel) بيتحمّل من node_modules على السيرفر من غير bundling - loaded from node_modules, not bundled
  experimental: {
    serverComponentsExternalPackages: ["exceljs"],
    // لوجوهات الكشوف لازم تتشحن مع السيرفر (public مش بيتحط في الـ function) - ship the sheet logos with the server
    outputFileTracingIncludes: {
      "/api/salaries/export": ["./public/brand/**"],
      "/api/salaries/export-daily": ["./public/brand/**"],
    },
  },
};

export default nextConfig;
