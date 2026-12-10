"use client";

import { useState } from "react";
import Image from "next/image";

// صورة منتج مباشرة من public (prices.products[].photo). لو الملف مش موجود (لسه متحطش) بتظهر الأيقونة في نفس المكان
// فالكارت مبيتكسرش. بتجرب .png وبعدين .jpg بنفس الاسم
// A product photo straight from public (prices.products[].photo). If the file isn't there yet, the icon shows in the
// same slot so the card never breaks. Tries .png, then .jpg with the same name
export default function ProductPhoto({ src, alt, icon }: { src: string; alt: string; icon: string }) {
  const base = src.replace(/\.\w+$/, "");
  const tries = Array.from(new Set([src, `${base}.png`, `${base}.jpg`]));
  const [i, setI] = useState(0);
  if (i >= tries.length) return <span className="pr-photo-ph">{icon}</span>;
  return <Image key={tries[i]} src={tries[i]} width={400} height={400} alt={alt} unoptimized sizes="112px" onError={() => setI((n) => n + 1)} />;
}
