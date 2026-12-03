"use client";

import { useId } from "react";

// رسمة الموزع (SVG مسطح زي السوزوكي والفرن والترول): عربية نقل من ورا، البابين مفتوحين، وشكاير فحم بتطلع على
// الرامبة وتدخل جوه واحدة ورا التانية (دورة ~4 ثواني)، العربية بتنط نطة خفيفة مع كل شكارة، وشوية تراب فحم.
// CSS transform / opacity بس، و"حركة أقل" = عربية واقفة بحمولتها
// The distributor drawing (flat SVG like the Suzuki / kiln / trolley): a truck from the back with both rear doors open,
// charcoal sacks going up the ramp and inside one after another (~4 s loop), a slight truck bounce as each lands and a few
// charcoal dust puffs. CSS transform / opacity only; reduced motion = a still, loaded truck
const STACK: [number, number][] = [
  [80, 86], [97, 86], [114, 86], [120, 86],
  [86, 74], [104, 74], [118, 75],
  [95, 62],
];

function Sack({ x = 0, y = 0, s = 1, shade = false }: { x?: number; y?: number; s?: number; shade?: boolean }) {
  // شكارة منسوجة بيضا بحزام برتقاني (مرسومة من تحتها في النص) - a woven white sack with an orange band (drawn from its bottom centre)
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-10 0 Q-11.5 -10 -6.5 -14 L-3 -17.5 L3 -17.5 L6.5 -14 Q11.5 -10 10 0 Z" fill={shade ? "#B9B2A3" : "#E9E3D4"} />
      <path d="M-3 -17.5 L3 -17.5 L2 -20 L-2 -20 Z" fill="#8A8273" />
      <rect x="-10.5" y="-9.5" width="21" height="4" fill="#FF7A00" opacity={shade ? 0.6 : 0.9} />
      <path d="M-10 0 Q0 2 10 0" stroke="#A39B8A" strokeWidth="1" fill="none" />
    </g>
  );
}

export default function DistributorLoadingIllustration({ color = "#06B6D4", className = "" }: { color?: string; className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 200 140" className={className} preserveAspectRatio="xMidYMid meet" role="img" aria-label="عربية موزع بتتحمل شكاير فحم">
      <defs>
        <linearGradient id={`${id}-box`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#CBD2DB" />
          <stop offset="0.15" stopColor="#F1F5F9" />
          <stop offset="0.85" stopColor="#F1F5F9" />
          <stop offset="1" stopColor="#C3CAD3" />
        </linearGradient>
        <linearGradient id={`${id}-in`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0B0F14" />
          <stop offset="1" stopColor="#1C232B" />
        </linearGradient>
      </defs>

      {/* ضل على الأرض - the ground shadow */}
      <ellipse cx="100" cy="128" rx="84" ry="7" fill="#000" opacity="0.35" />

      {/* الكاوتش (برا النطة) - the tyres (outside the bounce) */}
      <rect x="50" y="104" width="22" height="20" rx="4" fill="#111418" />
      <rect x="128" y="104" width="22" height="20" rx="4" fill="#111418" />
      <rect x="53" y="108" width="16" height="2" rx="1" fill="#2A3038" />
      <rect x="131" y="108" width="16" height="2" rx="1" fill="#2A3038" />

      <g className="dl-truck">
        {/* الصندوق - the box */}
        <rect x="40" y="12" width="120" height="90" rx="4" fill={`url(#${id}-box)`} />
        <rect x="40" y="12" width="120" height="6" rx="3" fill={color} />
        {/* الجوه: حيطان بمنظور وحيطة ورا - the inside: walls in perspective and a back wall */}
        <rect x="48" y="22" width="104" height="74" fill={`url(#${id}-in)`} />
        <path d="M48 22 L70 34 L70 84 L48 96 Z" fill="#161C23" />
        <path d="M152 22 L130 34 L130 84 L152 96 Z" fill="#12171D" />
        <rect x="70" y="34" width="60" height="50" fill="#1F2730" />
        <path d="M48 96 L70 84 L130 84 L152 96 Z" fill="#2B333D" />
        {/* الحمولة اللي جوه - the load inside */}
        {STACK.map(([x, y], i) => (
          <Sack key={i} x={x} y={y} s={0.62} shade />
        ))}
        {/* البابين مفتوحين - both doors open */}
        <path d="M40 14 L22 20 L22 98 L40 102 Z" fill="#DCE2E9" />
        <path d="M40 14 L22 20 L22 98 L40 102 Z" fill="none" stroke="#9AA3AE" strokeWidth="1" />
        <rect x="29" y="30" width="2.5" height="60" rx="1.2" fill="#8C96A3" />
        <path d="M160 14 L178 20 L178 98 L160 102 Z" fill="#CDD4DC" />
        <path d="M160 14 L178 20 L178 98 L160 102 Z" fill="none" stroke="#9AA3AE" strokeWidth="1" />
        <rect x="168.5" y="30" width="2.5" height="60" rx="1.2" fill="#8C96A3" />
        {/* الاكصدام والفوانيس واللوحة - the bumper, tail lights and plate */}
        <rect x="42" y="100" width="116" height="8" rx="2" fill="#2A3038" />
        <rect x="44" y="101.5" width="9" height="5" rx="1" fill="#EF4444" />
        <rect x="147" y="101.5" width="9" height="5" rx="1" fill="#EF4444" />
        <rect x="54" y="101.5" width="5" height="5" rx="1" fill="#F59E0B" />
        <rect x="141" y="101.5" width="5" height="5" rx="1" fill="#F59E0B" />
      </g>

      {/* الرامبة من الأرض لأرضية الصندوق - the ramp from the ground up to the box floor */}
      <path d="M84 96 L116 96 L128 134 L72 134 Z" fill="#4B525D" />
      <path d="M84 96 L116 96 L117 99 L83 99 Z" fill="#6B7380" />
      {[104, 112, 120, 128].map((y) => (
        <path key={y} d={`M${84 - (y - 96) * 0.32} ${y} L${116 + (y - 96) * 0.32} ${y}`} stroke="#3A4049" strokeWidth="1.2" />
      ))}

      {/* الشكاير اللي بتطلع (3 بفرق ثلث الدورة) - the sacks going up (3, a third of the loop apart) */}
      {[0, 1, 2].map((i) => (
        <g key={i} transform="translate(100 96)">
          <g className={`dl-sack dl-sack-${i}`}>
            <Sack />
          </g>
        </g>
      ))}

      {/* تراب الفحم ساعة ما الشكارة تنزل - charcoal dust as a sack lands */}
      <g transform="translate(100 94)">
        <circle className="dl-dust" cx="-10" cy="0" r="3.5" fill="#6B7280" />
        <circle className="dl-dust dl-dust-b" cx="9" cy="-1" r="3" fill="#4B5563" />
        <circle className="dl-dust dl-dust-c" cx="0" cy="-4" r="2.5" fill="#9CA3AF" />
      </g>
    </svg>
  );
}
