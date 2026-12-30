// 🛒 "منتجاتنا وأسعارنا": صفحة عامة (من غير دخول) بيفتحها الـ QR اللي على كل فاتورة. منتجات بصورها ومقاساتها
// وأسعارها من قايمة أسعار البيع — مفيش أرصدة ولا تكاليف ولا عملاء ولا أسرار. ثابتة وبتتجدد كل 10 دقايق
// الطلب من الصفحة (OrderCart) = طلب في Neon بس، مفيش كتابة في ERPNext
// "Our products & prices": a public page (no login; an order from it is a Neon request only, never ERPNext)
// opened by the QR on every receipt. Products with photos,
// sizes and selling-price-list prices — no stock, costs, customers or secrets. Static, refreshed every 10 minutes
import { loadPriceVersions } from "@/lib/control-store";
import type { Metadata, Viewport } from "next";
import Image from "next/image";
import { dashboardConfig } from "@/config/dashboard.config";
import { orderAreas } from "@/lib/order-areas";
import { cardId, cardPrice, erpId, orderProducts, sackId, sackPrices, tierGroupOf, tierGroups } from "@/lib/order-catalog";
import { publicPriceList, type PublicProduct } from "@/lib/rep-sales";
import { isRemoved } from "@/lib/removed-products";
import { PRICE_IMAGES } from "@/lib/prices-images";
import OrderCart, { CardPrice, OrderEntry, PriceLadder, QtyStepper } from "@/components/prices/OrderCart";
import SackArt from "@/components/prices/SackArt";
import VisitCounter from "@/components/prices/VisitCounter";
import ProductPhoto from "@/components/prices/ProductPhoto";

// ثابتة من الـ CDN: الأسعار بتتجاب بطلبات ERPNext "no-store" اللي كانت بتخلي الصفحة تتعمل مع كل فتحة، فـ force-static
// + تتجدد كل 10 دقايق - static from the CDN: the ERPNext price requests are "no-store", which made the page render on
// every visit, so force-static + refresh every 10 minutes
export const dynamic = "force-static";
export const revalidate = 600;
const cfg = dashboardConfig.publicPrices;
const COMPANY = dashboardConfig.sales.repApp.companyName;
const PRODUCTS = dashboardConfig.prices.products;
const BY_CODE = new Map(PRODUCTS.map((p) => [p.itemCode, p]));
const SECTIONS = dashboardConfig.prices.sections;
const PACKAGED = new Map(dashboardConfig.data.stock.packaged.map((p) => [p.name, p.image ?? null]));
const CONTACTS = dashboardConfig.company.contacts;

// لوجو واتساب صغير (SVG) - a small WhatsApp glyph
function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden fill="currentColor">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91A9.85 9.85 0 0 0 12.04 2Zm5.8 14.07c-.24.68-1.42 1.3-1.95 1.35-.5.05-.98.23-3.3-.69-2.79-1.1-4.56-3.95-4.7-4.13-.13-.18-1.12-1.49-1.12-2.85 0-1.35.71-2.02.96-2.29.25-.27.55-.34.73-.34l.52.01c.17 0 .39-.06.61.47.24.56.8 1.93.87 2.07.07.14.12.3.02.48-.09.18-.14.3-.27.46-.14.16-.29.36-.41.48-.14.14-.28.29-.12.56.16.27.71 1.17 1.52 1.9 1.05.93 1.93 1.22 2.2 1.36.27.14.43.11.59-.07.16-.18.68-.79.86-1.07.18-.27.36-.23.61-.14.25.09 1.58.75 1.85.88.27.14.45.2.52.32.07.11.07.66-.17 1.33Z" />
    </svg>
  );
}
const LOGO = PRICE_IMAGES.logo;
// صورة المنتج المتظبطة (WebP صغيرة + blur) من مسار الصورة الأصلية - the optimized image for a product's original path
const imageOf = (path: string | null) => (path ? PRICE_IMAGES[path.split("/").pop()!.replace(/\.\w+$/, "")] ?? null : null);

const TITLE = `${COMPANY} — منتجاتنا وأسعارنا`;
const DESCRIPTION = `أسعار فحم مصنع الصفوة: ${PRODUCTS.map((p) => p.name).join("، ")}`;
// The square logo, so the Twitter card is "summary" (a 1200x630 image would allow "summary_large_image")
const SHARE_IMAGE = { url: "/rep/icon-512.png", width: 512, height: 512, alt: COMPANY };

export const metadata: Metadata = {
  metadataBase: new URL(new URL(cfg.url).origin), // the origin only: a path here would be prepended to the image URL
  title: TITLE,
  description: DESCRIPTION,
  robots: { index: true, follow: true },
  alternates: { canonical: cfg.url },
  openGraph: { type: "website", locale: "ar_EG", url: cfg.url, siteName: COMPANY, title: TITLE, description: DESCRIPTION, images: [SHARE_IMAGE] },
  twitter: { card: "summary", title: TITLE, description: DESCRIPTION, images: [SHARE_IMAGE] },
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
  const [products, areas] = await Promise.all([load(), orderAreas(), loadPriceVersions()]);
  return (
    <main className="pr-root" dir="rtl">
      <OrderCart products={orderProducts(products ?? [])} groups={tierGroups()} areas={areas} contacts={CONTACTS}>
      {/* 📞 أرقامنا فوق وثابتة مع السكرول (call / whatsapp في config) - our numbers on top, staying put while scrolling */}
      {CONTACTS.length > 0 && (
        <nav className="pr-top" aria-label="للتواصل والطلبات">
          {CONTACTS.filter((c) => c.call).map((c) => (
            <a key={c.tel} href={`tel:${c.tel}`} className="pr-chip pr-chip-call" aria-label={`اتصل ${c.display}`}>
              <span aria-hidden>📞</span>
              <span dir="ltr" className="font-numbers">
                {c.display}
              </span>
            </a>
          ))}
          {CONTACTS.filter((c) => c.whatsapp).map((c) => (
            <a
              key={`wa-${c.tel}`}
              href={`https://wa.me/${c.waNumber}?text=${encodeURIComponent(dashboardConfig.company.whatsappText)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="pr-chip pr-chip-wa"
              aria-label={`واتساب ${c.display}`}
            >
              <WhatsAppIcon /> <span>واتساب</span>
            </a>
          ))}
          <OrderEntry />
        </nav>
      )}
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

      {/* الأقسام من config (prices.sections)، كل قسم بعنوانه زي "🛍️ شكاير"، والمنتج كارت: الصورة، الاسم، 📦 الباكت = كام كيس،
          والسعر. القسم اللي withErp بيكمل باللي فاضل من قايمة أسعار ERPNext (3 كيلو) زي ما هو
          The sections from config, each titled like "🛍️ شكاير"; a product card = picture, name, 📦 bags per packet, price.
          A withErp section ends with what's left from the ERPNext price list (3 كيلو) as before */}
      {SECTIONS.map((sec, k) => {
        const cards = sec.itemCodes.map((code) => BY_CODE.get(code)).filter((p): p is (typeof PRODUCTS)[number] => !!p && !isRemoved(p.itemCode));
        const rest = sec.withErp ? products ?? [] : [];
        if (cards.length + rest.length === 0) return null;
        const before = SECTIONS.slice(0, k).reduce((n, x) => n + x.itemCodes.length, 0);
        return (
          <div key={sec.title} className="pr-block">
            <h2 className={`pr-section${sec.note ? " pr-section-noted" : ""}`}>
              {sec.title}
              {sec.note && <span className="pr-section-note"> {sec.note}</span>}
            </h2>
            {tierGroups().filter((g) => cards.some((p) => tierGroupOf(p.itemCode)?.id === g.id)).map((g) => (
              <PriceLadder key={g.id} id={g.id} />
            ))}
            <section className="pr-grid">
              {cards.map((p, j) => {
                const i = before + j;
                const img = imageOf(PACKAGED.get(p.image) ?? null);
                return (
                  <article key={p.itemCode} className="pr-card" style={{ animationDelay: `${i * 70}ms` }}>
                    <div className="pr-photo">
                      {img ? (
                        <Image src={img.src} width={img.width} height={img.height} alt={p.name} priority={i < 3} unoptimized placeholder="blur" blurDataURL={img.blur} sizes="112px" />
                      ) : p.photo ? (
                        <ProductPhoto src={p.photo} alt={p.name} icon={p.icon ?? "🔥"} />
                      ) : (
                        <span className="pr-photo-ph">{p.icon ?? "🔥"}</span>
                      )}
                    </div>
                    <div className="pr-info">
                      <h3 className="pr-name pr-name-big">{p.name}</h3>
                      {/* الشريحة سطر واحد: "📦 الباكت = X كيس"، والكيس اللي لوحده كلامه من config - one line; a single bag's text from config */}
                      <p className="pr-pack">
                        {p.chip ? (
                          <b>{p.chip}</b>
                        ) : p.bags > 0 ? (
                          <b>
                            📦 الباكت = <span className="font-numbers">{p.bags}</span> {p.bags <= 10 ? "أكياس" : "كيس"}
                          </b>
                        ) : (
                          p.bag && <b>🛍️ {p.bag}</b>
                        )}
                      </p>
                      <CardPrice price={cardPrice(p)} group={tierGroupOf(p.itemCode)?.id} />
                      {cardPrice(p) > 0 && <QtyStepper id={cardId(p.itemCode)} name={p.name} />}
                    </div>
                  </article>
                );
              })}
              {rest.map((p, j) => {
                const img = imageOf(p.image);
                return (
                  <article key={p.name} className="pr-card" style={{ animationDelay: `${(before + cards.length + j) * 70}ms` }}>
                    <div className="pr-photo">
                      {img ? (
                        <Image src={img.src} width={img.width} height={img.height} alt={p.name} unoptimized placeholder="blur" blurDataURL={img.blur} sizes="112px" />
                      ) : (
                        <span className="pr-photo-ph">🔥</span>
                      )}
                    </div>
                    <div className="pr-info">
                      <h3 className="pr-name">{p.name}</h3>
                      {p.size && <p className="pr-size">{p.size}</p>}
                      <ul className="pr-units">
                        {p.units.map((u) => (
                          <li key={u.label}>
                            <span className="pr-unit">{u.label}</span>
                            <b className="pr-price">
                              <span className="font-numbers">{money(u.rate)}</span> <small>ج.م</small>
                            </b>
                            <QtyStepper id={erpId(u.label)} name={u.label} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  </article>
                );
              })}
            </section>
          </div>
        );
      })}
      {/* رسالة "بتتحدث" بس لو مفيش ولا منتج ظاهر - the "updating" note only when no product shows at all */}
      {PRODUCTS.length === 0 && !products?.length && <p className="pr-empty">الأسعار بتتحدث دلوقتي — جرب تاني بعد شوية{CONTACTS.length ? " أو كلمنا" : ""}</p>}

      {sackPrices().length > 0 && (
        <div className="pr-block">
          <h2 className="pr-section">🛍️ شكاير</h2>
          <section className="pr-grid">
            {sackPrices().map((sack, i) => (
              <article key={`${sack.name}-${sack.price}`} className="pr-card" style={{ animationDelay: `${(i + PRODUCTS.length + 1) * 70}ms` }}>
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
                      {sack.price > 0 && <QtyStepper id={sackId(sack.name)} name={sack.name} />}
                    </li>
                  </ul>
                </div>
              </article>
            ))}
          </section>
        </div>
      )}

      <footer className="pr-foot">
        {cfg.address && <p className="pr-address">📍 {cfg.address}</p>}
        <p className="pr-note">الأسعار بتتحدث أول بأول · {COMPANY}</p>
      </footer>
      </OrderCart>
      <VisitCounter />
    </main>
  );
}
