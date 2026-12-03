// رسمة المصنع الصغيرة (SVG مسطح): مبنى بسقف منشاري، شباكين منورين بالكهرماني، وشكاير قدام الباب، ودخان من المدخنة
// (نفس دخان الفرن: kiln-smoke، وبيختفي في "حركة أقل")
// A small flat factory drawing: a saw-tooth roof building, two amber-lit windows, sacks by the door and chimney smoke
// (the kiln's smoke: kiln-smoke, hidden under reduced motion)
export default function FactoryIllustration({ color = "#F59E0B", className = "" }: { color?: string; className?: string }) {
  return (
    <svg viewBox="0 0 100 80" className={className} aria-hidden>
      <circle className="kiln-smoke" cx="76" cy="12" r="5" fill="#9CA3AF" opacity="0.4" />
      <circle className="kiln-smoke kiln-smoke-1" cx="78" cy="10" r="4" fill="#9CA3AF" opacity="0.4" />
      <circle className="kiln-smoke kiln-smoke-2" cx="75" cy="11" r="4.5" fill="#9CA3AF" opacity="0.4" />
      <ellipse cx="50" cy="75" rx="46" ry="4" fill="#000" opacity="0.3" />
      <rect x="70" y="14" width="10" height="34" fill="#4B525D" />
      <rect x="69" y="14" width="12" height="4" fill={color} />
      <path d="M8 74 L8 38 L28 26 L28 38 L48 26 L48 38 L68 26 L68 38 L92 38 L92 74 Z" fill="#374151" />
      <path d="M8 38 L28 26 L28 30 L8 42 Z M28 38 L48 26 L48 30 L28 42 Z M48 38 L68 26 L68 30 L48 42 Z" fill="#4B5563" />
      <rect x="16" y="48" width="14" height="10" rx="1.5" fill={color} opacity="0.85" />
      <rect x="36" y="48" width="14" height="10" rx="1.5" fill={color} opacity="0.85" />
      <rect x="62" y="50" width="20" height="24" fill="#1F2937" />
      <path d="M62 56 H82 M62 62 H82 M62 68 H82" stroke="#374151" strokeWidth="1.2" />
      <g fill="#E9E3D4">
        <path d="M36 74 Q35 67 39 65 L45 65 Q49 67 48 74 Z" />
        <path d="M48 74 Q47 68 50.5 66.5 L55.5 66.5 Q59 68 58 74 Z" />
      </g>
      <rect x="35.5" y="69" width="13" height="2" fill="#FF7A00" opacity="0.85" />
      <rect x="47.5" y="69.5" width="11" height="2" fill="#FF7A00" opacity="0.85" />
    </svg>
  );
}
