"use client";

// 🖼️ صورة أي صنف مخزون، نفسها في «عرض المخازن» وأبلكيشن البيع: الباكتات والأكياس بصورها، والشيكارة مرسومة واسم نوعها بلونه، والخشب جذوع
// باسمه، والباقي (خامات التعبئة) برسمة نوعه
// Any stock item's picture, the same in the stock view and the sales app: packets and bags by their photos, a drawn woven sack with the type's name in
// its colour, wood as logs with its name, and the rest (packing materials) by an icon of its kind
import { useId, useState } from "react";
import { dashboardConfig } from "@/config/dashboard.config";
import { retailItem } from "@/lib/retail";
import { useItemPhotos } from "@/lib/item-photos";
import { sackColor, sackLabel } from "@/lib/sack-text";
import SackArt from "./prices/SackArt";

const PICTURE = new Map(dashboardConfig.data.stock.packaged.map((p) => [p.name, p.image ?? null]));
const PRODUCTS = new Map(dashboardConfig.prices.products.map((p) => [p.itemCode, PICTURE.get(p.image) ?? p.photo ?? null]));
export const pictureOf = (code: string): string | null => PRODUCTS.get(code) ?? PICTURE.get(retailItem(code)?.image ?? "") ?? null;
const ICONS: [RegExp, string][] = [[/لاصق|رول/, "🧻"], [/كارتون|كرتون|بوكس/, "📦"], [/بلاستيك|اكياس|أكياس|كيس/, "🛍️"], [/شيكارة\s+فارغة/, "🧺"]];

export default function ItemArt({ code, name, image }: { code: string; name: string; image?: string | null }) {
  const id = useId().replace(/:/g, "");
  const [broken, setBroken] = useState(0);
  const src = useItemPhotos().of(code) ?? image ?? pictureOf(code);
  const pics = src ? Array.from(new Set([src, src.replace(/\.png$/i, ".jpg")])) : [];
  if (broken < pics.length)
    // eslint-disable-next-line @next/next/no-img-element
    return <img data-art="photo" key={pics[broken]} src={pics[broken]} alt="" loading="lazy" style={{ width: "100%", height: "100%" }} className="object-contain" onError={() => setBroken((n) => n + 1)} />;
  if (/^خشب/.test(name)) return <WoodArt id={id} name={name.replace(/^خشب\s*/, "").replace(/زايتون/, "زيتون")} />;
  if (/فارغة/.test(name)) return <span data-art="empty-sack" style={{ width: "100%", height: "100%" }} className="block opacity-60 grayscale"><SackArt accent={sackColor(name)} id={id} label={{ type: "فاضية", grade: "" }} /></span>;
  if (/شيكار[ةه]|فحم|درس|ضرس/.test(name) && !/مضغوط/.test(name)) return <span data-art="sack" style={{ width: "100%", height: "100%" }} className="block"><SackArt accent={sackColor(name)} id={id} label={sackLabel(name)} powder={/درس|ضرس/.test(name)} /></span>;
  return <span data-art="icon" aria-hidden style={{ width: "100%", height: "100%" }} className="flex items-center justify-center text-[min(56px,12vw)] leading-none">{ICONS.find(([re]) => re.test(name))?.[1] ?? (/مضغوط/.test(name) ? "🧱" : "📦")}</span>;
}

// 🪵 تلات جذوع واسم النوع على يافطة - three logs and the type's name on a board
function WoodArt({ id, name }: { id: string; name: string }) {
  const log = (x: number, y: number) => (
    <g key={`${x}${y}`}>
      <rect x={x} y={y - 24} width="92" height="48" rx="22" fill={`url(#bark-${id})`} />
      <path d={`M${x + 14} ${y - 10}h52M${x + 22} ${y + 4}h40M${x + 12} ${y + 14}h48`} stroke="rgba(0,0,0,0.28)" strokeWidth="3" strokeLinecap="round" />
      <ellipse cx={x + 82} cy={y} rx="20" ry="24" fill="#E2B77C" stroke="#7A4A21" strokeWidth="4" />
      <ellipse cx={x + 82} cy={y} rx="12" ry="15" fill="none" stroke="#B07A3C" strokeWidth="2.5" />
      <ellipse cx={x + 82} cy={y} rx="5" ry="7" fill="none" stroke="#B07A3C" strokeWidth="2.5" />
    </g>
  );
  return (
    <svg data-art="wood" viewBox="0 0 220 200" style={{ width: "100%", height: "100%" }} role="img" aria-hidden>
      <defs>
        <linearGradient id={`bark-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#9A6233" /><stop offset="1" stopColor="#5B3417" /></linearGradient>
      </defs>
      {log(58, 38)}
      {log(8, 88)}
      {log(108, 88)}
      <rect x="18" y="124" width="184" height="62" rx="14" fill="#FFF7E6" stroke="#7A4A21" strokeWidth="4" />
      <text x="110" y="168" textAnchor="middle" fontSize={name.length > 8 ? 34 : 40} fontWeight="900" fill="#5B3417" fontFamily="Cairo, Tahoma, sans-serif">{name}</text>
    </svg>
  );
}
