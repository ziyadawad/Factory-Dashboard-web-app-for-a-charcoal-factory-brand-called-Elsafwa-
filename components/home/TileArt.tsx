"use client";

// رسومات كروت صفحة البداية: نفس رسومات الداشبورد (الفلوس، الفرن، عربية المندوب، المحفظة وموبايل InstaPay، أكياس
// المنتجات) + رسومات جديدة بنفس الستايل المسطح بتدرجات (الحضور، الصدقات، الموردين، العملاء، الواتساب، ملخص الشهر،
// أبلكيشن المناديب). من غير لوجوهات حقيقية
// The launcher tile art: the dashboard's own drawings (money, kiln, rep van, wallet + InstaPay phone, product packs)
// plus new drawings in the same flat gradient style. No real logos

import { useId } from "react";
import MoneyIllustration from "@/components/MoneyIllustration";
import KilnIllustration from "@/components/KilnIllustration";
import VanIllustration from "@/components/VanIllustration";
import FactoryIllustration from "@/components/FactoryIllustration";
import { BankTransferArt, CashWalletArt } from "@/components/WalletsSection";
import { PlasticRollIcon } from "@/components/SuppliersPage";

// id فريد لكل رسمة (الـ gradients) - a unique id per drawing (for gradients)
const useUid = () => useId().replace(/:/g, "");

// ضل بيضاوي تحت الرسمة - a soft oval shadow under a drawing
const Shadow = ({ cx, cy, rx }: { cx: number; cy: number; rx: number }) => <ellipse cx={cx} cy={cy} rx={rx} ry="4.5" fill="#000" opacity="0.35" />;

// الحضور: كارت موظف + بصمة وعلامة صح - attendance: an employee badge, a fingerprint and a check mark
function AttendanceArt() {
  const id = useUid();
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <defs>
        <linearGradient id={`${id}-c`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFB14A" />
          <stop offset="1" stopColor="#E25D00" />
        </linearGradient>
        <linearGradient id={`${id}-s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1E293B" />
          <stop offset="1" stopColor="#0F172A" />
        </linearGradient>
      </defs>
      <Shadow cx={70} cy={104} rx={46} />
      {/* الشريطة بتلف ورا الرقبة لفوق - the lanyard loops up behind the neck */}
      <path d="M50 0 L64 22 M90 0 L76 22" stroke="#FF7A00" strokeWidth="6" strokeLinecap="round" />
      <path d="M50 0 Q70 10 90 0" stroke="#C2410C" strokeWidth="6" fill="none" strokeLinecap="round" />
      <rect x="62" y="18" width="16" height="10" rx="3" fill="#94A3B8" />
      {/* كارت الموظف بالطول - the vertical employee card */}
      <rect x="40" y="24" width="60" height="78" rx="9" fill={`url(#${id}-s)`} stroke="#FFB14A" strokeOpacity="0.6" strokeWidth="1.5" />
      <path d="M40 33 a9 9 0 0 1 9 -9 h42 a9 9 0 0 1 9 9 v7 h-60 z" fill={`url(#${id}-c)`} />
      <rect x="64" y="28" width="12" height="4" rx="2" fill="#7C2D12" opacity="0.7" />
      <circle cx="70" cy="56" r="10" fill="#FDBA74" />
      <path d="M55 80 a15 12 0 0 1 30 0 z" fill="#FF7A00" />
      <rect x="52" y="86" width="36" height="4.5" rx="2.25" fill="#CBD5E1" />
      <rect x="57" y="94" width="26" height="3.5" rx="1.75" fill="#64748B" />
      {/* البصمة - the fingerprint */}
      <g transform="translate(108 76)">
        <circle r="18" fill="#0B3B2E" stroke="#22C55E" strokeWidth="2" />
        <g fill="none" stroke="#4ADE80" strokeWidth="1.7" strokeLinecap="round">
          <path d="M-8 5 a8 9 0 0 1 16 0" />
          <path d="M-5 8 a5 6 0 0 1 10 0" />
          <path d="M-11 2 a11 12 0 0 1 22 0" />
          <path d="M0 -1 v10" />
        </g>
      </g>
      <g transform="translate(122 56)">
        <circle r="9" fill="#22C55E" />
        <path d="M-4 0 l3 3 l5 -6" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

// المخازن: 3 أكياس من منتجاتنا (الصور الحقيقية) فوق بعض - stock: three of our product packs (the real photos)
function StockArt() {
  return (
    <div className="lt-packs" aria-hidden>
      <img src="/products/half.png" alt="" className="lt-pack lt-pack-side lt-pack-r" draggable={false} />
      <img src="/products/2kg.png" alt="" className="lt-pack lt-pack-side lt-pack-l" draggable={false} />
      <img src="/products/kilo.png" alt="" className="lt-pack lt-pack-main" draggable={false} />
    </div>
  );
}

// الخزن والمحافظ: محفظة الفلوس + موبايل InstaPay (نفس رسومات صفحة المحافظ) - wallets: the cash wallet + InstaPay phone
function WalletsArt() {
  return (
    <svg viewBox="0 0 120 80" aria-hidden>
      <Shadow cx={60} cy={75} rx={44} />
      <g transform="translate(10 4)">
        <BankTransferArt size={66} />
      </g>
      <g transform="translate(46 10)">
        <CashWalletArt size={66} />
      </g>
    </svg>
  );
}

// الصدقات: إيدين شايلين قلب وعملة دهب نازلة - charity: two hands holding a heart, a gold coin dropping in
function CharityArt() {
  const id = useUid();
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <defs>
        <radialGradient id={`${id}-h`} cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#FDA4CF" />
          <stop offset="0.5" stopColor="#EC4899" />
          <stop offset="1" stopColor="#9D174D" />
        </radialGradient>
        <radialGradient id={`${id}-g`} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#FEF3C7" />
          <stop offset="0.45" stopColor="#FBBF24" />
          <stop offset="1" stopColor="#B45309" />
        </radialGradient>
      </defs>
      <Shadow cx={70} cy={104} rx={50} />
      {/* العملة - the coin */}
      <g transform="translate(70 18)">
        <circle r="12" fill={`url(#${id}-g)`} stroke="#92400E" strokeWidth="1.2" />
        <circle r="8" fill="none" stroke="#FDE68A" strokeOpacity="0.8" />
        <text y="4" textAnchor="middle" fontSize="11" fontWeight={800} fill="#92400E">£</text>
      </g>
      {/* القلب - the heart */}
      <path d="M70 80 C40 62 38 40 54 36 C62 34 68 40 70 45 C72 40 78 34 86 36 C102 40 100 62 70 80 Z" fill={`url(#${id}-h)`} stroke="#FBCFE8" strokeOpacity="0.5" />
      <path d="M56 44 q4 -4 9 -1" stroke="#FCE7F3" strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.8" />
      {/* الإيدين - the hands */}
      <path d="M14 76 C26 70 40 72 52 84 L66 92 C70 95 68 100 63 99 L44 96 C34 100 22 100 12 96 Z" fill="#F2B48A" />
      <path d="M126 76 C114 70 100 72 88 84 L74 92 C70 95 72 100 77 99 L96 96 C106 100 118 100 128 96 Z" fill="#E59E72" />
      <path d="M4 92 h18 v10 h-18 z M118 92 h18 v10 h-18 z" fill="#BE185D" />
    </svg>
  );
}

// الموردين: كومة خشب + رول البلاستيك (نفس أيقونة صفحة الموردين) - suppliers: a log pile + the plastic roll icon
function SuppliersArt({ roll = true }: { roll?: boolean }) {
  const id = useUid();
  const Log = ({ x, y }: { x: number; y: number }) => (
    <g>
      <rect x={x} y={y - 10} width="58" height="20" rx="3" fill={`url(#${id}-b)`} />
      <ellipse cx={x + 58} cy={y} rx="7" ry="10" fill="#E8B47A" stroke="#8B5A2B" strokeWidth="1.4" />
      <ellipse cx={x + 58} cy={y} rx="3.5" ry="5" fill="none" stroke="#B7793F" strokeWidth="1.2" />
      <path d={`M${x + 8} ${y - 4} h26 M${x + 14} ${y + 4} h30`} stroke="#5B3A1E" strokeWidth="1.4" strokeLinecap="round" opacity="0.6" />
    </g>
  );
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <defs>
        <linearGradient id={`${id}-b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#B7793F" />
          <stop offset="1" stopColor="#6B4423" />
        </linearGradient>
      </defs>
      <Shadow cx={66} cy={102} rx={56} />
      <Log x={8} y={88} />
      <Log x={40} y={88} />
      <Log x={24} y={68} />
      <Log x={36} y={48} />
      {roll && (
        <g transform="translate(92 52) scale(1.45)">
          <PlasticRollIcon size={32} />
        </g>
      )}
    </svg>
  );
}

// العملاء: محل بتندة مقلمة وعميل قدامه - customers: a shop with a striped awning and a customer in front
function CustomersArt() {
  const id = useUid();
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <defs>
        <linearGradient id={`${id}-w`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#334155" />
          <stop offset="1" stopColor="#1E293B" />
        </linearGradient>
      </defs>
      <Shadow cx={70} cy={104} rx={56} />
      <rect x="18" y="34" width="104" height="68" rx="4" fill={`url(#${id}-w)`} />
      <rect x="14" y="8" width="112" height="16" rx="4" fill="#0F766E" />
      <text x="70" y="20" textAnchor="middle" fontSize="10" fontWeight={800} fill="#CCFBF1">بقالة</text>
      {/* التندة - the awning */}
      {Array.from({ length: 8 }, (_, i) => (
        <path key={i} d={`M${14 + i * 14} 24 h14 v12 a7 7 0 0 1 -14 0 z`} fill={i % 2 ? "#F0FDFA" : "#14B8A6"} />
      ))}
      {/* الفترينة - the shop window */}
      <rect x="26" y="50" width="48" height="34" rx="3" fill="#0B3B44" stroke="#5EEAD4" strokeOpacity="0.5" />
      <rect x="31" y="66" width="10" height="18" fill="#FF7A00" />
      <rect x="44" y="70" width="9" height="14" fill="#FACC15" />
      <rect x="56" y="62" width="12" height="22" fill="#22C55E" />
      <rect x="84" y="52" width="26" height="50" rx="2" fill="#0F172A" stroke="#5EEAD4" strokeOpacity="0.4" />
      <circle cx="105" cy="78" r="1.8" fill="#FACC15" />
      {/* العميل - the customer */}
      <circle cx="94" cy="70" r="8" fill="#FDBA74" />
      <path d="M80 102 a14 18 0 0 1 28 0 z" fill="#14B8A6" />
    </svg>
  );
}

// 💬 الواتساب: فقاعة شات خضرا كبيرة بسُمك، قدامها موبايل وفقاعات رسايل صغيرة (رسمة أصلية، من غير اللوجو)
// WhatsApp: a big green chat bubble with depth, a phone in front and small message bubbles (an original drawing, no logo)
function WhatsAppArt() {
  const id = useUid();
  const bubble = "M58 8 C88 8 109 25 109 48 C109 71 88 88 58 88 C52 88 46 87.3 41 86 C35 92 26 96 15 96 C21 90 23 84 22.5 77 C12.5 70 7 60 7 48 C7 25 28 8 58 8 Z";
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <defs>
        <radialGradient id={`${id}-b`} cx="36%" cy="24%" r="85%">
          <stop offset="0" stopColor="#A7F3C4" />
          <stop offset="0.4" stopColor="#2FD36F" />
          <stop offset="1" stopColor="#0E7A3B" />
        </radialGradient>
        <radialGradient id={`${id}-l`} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#4ADE80" stopOpacity="0.5" />
          <stop offset="1" stopColor="#4ADE80" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-p`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#64748B" />
          <stop offset="0.5" stopColor="#1E293B" />
          <stop offset="1" stopColor="#0B1220" />
        </linearGradient>
        <linearGradient id={`${id}-s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0F5138" />
          <stop offset="1" stopColor="#06251A" />
        </linearGradient>
        <linearGradient id={`${id}-w`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#CBE9D8" />
        </linearGradient>
      </defs>
      {/* النور الأخضر - the green glow */}
      <ellipse cx="68" cy="54" rx="72" ry="56" fill={`url(#${id}-l)`} />
      <Shadow cx={72} cy={105} rx={52} />
      {/* الفقاعة بسُمك ولمعة - the bubble, with depth and a shine */}
      <path d={bubble} transform="translate(2.5 5)" fill="#064E27" />
      <path d={bubble} fill={`url(#${id}-b)`} stroke="#D1FAE5" strokeOpacity="0.6" strokeWidth="1.4" />
      <path d="M22 36 C28 23 41 16 57 15.5" fill="none" stroke="#fff" strokeOpacity="0.65" strokeWidth="4.5" strokeLinecap="round" />
      {/* فقاعات الرسايل الصغيرة - the small message bubbles */}
      <path d="M26 35 h32 a7 7 0 0 1 7 7 v2 a7 7 0 0 1 -7 7 h-25 l-7 6 v-6 a7 7 0 0 1 -7 -7 v-2 a7 7 0 0 1 7 -7 z" transform="translate(1.5 2.5)" fill="#065F32" opacity="0.6" />
      <path d="M26 35 h32 a7 7 0 0 1 7 7 v2 a7 7 0 0 1 -7 7 h-25 l-7 6 v-6 a7 7 0 0 1 -7 -7 v-2 a7 7 0 0 1 7 -7 z" fill={`url(#${id}-w)`} />
      {[31, 42, 53].map((x) => (
        <circle key={x} cx={x} cy="43" r="2.9" fill="#15803D" />
      ))}
      <rect x="36" y="62" width="30" height="13" rx="6.5" fill="#064E27" opacity="0.55" />
      <rect x="35" y="60" width="30" height="13" rx="6.5" fill="#DCFCE7" />
      <path d="M42 66.5 h15" stroke="#16A34A" strokeWidth="3" strokeLinecap="round" />
      {/* الموبايل - the phone */}
      <g transform="rotate(9 98 66)">
        <rect x="80" y="31" width="42" height="74" rx="9" fill="#020617" />
        <rect x="77" y="28" width="42" height="74" rx="9" fill={`url(#${id}-p)`} stroke="#A7F3D0" strokeOpacity="0.75" strokeWidth="1.3" />
        <rect x="81" y="36" width="34" height="58" rx="4" fill={`url(#${id}-s)`} />
        <rect x="92" y="31.2" width="12" height="2.2" rx="1.1" fill="#94A3B8" />
        <rect x="84" y="41" width="20" height="8" rx="4" fill="#E2F5EA" />
        <rect x="92" y="53" width="20" height="8" rx="4" fill="#34D373" />
        <rect x="84" y="65" width="15" height="8" rx="4" fill="#E2F5EA" />
        <rect x="96" y="77" width="16" height="8" rx="4" fill="#34D373" />
        <path d="M83 38 L98 38 L84 62 Z" fill="#fff" opacity="0.1" />
        <rect x="92" y="97" width="12" height="2" rx="1" fill="#64748B" />
      </g>
      {/* رسالة جديدة طايرة - a new message popping out */}
      <path d="M108 8 h18 a7 7 0 0 1 7 7 v5 a7 7 0 0 1 -7 7 h-9 l-7 6 v-6 h-2 a7 7 0 0 1 -7 -7 v-5 a7 7 0 0 1 7 -7 z" transform="translate(1.5 3)" fill="#052E16" opacity="0.7" />
      <path d="M108 8 h18 a7 7 0 0 1 7 7 v5 a7 7 0 0 1 -7 7 h-9 l-7 6 v-6 h-2 a7 7 0 0 1 -7 -7 v-5 a7 7 0 0 1 7 -7 z" fill={`url(#${id}-w)`} />
      <path d="M108 14.5 h18 M108 20.5 h11" stroke="#22C55E" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}

// ملخص الشهر: نتيجة حيطة وعواميد إنتاج - month summary: a wall calendar with production bars
function MonthArt() {
  const id = useUid();
  const bars = [26, 40, 32, 52, 44, 60];
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <defs>
        <linearGradient id={`${id}-b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#C4B5FD" />
          <stop offset="1" stopColor="#7C3AED" />
        </linearGradient>
        <linearGradient id={`${id}-o`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFC107" />
          <stop offset="1" stopColor="#FF7A00" />
        </linearGradient>
      </defs>
      <Shadow cx={70} cy={104} rx={56} />
      <rect x="14" y="14" width="112" height="88" rx="10" fill="#1E1B4B" stroke="#A78BFA" strokeOpacity="0.6" strokeWidth="1.5" />
      <rect x="14" y="14" width="112" height="20" rx="10" fill="#7C3AED" />
      <rect x="14" y="26" width="112" height="8" fill="#7C3AED" />
      <rect x="34" y="6" width="6" height="16" rx="3" fill="#CBD5E1" />
      <rect x="100" y="6" width="6" height="16" rx="3" fill="#CBD5E1" />
      <path d="M24 94 H116" stroke="#4C1D95" strokeWidth="1.5" />
      {bars.map((h, i) => (
        <rect key={i} x={28 + i * 15} y={94 - h} width="10" height={h} rx="2.5" fill={i === bars.length - 1 ? `url(#${id}-o)` : `url(#${id}-b)`} />
      ))}
      <path d="M33 66 L48 54 L63 60 L78 42 L93 48 L108 32" fill="none" stroke="#FDE68A" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="108" cy="32" r="3.5" fill="#FDE68A" />
    </svg>
  );
}

// أبلكيشن المناديب: موبايل عليه فاتورة وعلامة صح - the rep app: a phone showing an invoice with a check
function RepAppArt() {
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <Shadow cx={70} cy={104} rx={44} />
      <rect x="44" y="4" width="52" height="98" rx="10" fill="#083344" stroke="#22D3EE" strokeOpacity="0.8" strokeWidth="1.5" />
      <rect x="49" y="14" width="42" height="78" rx="4" fill="#0E7490" />
      <rect x="64" y="8" width="12" height="2.4" rx="1.2" fill="#67E8F9" opacity="0.8" />
      {/* الفاتورة - the invoice */}
      <path d="M55 22 h30 v54 l-5 -3 -5 3 -5 -3 -5 3 -5 -3 -5 3 z" fill="#F8FAFC" />
      <rect x="59" y="28" width="16" height="4" rx="2" fill="#0E7490" />
      <path d="M59 40 h22 M59 47 h18 M59 54 h22 M59 61 h14" stroke="#94A3B8" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="96" cy="78" r="14" fill="#22C55E" stroke="#DCFCE7" strokeWidth="2" />
      <path d="M89 78 l5 5 l9 -10" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      {/* سهم الإرسال - the send arrow */}
      <g transform="translate(28 66)">
        <circle r="12" fill="#FF7A00" />
        <path d="M-5 0 h9 M1 -4 l4 4 -4 4" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

// مفتاح ربط صغير (شارة صيانة) - a small wrench badge (maintenance)
function WrenchBadge({ x, y, r = 17 }: { x: number; y: number; r?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={r} fill="#F59E0B" stroke="#FEF3C7" strokeWidth="2" />
      <g transform={`rotate(-45) scale(${r / 17})`}>
        <rect x="-2.6" y="-4" width="5.2" height="15" rx="2.2" fill="#1F2937" />
        <path d="M-7 -6 a7.5 7.5 0 1 0 14 0 l-3.5 0 l0 3 l-7 0 l0 -3 z" fill="#1F2937" />
      </g>
    </g>
  );
}

// خشب مستهلك: كومة خشب والنار طالعة منها - wood used: a log pile with flames rising from it
function FireLogsArt() {
  const id = useUid();
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <defs>
        <radialGradient id={`${id}-f`} cx="50%" cy="85%" r="75%">
          <stop offset="0%" stopColor="#FFE08A" />
          <stop offset="45%" stopColor="#FF8A00" />
          <stop offset="100%" stopColor="#D61F1F" />
        </radialGradient>
        <linearGradient id={`${id}-b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#B7793F" />
          <stop offset="1" stopColor="#5B3A1E" />
        </linearGradient>
      </defs>
      <ellipse cx="70" cy="104" rx="52" ry="4.5" fill="#000" opacity="0.35" />
      <path className="lt-flame" d="M70 8 C84 30 98 40 92 62 C88 76 78 82 70 82 C58 82 46 74 46 60 C46 46 58 42 58 28 C64 36 66 40 66 46 C72 36 72 22 70 8 Z" fill={`url(#${id}-f)`} />
      <path d="M70 46 C76 56 80 62 76 72 C73 78 67 78 64 74 C60 68 64 60 70 46 Z" fill="#FFF3C4" opacity="0.9" />
      <g transform="rotate(-14 70 90)">
        <rect x="22" y="80" width="96" height="16" rx="8" fill={`url(#${id}-b)`} />
        <ellipse cx="118" cy="88" rx="6" ry="8" fill="#E8B47A" stroke="#8B5A2B" />
      </g>
      <g transform="rotate(14 70 90)">
        <rect x="22" y="80" width="96" height="16" rx="8" fill={`url(#${id}-b)`} />
        <ellipse cx="22" cy="88" rx="6" ry="8" fill="#E8B47A" stroke="#8B5A2B" />
      </g>
    </svg>
  );
}

// فحم طالع من الأفران: كومة فحم سودا بحواف بتولّع برتقالي - charcoal out of the kilns: a black lump pile with glowing edges
function CharcoalArt() {
  const id = useUid();
  const lumps: [string, number][] = [
    ["M18 96 L26 74 L48 70 L56 88 L46 100 Z", 0],
    ["M50 100 L56 80 L78 74 L92 86 L86 102 Z", 1],
    ["M86 102 L92 82 L112 78 L124 92 L116 104 Z", 0],
    ["M34 74 L44 52 L66 50 L74 70 L56 80 Z", 1],
    ["M68 72 L80 50 L102 52 L108 74 L90 82 Z", 0],
    ["M54 50 L64 28 L84 30 L88 50 L70 56 Z", 1],
  ];
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <defs>
        <linearGradient id={`${id}-a`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4B5563" />
          <stop offset="0.55" stopColor="#1F2937" />
          <stop offset="1" stopColor="#0B0F17" />
        </linearGradient>
        <linearGradient id={`${id}-b`} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#374151" />
          <stop offset="1" stopColor="#111827" />
        </linearGradient>
      </defs>
      <ellipse cx="70" cy="104" rx="56" ry="4.5" fill="#000" opacity="0.35" />
      {lumps.map(([d, k], i) => (
        <path key={i} d={d} fill={`url(#${id}-${k ? "b" : "a"})`} stroke="#FF8A00" strokeOpacity={0.55} strokeWidth="1.6" strokeLinejoin="round" />
      ))}
      <path d="M58 46 L66 34 M76 66 L86 58 M40 86 L48 78 M98 90 L108 86" stroke="#FFB020" strokeWidth="2" strokeLinecap="round" opacity="0.8" />
    </svg>
  );
}

// صيانة عربيات: عربية المندوب + مفتاح - vehicle maintenance: the rep van + a wrench
function VehicleArt() {
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <g transform="translate(14 0)">
        <VanIllustration number="" color="#2F80ED" width={104} />
      </g>
      <WrenchBadge x={116} y={84} />
    </svg>
  );
}

// صيانة مصنع: المصنع + مفتاح - factory maintenance: the factory + a wrench
function FactoryArt() {
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <svg x="6" y="4" width="118" height="94" viewBox="0 0 100 80">
        <FactoryIllustration color="#F59E0B" />
      </svg>
      <WrenchBadge x={118} y={84} />
    </svg>
  );
}

// رواتب: ظرف مرتب طالع منه فلوس - salaries: a pay envelope with notes sticking out
function SalaryArt() {
  const id = useUid();
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <defs>
        <linearGradient id={`${id}-n`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4ADE80" />
          <stop offset="1" stopColor="#15803D" />
        </linearGradient>
        <linearGradient id={`${id}-e`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FDE68A" />
          <stop offset="1" stopColor="#D97706" />
        </linearGradient>
      </defs>
      <ellipse cx="70" cy="104" rx="52" ry="4.5" fill="#000" opacity="0.35" />
      <rect x="34" y="14" width="62" height="34" rx="5" fill={`url(#${id}-n)`} transform="rotate(-10 65 31)" />
      <rect x="44" y="10" width="62" height="34" rx="5" fill={`url(#${id}-n)`} stroke="#0F5132" transform="rotate(6 75 27)" />
      <circle cx="75" cy="28" r="8" fill="#DCFCE7" opacity="0.5" />
      <rect x="20" y="40" width="100" height="60" rx="8" fill={`url(#${id}-e)`} />
      <path d="M20 46 L70 76 L120 46" fill="none" stroke="#92400E" strokeWidth="2.5" strokeLinejoin="round" />
      <rect x="54" y="80" width="32" height="12" rx="6" fill="#92400E" opacity="0.85" />
      <text x="70" y="89.5" textAnchor="middle" fontSize="9" fontWeight={800} fill="#FEF3C7">مرتب</text>
    </svg>
  );
}

// مصروفات: فاتورة طويلة وسهم أحمر نازل - expenses: a long receipt with a red arrow going down
function ExpensesArt() {
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <ellipse cx="70" cy="104" rx="46" ry="4.5" fill="#000" opacity="0.35" />
      <path d="M34 6 h62 v90 l-7.75 -5 -7.75 5 -7.75 -5 -7.75 5 -7.75 -5 -7.75 5 -7.75 -5 -7.75 5 z" fill="#F8FAFC" />
      <rect x="42" y="16" width="30" height="6" rx="3" fill="#EF4444" />
      <path d="M42 34 h46 M42 44 h38 M42 54 h46 M42 64 h30" stroke="#94A3B8" strokeWidth="3" strokeLinecap="round" />
      <path d="M42 78 h46" stroke="#0F172A" strokeWidth="3.5" strokeLinecap="round" />
      <g transform="translate(108 66)">
        <circle r="18" fill="#EF4444" stroke="#FEE2E2" strokeWidth="2" />
        <path d="M0 -9 v16 M-7 1 l7 7 7 -7" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

// شكاير منتجة: 3 شكاير فحم منسوجة بحزام برتقاني ونجمة "جديد" - sacks produced: 3 woven charcoal sacks with an orange band
function SacksArt() {
  const id = useUid();
  const sack = (x: number, y: number, s: number, back = false) => (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-20 0 Q-23 -22 -13 -30 L-6 -37 L6 -37 L13 -30 Q23 -22 20 0 Q0 5 -20 0 Z" fill={`url(#${id}-${back ? "b" : "s"})`} />
      <path d="M-6 -37 L6 -37 L4.5 -42 Q0 -44 -4.5 -42 Z" fill="#8A8273" />
      <path d="M-5 -37 Q0 -34 5 -37" stroke="#6B6457" strokeWidth="1.4" fill="none" />
      <rect x="-21.5" y="-20" width="43" height="8" rx="1.5" fill="#FF7A00" opacity={back ? 0.7 : 0.95} />
      <path d="M-14 -27 L14 -27 M-17 -6 L17 -6" stroke="#B9B2A3" strokeWidth="0.8" opacity="0.7" />
    </g>
  );
  // الإطار مقصوص على الشكاير نفسها (كانت في تلت الرسمة اللي تحت بس) فبتبان قد الرسومات التانية ~1.6 مرة
  // The frame is cropped to the sacks themselves (they filled only the lower part), so they show ~1.6x, like the other drawings
  return (
    <svg viewBox="14 40 112 70" aria-hidden>
      <defs>
        <linearGradient id={`${id}-s`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#D9D2C2" />
          <stop offset="0.5" stopColor="#F4EFE3" />
          <stop offset="1" stopColor="#C9C1B0" />
        </linearGradient>
        <linearGradient id={`${id}-b`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#B9B2A3" />
          <stop offset="1" stopColor="#D6CFBF" />
        </linearGradient>
      </defs>
      <ellipse cx="70" cy="104" rx="54" ry="4.5" fill="#000" opacity="0.35" />
      {sack(44, 96, 1.05, true)}
      {sack(96, 96, 1.05, true)}
      {sack(70, 102, 1.3)}
      <g transform="translate(113 52) scale(0.85)">
        <circle r="13" fill="#10B981" stroke="#D1FAE5" strokeWidth="2" />
        <path d="M-6 0 l4 4.5 l8 -9" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

// المدينون المتنوعون: كشف حساب عليه شخص ومبلغ، وعملات دهب وسهم راجع - sundry debtors: a ledger sheet with a person and
// an amount due, gold coins and a returning arrow
function DebtorsArt() {
  const id = useUid();
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <defs>
        <linearGradient id={`${id}-p`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#CBD5E1" />
        </linearGradient>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FDE68A" />
          <stop offset="1" stopColor="#CA8A04" />
        </linearGradient>
        <linearGradient id={`${id}-a`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FACC15" />
          <stop offset="1" stopColor="#B45309" />
        </linearGradient>
      </defs>
      <ellipse cx="70" cy="104" rx="54" ry="4.5" fill="#000" opacity="0.35" />
      <g transform="rotate(-6 56 54)">
        <rect x="22" y="10" width="66" height="86" rx="7" fill={`url(#${id}-p)`} />
        <rect x="40" y="5" width="30" height="11" rx="4" fill="#64748B" />
        <circle cx="40" cy="34" r="9" fill="#94A3B8" />
        <path d="M27 54 q13 -16 26 0 z" fill="#94A3B8" />
        <path d="M58 30 h22 M58 39 h16" stroke="#94A3B8" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M30 66 h50 M30 75 h40" stroke="#CBD5E1" strokeWidth="3.5" strokeLinecap="round" />
        <rect x="30" y="81" width="38" height="9" rx="4.5" fill="#EAB308" />
      </g>
      <g>
        <ellipse cx="104" cy="94" rx="20" ry="6" fill="#A16207" />
        <rect x="84" y="84" width="40" height="10" fill="#CA8A04" />
        <ellipse cx="104" cy="84" rx="20" ry="6" fill={`url(#${id}-g)`} />
        <ellipse cx="104" cy="80" rx="20" ry="6" fill="#A16207" />
        <rect x="84" y="70" width="40" height="10" fill="#CA8A04" />
        <ellipse cx="104" cy="70" rx="20" ry="6" fill={`url(#${id}-g)`} />
        <text x="104" y="73" textAnchor="middle" fontSize="8.5" fontWeight={900} fill="#854D0E">ج.م</text>
      </g>
      <path d="M118 52 A26 26 0 0 0 86 30" fill="none" stroke={`url(#${id}-a)`} strokeWidth="6" strokeLinecap="round" />
      <path d="M92 22 L82 30 L93 37 z" fill="#FACC15" />
    </svg>
  );
}

// الرسمة حسب id الكارت (أو art في الكونفج) - the drawing for a tile id (or its config `art`)
// 🛡️ سجل العمليات (الأدمن): ورقة سجل بسطور وفوقها درع - the operations log (admin): a log sheet with a shield over it
function AuditArt() {
  const id = useUid();
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <defs>
        <linearGradient id={`${id}-s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FCD34D" />
          <stop offset="1" stopColor="#D97706" />
        </linearGradient>
      </defs>
      <Shadow cx={70} cy={102} rx={48} />
      <rect x="22" y="10" width="70" height="88" rx="8" fill="#E2E8F0" />
      <rect x="22" y="10" width="70" height="16" rx="8" fill="#64748B" />
      {[36, 50, 64, 78].map((y, i) => (
        <g key={y}>
          <circle cx="33" cy={y} r="3.5" fill={i === 2 ? "#EF4444" : "#22C55E"} />
          <rect x="41" y={y - 3} width={i % 2 ? 34 : 42} height="6" rx="3" fill="#94A3B8" />
        </g>
      ))}
      <g transform="translate(76 40)">
        <path d="M26 0 L50 9 V30 C50 46 39 56 26 62 C13 56 2 46 2 30 V9 Z" fill={`url(#${id}-s)`} stroke="#92400E" strokeWidth="2" />
        <path d="M15 31 L23 39 L38 22" fill="none" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

// ⚙️ إدارة المصنع: لوحة تحكم بسلايدرز ولمبات، وقدامها ترسين دهب - the control page: a panel with sliders and lamps, two gold gears in front
const GEAR_BIG = "M19.2 -3.3 L24.9 -2.7 L24.9 2.7 L19.2 3.3 L17.5 8.6 L21.7 12.5 L18.5 16.8 L13.6 14.0 L9.1 17.3 L10.2 22.8 L5.1 24.5 L2.8 19.3 L-2.8 19.3 L-5.1 24.5 L-10.2 22.8 L-9.1 17.3 L-13.6 14.0 L-18.5 16.8 L-21.7 12.5 L-17.5 8.6 L-19.2 3.3 L-24.9 2.7 L-24.9 -2.7 L-19.2 -3.3 L-17.5 -8.6 L-21.7 -12.5 L-18.5 -16.8 L-13.6 -14.0 L-9.1 -17.3 L-10.2 -22.8 L-5.1 -24.5 L-2.8 -19.3 L2.8 -19.3 L5.1 -24.5 L10.2 -22.8 L9.1 -17.3 L13.6 -14.0 L18.5 -16.8 L21.7 -12.5 L17.5 -8.6 Z";
const GEAR_SMALL = "M10.8 -2.3 L14.9 -2.0 L14.9 2.0 L10.8 2.3 L9.2 6.0 L11.9 9.1 L9.1 11.9 L6.0 9.2 L2.3 10.8 L2.0 14.9 L-2.0 14.9 L-2.3 10.8 L-6.0 9.2 L-9.1 11.9 L-11.9 9.1 L-9.2 6.0 L-10.8 2.3 L-14.9 2.0 L-14.9 -2.0 L-10.8 -2.3 L-9.2 -6.0 L-11.9 -9.1 L-9.1 -11.9 L-6.0 -9.2 L-2.3 -10.8 L-2.0 -14.9 L2.0 -14.9 L2.3 -10.8 L6.0 -9.2 L9.1 -11.9 L11.9 -9.1 L9.2 -6.0 Z";
function ControlArt() {
  const id = useUid();
  const Gear = ({ d, x, y, r, turn = 0 }: { d: string; x: number; y: number; r: number; turn?: number }) => (
    <g transform={`translate(${x} ${y})`}>
      <path d={d} transform={`translate(2.5 3.5) rotate(${turn})`} fill="#7C2D12" stroke="#7C2D12" strokeWidth="2" strokeLinejoin="round" />
      <path d={d} transform={`rotate(${turn})`} fill={`url(#${id}-g)`} stroke="#FDE68A" strokeOpacity="0.7" strokeWidth="1.2" strokeLinejoin="round" />
      <circle r={r} fill="none" stroke="#92400E" strokeOpacity="0.45" strokeWidth="2.4" />
      <circle r={r * 0.62} fill="#7C2D12" />
      <circle cx="-0.8" cy="-1" r={r * 0.46} fill="#1E293B" />
    </g>
  );
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <defs>
        <linearGradient id={`${id}-p`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="#475569" />
          <stop offset="1" stopColor="#1E293B" />
        </linearGradient>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="0.7" y2="1">
          <stop offset="0" stopColor="#FEF08A" />
          <stop offset="0.45" stopColor="#FBBF24" />
          <stop offset="1" stopColor="#EA580C" />
        </linearGradient>
        <radialGradient id={`${id}-k`} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#FFEDD5" />
          <stop offset="0.5" stopColor="#FB923C" />
          <stop offset="1" stopColor="#C2410C" />
        </radialGradient>
      </defs>
      <Shadow cx={70} cy={104} rx={54} />
      {/* اللوحة بسُمك - the panel, with depth */}
      <rect x="14" y="15" width="92" height="86" rx="12" fill="#0B1220" />
      <rect x="14" y="9" width="92" height="86" rx="12" fill={`url(#${id}-p)`} stroke="#FDBA74" strokeOpacity="0.65" strokeWidth="1.5" />
      <path d="M26 11.5 h68" stroke="#fff" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" />
      {["#22C55E", "#FBBF24", "#EF4444"].map((c, i) => (
        <g key={c}>
          <circle cx={27 + i * 12} cy="22" r="4" fill={c} />
          <circle cx={25.8 + i * 12} cy="20.8" r="1.3" fill="#fff" opacity="0.8" />
        </g>
      ))}
      <rect x="66" y="17" width="30" height="10" rx="4" fill="#0F172A" />
      <path d="M70 23 l5 -3 l5 4 l5 -5 l7 3" fill="none" stroke="#4ADE80" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      {/* السلايدرز - the sliders */}
      {[64, 46, 72].map((y, i) => (
        <g key={i} transform={`translate(${29 + i * 17} 0)`}>
          <rect x="-3" y="36" width="6" height="50" rx="3" fill="#0F172A" />
          <rect x="-3" y={y} width="6" height={86 - y} rx="3" fill="#F97316" />
          <rect x="-7.5" y={y - 3} width="15" height="11" rx="4" fill="#7C2D12" />
          <rect x="-7.5" y={y - 5.5} width="15" height="11" rx="4" fill={`url(#${id}-k)`} />
        </g>
      ))}
      <Gear d={GEAR_SMALL} x={121} y={39} r={7.5} turn={12} />
      <Gear d={GEAR_BIG} x={104} y={74} r={13} />
    </svg>
  );
}

// 🧾 البيع: شيكارة فحم وباكت قدام فاتورة عليها ✓ - the sell tile: a charcoal sack and a packet in front of an invoice with a check
function SellArt() {
  const id = useUid();
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <defs>
        <linearGradient id={`${id}-p`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#FBCFD8" />
        </linearGradient>
        <linearGradient id={`${id}-s`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#6EE7B7" />
          <stop offset="0.45" stopColor="#10B981" />
          <stop offset="1" stopColor="#065F46" />
        </linearGradient>
        <linearGradient id={`${id}-b`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#FFC58A" />
          <stop offset="0.45" stopColor="#FF7A00" />
          <stop offset="1" stopColor="#B34700" />
        </linearGradient>
        <radialGradient id={`${id}-c`} cx="35%" cy="28%" r="80%">
          <stop offset="0" stopColor="#FDA4AF" />
          <stop offset="0.5" stopColor="#F43F5E" />
          <stop offset="1" stopColor="#9F1239" />
        </radialGradient>
        <radialGradient id={`${id}-l`} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#FB7185" stopOpacity="0.45" />
          <stop offset="1" stopColor="#FB7185" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="70" cy="54" rx="72" ry="54" fill={`url(#${id}-l)`} />
      <Shadow cx={70} cy={104} rx={56} />
      {/* الفاتورة - the invoice */}
      <path d="M44 6 h54 v84 l-6.75 -5 -6.75 5 -6.75 -5 -6.75 5 -6.75 -5 -6.75 5 -6.75 -5 -6.75 5 z" transform="translate(3 4)" fill="#4C0519" opacity="0.75" />
      <path d="M44 6 h54 v84 l-6.75 -5 -6.75 5 -6.75 -5 -6.75 5 -6.75 -5 -6.75 5 -6.75 -5 -6.75 5 z" fill={`url(#${id}-p)`} />
      <rect x="56" y="13" width="30" height="7" rx="3.5" fill="#F43F5E" />
      <path d="M52 29 h22 M52 38 h18 M52 47 h21" stroke="#94A3B8" strokeWidth="3" strokeLinecap="round" />
      <path d="M81 29 h10 M81 38 h10 M81 47 h10" stroke="#475569" strokeWidth="3" strokeLinecap="round" />
      {/* الشيكارة - the sack */}
      <path d="M12 52 C20 47 38 47 46 52 L50 96 C40 102 18 102 8 96 Z" transform="translate(2.5 3)" fill="#022C22" opacity="0.7" />
      <path d="M12 52 C20 47 38 47 46 52 L50 96 C40 102 18 102 8 96 Z" fill={`url(#${id}-s)`} />
      <path d="M14 52 C18 43 23 45 25 40 L33 40 C35 45 40 43 44 52 C36 56 22 56 14 52 Z" fill="#34D399" />
      <path d="M20 49 h18" stroke="#FDE68A" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M16 60 C15 72 14 82 14 92" fill="none" stroke="#fff" strokeOpacity="0.4" strokeWidth="4" strokeLinecap="round" />
      <g fill="#0B1220">
        <path d="M22 72 l8 -4 7 5 -2 9 -9 2 -6 -5 z" />
        <path d="M31 81 l6 -2 4 5 -4 6 -7 -2 z" />
      </g>
      {/* الباكت - the packet */}
      <rect x="93" y="56" width="35" height="45" rx="5" transform="translate(2.5 3)" fill="#431407" opacity="0.75" />
      <rect x="93" y="56" width="35" height="45" rx="5" fill={`url(#${id}-b)`} />
      <path d="M93 61 a5 5 0 0 1 5 -5 h25 a5 5 0 0 1 5 5 v4 h-35 z" fill="#7C2D12" />
      <circle cx="110.5" cy="82" r="10.5" fill="#FFF7ED" />
      <path d="M110.5 74 C116 80 116.5 84 114.5 87.5 A5 5 0 0 1 106.5 87.5 C104.5 84 107 81 108 79 C109 81 110 80 110.5 74 Z" fill="#EA580C" />
      <path d="M97.5 68 v27" stroke="#fff" strokeOpacity="0.45" strokeWidth="3" strokeLinecap="round" />
      {/* ✓ */}
      <circle cx="104" cy="22" r="15" transform="translate(1.5 2.5)" fill="#4C0519" opacity="0.7" />
      <circle cx="104" cy="22" r="15" fill={`url(#${id}-c)`} stroke="#FFE4E6" strokeWidth="1.8" />
      <path d="M97 22.5 l5 5 l9 -10" fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// 🌐 ويب سايت المصنع: كرة أرضية ورا شاشة موقع وموبايل عليه QR - the website tile: a globe behind a site window and a phone with a QR
function WebsiteArt() {
  const id = useUid();
  const cells = ["1110111", "1010101", "1110111", "0001000", "1110101", "1010011", "1110110"];
  return (
    <svg viewBox="0 0 140 110" aria-hidden>
      <defs>
        <radialGradient id={`${id}-g`} cx="34%" cy="26%" r="85%">
          <stop offset="0" stopColor="#C7D2FE" />
          <stop offset="0.45" stopColor="#6366F1" />
          <stop offset="1" stopColor="#312E81" />
        </radialGradient>
        <linearGradient id={`${id}-w`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#DDE3FF" />
        </linearGradient>
        <linearGradient id={`${id}-t`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#FF9A3C" />
          <stop offset="1" stopColor="#FF6C00" />
        </linearGradient>
        <linearGradient id={`${id}-p`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#64748B" />
          <stop offset="0.5" stopColor="#1E293B" />
          <stop offset="1" stopColor="#0B1220" />
        </linearGradient>
        <radialGradient id={`${id}-l`} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#818CF8" stopOpacity="0.5" />
          <stop offset="1" stopColor="#818CF8" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="70" cy="54" rx="72" ry="54" fill={`url(#${id}-l)`} />
      <Shadow cx={70} cy={105} rx={54} />
      {/* الكرة - the globe */}
      <circle cx="48" cy="42" r="37" transform="translate(2 4)" fill="#1E1B4B" />
      <circle cx="48" cy="42" r="37" fill={`url(#${id}-g)`} />
      <g fill="none" stroke="#E0E7FF" strokeOpacity="0.6" strokeWidth="1.8">
        <ellipse cx="48" cy="42" rx="16" ry="37" />
        <path d="M48 5 V79 M11 42 H85 M17 23 H79 M17 61 H79" />
      </g>
      <path d="M20 27 C25 17 34 11 44 10" fill="none" stroke="#fff" strokeOpacity="0.7" strokeWidth="4.5" strokeLinecap="round" />
      {/* الموقع - the site window */}
      <rect x="12" y="48" width="78" height="52" rx="7" transform="translate(2.5 4)" fill="#0B1024" opacity="0.8" />
      <rect x="12" y="48" width="78" height="52" rx="7" fill={`url(#${id}-w)`} />
      <path d="M12 55 a7 7 0 0 1 7 -7 h64 a7 7 0 0 1 7 7 v5 h-78 z" fill={`url(#${id}-t)`} />
      {[20, 26.5, 33].map((x) => <circle key={x} cx={x} cy="54" r="2" fill="#fff" opacity="0.9" />)}
      {[18, 41, 64].map((x) => (
        <g key={x}>
          <rect x={x} y="66" width="20" height="17" rx="3" fill="#C7D2FE" />
          <path d={`M${x + 10} 69 c5 5 4 11 0 11 s-5 -6 0 -11`} fill="#F97316" />
          <rect x={x + 2} y="88" width="16" height="4.5" rx="2.2" fill="#6366F1" />
        </g>
      ))}
      {/* الموبايل والـ QR - the phone with the QR */}
      <g transform="rotate(8 108 60)">
        <rect x="86" y="24" width="42" height="74" rx="8" transform="translate(3 3.5)" fill="#020617" opacity="0.85" />
        <rect x="86" y="24" width="42" height="74" rx="8" fill={`url(#${id}-p)`} stroke="#A5B4FC" strokeOpacity="0.8" strokeWidth="1.3" />
        <rect x="90" y="32" width="34" height="58" rx="3.5" fill="#fff" />
        <rect x="101" y="27.4" width="12" height="2.2" rx="1.1" fill="#94A3B8" />
        {cells.flatMap((row, y) => row.split("").map((v, x) => v === "1" && <rect key={`${x}-${y}`} x={93.5 + x * 3.9} y={38 + y * 3.9} width="3.9" height="3.9" fill="#0F172A" />))}
        <rect x="95" y="71" width="24" height="5" rx="2.5" fill="#FF7A00" />
        <rect x="98" y="80" width="18" height="4" rx="2" fill="#CBD5E1" />
      </g>
    </svg>
  );
}

export default function TileArt({ art }: { art: string }) {
  switch (art) {
    case "control":
      return <ControlArt />;
    case "audit":
      return <AuditArt />;
    case "attendance":
      return <AttendanceArt />;
    case "stock":
      return <StockArt />;
    case "production":
      return <KilnIllustration state="working" label="فرن" />;
    case "sales":
      return <VanIllustration number="1" color="#2F80ED" title="عربية مندوب" width={120} />;
    case "wallets":
      return <WalletsArt />;
    case "treasury":
      return <MoneyIllustration />;
    case "charity":
      return <CharityArt />;
    case "suppliers":
      return <SuppliersArt />;
    case "sell":
      return <SellArt />;
    case "website":
      return <WebsiteArt />;
    case "customers":
      return <CustomersArt />;
    case "whatsapp":
      return <WhatsAppArt />;
    case "month":
      return <MonthArt />;
    case "rep":
      return <RepAppArt />;
    case "sacks":
      return <SacksArt />;
    case "logs":
      return <SuppliersArt roll={false} />;
    case "fire":
      return <FireLogsArt />;
    case "charcoal":
      return <CharcoalArt />;
    case "vehicle":
      return <VehicleArt />;
    case "factory":
      return <FactoryArt />;
    case "salary":
      return <SalaryArt />;
    case "expenses":
      return <ExpensesArt />;
    case "debtors":
      return <DebtorsArt />;
    default:
      return <MonthArt />;
  }
}
