// 🛍️ رسمة شكارة الفحم (SVG جوه الصفحة، بتظهر على طول من غير تحميل): شكارة منسوجة مربوطة من فوق، حتت فحم طالعة منها،
// واسم الصفوة على الوش، واللون حسب النوع (جازوارينا أخضر، مانجو أصفر، برتقال برتقالي)
// The charcoal sack illustration (inline SVG, shows instantly with no download): a woven sack tied at the top with
// charcoal pieces peeking out, the Elsafwa name on the front, accent color per type
// label = صفحات المخزن والبيع: اسم النوع كبير بلونه على الوش بدل اللوحة - the stock and sales pages: the type's name, big and in its colour, on the front in the label's place
// powder = درس (تراب فحم أسود) بدل الحتت - powder: black charcoal dust instead of lumps
export default function SackArt({ accent, id, label, powder = false }: { accent: string; id: string; label?: { type: string; grade: string }; powder?: boolean }) {
  const g = (name: string) => `${name}-${id}`;
  return (
    <svg viewBox="18 22 164 194" style={{ width: "100%", height: "100%" }} role="img" aria-hidden>
      <defs>
        {/* نسيج الخيش / البلاستيك المنسوج - the woven texture */}
        <pattern id={g("weave")} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(8)">
          <rect width="8" height="8" fill="transparent" />
          <path d="M0 2h8M0 6h8" stroke="rgba(0,0,0,0.13)" strokeWidth="1.3" />
          <path d="M2 0v8M6 0v8" stroke="rgba(255,255,255,0.10)" strokeWidth="1.1" />
        </pattern>
        <linearGradient id={g("body")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#c9b48a" />
          <stop offset="0.45" stopColor="#efe3c4" />
          <stop offset="1" stopColor="#a8925f" />
        </linearGradient>
        <linearGradient id={g("shade")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.55" stopColor="rgba(0,0,0,0)" />
          <stop offset="1" stopColor="rgba(0,0,0,0.28)" />
        </linearGradient>
        <linearGradient id={g("band")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={accent} stopOpacity="0.85" />
          <stop offset="0.5" stopColor={accent} />
          <stop offset="1" stopColor={accent} stopOpacity="0.8" />
        </linearGradient>
        <radialGradient id={g("coal")} cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#4b4b52" />
          <stop offset="1" stopColor="#0d0d10" />
        </radialGradient>
        <radialGradient id={g("glow")} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor={accent} stopOpacity="0.45" />
          <stop offset="1" stopColor={accent} stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* هالة ولون النوع ورا الشكارة + ظل تحتها - accent glow behind + a shadow below */}
      <ellipse cx="100" cy="120" rx="96" ry="92" fill={`url(#${g("glow")})`} />
      <ellipse cx="100" cy="207" rx="66" ry="8" fill="rgba(0,0,0,0.45)" />

      {/* حتت الفحم طالعة من فوق - charcoal pieces peeking out of the top */}
      {powder ? (
        <g>
          <path d="M62 64 C 70 44, 86 30, 101 27 C 117 30, 132 45, 139 64 Z" fill="#101013" />
          <path d="M76 52 C 84 41, 94 35, 104 34" stroke="rgba(255,255,255,0.22)" strokeWidth="2.5" strokeLinecap="round" fill="none" />
          {[[74, 58], [82, 50], [90, 56], [97, 42], [104, 52], [112, 45], [119, 57], [127, 54], [101, 61], [86, 62], [133, 61]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.5" fill="#5b5b66" />)}
          <path d="M118 207 C 126 194, 140 190, 150 192 C 164 194, 174 202, 178 209 Z" fill="#101013" />
          {[[134, 200], [146, 197], [157, 201], [166, 205]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.4" fill="#5b5b66" />)}
        </g>
      ) : (
      <g>
        <path d="M70 52l12-14 14 6-4 16-16 2z" fill={`url(#${g("coal")})`} />
        <path d="M92 44l14-12 16 8-2 18-20 0z" fill={`url(#${g("coal")})`} />
        <path d="M116 50l14-6 10 12-8 12-14-4z" fill={`url(#${g("coal")})`} />
        <path d="M82 40l4-3M100 36l5-3M122 48l4-2" stroke="rgba(255,255,255,0.35)" strokeWidth="2" strokeLinecap="round" />
      </g>
      )}

      {/* جسم الشكارة - the sack body */}
      <path
        d="M58 70 C 52 66, 60 56, 72 60 C 90 66, 112 66, 130 60 C 142 56, 150 66, 142 72
           C 160 100, 168 150, 160 196 C 156 206, 146 208, 100 208 C 54 208, 44 206, 40 196
           C 32 150, 40 100, 58 70 Z"
        fill={`url(#${g("body")})`}
      />
      <path
        d="M58 70 C 52 66, 60 56, 72 60 C 90 66, 112 66, 130 60 C 142 56, 150 66, 142 72
           C 160 100, 168 150, 160 196 C 156 206, 146 208, 100 208 C 54 208, 44 206, 40 196
           C 32 150, 40 100, 58 70 Z"
        fill={`url(#${g("weave")})`}
      />
      <path
        d="M58 70 C 52 66, 60 56, 72 60 C 90 66, 112 66, 130 60 C 142 56, 150 66, 142 72
           C 160 100, 168 150, 160 196 C 156 206, 146 208, 100 208 C 54 208, 44 206, 40 196
           C 32 150, 40 100, 58 70 Z"
        fill={`url(#${g("shade")})`}
      />

      {/* الربطة: حبل حوالين الرقبة - the tie: a rope around the neck */}
      <path d="M60 70 C 85 80, 115 80, 140 70" fill="none" stroke="#7a5a2e" strokeWidth="7" strokeLinecap="round" />
      <path d="M60 70 C 85 80, 115 80, 140 70" fill="none" stroke="#b88a4a" strokeWidth="3" strokeDasharray="5 4" strokeLinecap="round" />
      <path d="M140 71 q 12 4 10 18" fill="none" stroke="#7a5a2e" strokeWidth="5" strokeLinecap="round" />
      <circle cx="140" cy="71" r="5" fill="#8b6a38" />

      {/* شريطين بلون النوع - two stripes in the type color */}
      <path d="M44 104 C 80 112, 120 112, 156 104 L 158 114 C 120 122, 80 122, 42 114 Z" fill={`url(#${g("band")})`} />
      <path d="M40 180 C 80 188, 120 188, 160 180 L 160 189 C 120 197, 80 197, 40 189 Z" fill={`url(#${g("band")})`} />

      {/* اللوحة على الوش: لهب + "الصفوة" - the front label: a flame + "الصفوة" */}
      {label ? (
        <g textAnchor="middle" fontFamily="Cairo, Tahoma, sans-serif" fontWeight="900" fill={accent}>
          <text x="100" y={label.grade ? 146 : 158} fontSize={label.type.length > 8 ? 22 : label.type.length > 6 ? 27 : 33} stroke="#fffaf0" strokeWidth="3" paintOrder="stroke">{label.type}</text>
          {label.grade && <text x="100" y="172" fontSize="22" stroke="#fffaf0" strokeWidth="3" paintOrder="stroke">{label.grade}</text>}
        </g>
      ) : (
        <>
      <rect x="62" y="124" width="76" height="50" rx="10" fill="#141820" stroke={accent} strokeWidth="2.5" />
      <path d="M100 131c6 6 9 11 6 17 4-2 6-6 5-10 5 6 5 14-1 19-6 4-15 4-20-2-5-6-2-14 4-18-1 4 0 7 3 8-3-5 0-10 3-14z" fill={accent} />
      <path d="M100 146c3 3 4 6 2 9-2 2-6 2-7-1-1-3 2-5 5-8z" fill="#fff3c4" />
      <text x="100" y="170" textAnchor="middle" fontSize="13" fontWeight="900" fill="#ffffff" fontFamily="Cairo, Tahoma, sans-serif">
        الصفوة
      </text>
        </>
      )}

      {/* لمعة خفيفة على الجنب - a soft highlight on the side */}
      <path d="M62 92 C 54 120, 52 150, 56 186" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
