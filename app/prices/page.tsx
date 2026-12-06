// 🛒 "منتجاتنا وأسعارنا": صفحة عامة (من غير دخول، قراية بس) بيفتحها الـ QR اللي على كل فاتورة. منتجات بصورها ومقاساتها
// وأسعارها من قايمة أسعار البيع — مفيش أرصدة ولا تكاليف ولا عملاء ولا أسرار. ثابتة وبتتجدد كل 10 دقايق
// "Our products & prices": a public page (no login, read only) opened by the QR on every receipt. Products with photos,
// sizes and selling-price-list prices — no stock, costs, customers or secrets. Static, refreshed every 10 minutes
import type { Metadata, Viewport } from "next";
import { dashboardConfig } from "@/config/dashboard.config";
import { publicPriceList, type PublicProduct } from "@/lib/rep-sales";

export const revalidate = 600;
const cfg = dashboardConfig.publicPrices;
const COMPANY = dashboardConfig.sales.repApp.companyName;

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
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo-round.png" alt="الصفوة" className="pr-logo-face" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo-round.png" alt="" aria-hidden className="pr-logo-face pr-logo-back" />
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
                {p.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.image} alt={p.name} loading={i < 2 ? "eager" : "lazy"} />
                ) : (
                  <span className="pr-photo-ph">🔥</span>
                )}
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
