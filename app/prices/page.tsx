// 🛒 "منتجاتنا وأسعارنا": صفحة عامة (من غير دخول، قراية بس) بيفتحها الـ QR اللي على كل فاتورة. منتجات بصورها ومقاساتها
// وأسعارها من قايمة أسعار البيع — مفيش أرصدة ولا تكاليف ولا عملاء ولا أسرار. ثابتة وبتتجدد كل 10 دقايق
// "Our products & prices": a public page (no login, read only) opened by the QR on every receipt. Products with photos,
// sizes and selling-price-list prices — no stock, costs, customers or secrets. Static, refreshed every 10 minutes
import type { Metadata, Viewport } from "next";
import Image from "next/image";
import { dashboardConfig } from "@/config/dashboard.config";
import { publicPriceList, type PublicProduct } from "@/lib/rep-sales";
import { PRICE_IMAGES } from "@/lib/prices-images";
import SackArt from "@/components/prices/SackArt";

// ثابتة من الـ CDN: الأسعار بتتجاب بطلبات ERPNext "no-store" اللي كانت بتخلي الصفحة تتعمل مع كل فتحة، فـ force-static
// + تتجدد كل 10 دقايق - static from the CDN: the ERPNext price requests are "no-store", which made the page render on
// every visit, so force-static + refresh every 10 minutes
export const dynamic = "force-static";
export const revalidate = 600;
const cfg = dashboardConfig.publicPrices;
const COMPANY = dashboardConfig.sales.repApp.companyName;
const SACKS = dashboardConfig.prices.sacks;
const LOGO = PRICE_IMAGES.logo;
// صورة المنتج المتظبطة (WebP صغيرة + blur) من مسار الصورة الأصلية - the optimized image for a product's original path
const imageOf = (path: string | null) => (path ? PRICE_IMAGES[path.split("/").pop()!.replace(/\.\w+$/, "")] ?? null : null);

export const metadata: Metadata = {
  title: `${COMPANY} — منتجاتنا وأسعارنا`,
  description: "أسعار فحم مصنع الصفوة: ربع، نص، كيلو، 2 كيلو، 3 كيلو",
  robots: { index: true, follow: true },
};
export const viewport: Viewport = { themeColor: "#0B0F17", width: "device-width", initialScale: 1 };

const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

async function load(): Promise<PublicProduct[] | null> {
  try {
    return await publicPriceList();
  } catch (e) {
    console.error("[prices] load failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

export default async function PricesPage() {
  const products = await load();
  const wa = cfg.whatsapp ? `https://wa.me/${cfg.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(cfg.whatsappText)}` : null;
  const tel = cfg.phone ? `tel:${cfg.phone.replace(/[^\d+]/g, "")}` : null;
  return (
    <main className="pr-root" dir="rtl">
      <span aria-hidden className="pr-glow pr-glow-a" />
      <span aria-hidden className="pr-glow pr-glow-b" />
      <header className="pr-head">
        <span className="pr-logo-stage">
          <span className="pr-logo">
            {/* اللوجو WebP صغير ومتحمّل من الأول (priority = preload) - a small preloaded WebP logo */}
            <Image src={LOGO.src} width={LOGO.width} height={LOGO.height} alt="الصفوة" priority unoptimized className="pr-logo-face" />
            <Image src={LOGO.src} width={LOGO.width} height={LOGO.height} alt="" aria-hidden unoptimized className="pr-logo-face pr-logo-back" />
          </span>
        </span>
        <h1 className="pr-title">{COMPANY}</h1>
        <p className="pr-sub">🔥 منتجاتنا وأسعارنا</p>
      </header>

      {products === null || products.length === 0 ? (
        <p className="pr-empty">الأسعار بتتحدث دلوقتي — جرب تاني بعد شوية{tel ? " أو كلمنا" : ""}</p>
      ) : (
        <section className="pr-grid">
          {products.map((p, i) => (
            <article key={p.name} className="pr-card" style={{ animationDelay: `${i * 70}ms` }}>
              <div className="pr-photo">
                {(() => {
                  const img = imageOf(p.image);
                  // أول 3 فوق الشاشة = preload؛ الباقي بيتحمل بدري والـ blur مكانه لحد ما يوصل - the first 3 are preloaded
                  return img ? (
                    <Image src={img.src} width={img.width} height={img.height} alt={p.name} priority={i < 3} unoptimized placeholder="blur" blurDataURL={img.blur} sizes="112px" />
                  ) : (
                    <span className="pr-photo-ph">🔥</span>
                  );
                })()}
              </div>
              <div className="pr-info">
                <h2 className="pr-name">{p.name}</h2>
                {p.size && <p className="pr-size">{p.size}</p>}
                <ul className="pr-units">
                  {p.units.map((u) => (
                    <li key={u.label}>
                      <span className="pr-unit">{u.label}</span>
                      <b className="pr-price">
                        <span className="font-numbers">{money(u.rate)}</span> <small>ج.م</small>
                      </b>
                    </li>
                  ))}
                </ul>
              </div>
            </article>
          ))}
        </section>
      )}

      {SACKS.length > 0 && (
        <>
          <h2 className="pr-section">🛍️ شكاير</h2>
          <section className="pr-grid">
            {SACKS.map((sack, i) => (
              <article key={`${sack.name}-${sack.price}`} className="pr-card" style={{ animationDelay: `${(i + 5) * 70}ms` }}>
                <div className="pr-photo pr-photo-art" style={{ background: `radial-gradient(circle at 50% 40%, ${sack.accent}44, ${sack.accent}08 70%)` }}>
                  <SackArt accent={sack.accent} id={`s${i}`} />
                </div>
                <div className="pr-info">
                  <h3 className="pr-name">{sack.name}</h3>
                  {sack.grade && (
                    <p className="pr-grade" style={{ color: sack.accent, borderColor: `${sack.accent}88`, background: `${sack.accent}1f` }}>
                      {sack.grade}
                    </p>
                  )}
                  <ul className="pr-units">
                    <li>
                      <span className="pr-unit">الشكارة</span>
                      <b className="pr-price">
                        <span className="font-numbers">{money(sack.price)}</span> <small>ج.م</small>
                      </b>
                    </li>
                  </ul>
                </div>
              </article>
            ))}
          </section>
        </>
      )}

      <footer className="pr-foot">
        {(wa || tel) && (
          <div className="pr-actions">
            {wa && (
              <a href={wa} target="_blank" rel="noopener noreferrer" className="pr-btn pr-wa">
                💬 اطلب دلوقتي
              </a>
            )}
            {tel && (
              <a href={tel} className="pr-btn pr-call">
                📞 اتصل بينا
              </a>
            )}
          </div>
        )}
        {cfg.address && <p className="pr-address">📍 {cfg.address}</p>}
        <p className="pr-note">الأسعار بتتحدث أول بأول · {COMPANY}</p>
      </footer>
    </main>
  );
}
