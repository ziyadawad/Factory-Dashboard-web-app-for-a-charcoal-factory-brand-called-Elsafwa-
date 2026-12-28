"use client";

import { useEffect, useState } from "react";

// 💻 لابتوب / شاشة بالعرض (للمصنع بس) - a laptop / landscape screen (the factory only)
export function useWide(on: boolean): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (!on) return;
    const q = window.matchMedia("(min-width: 1024px) and (orientation: landscape)");
    // وقت الطباعة المقاس بيبقى بتاع الورقة: مش تغيير شاشة - while printing the size is the paper's, not a screen change
    const read = () => !window.matchMedia("print").matches && setWide(q.matches);
    read();
    q.addEventListener("change", read);
    return () => q.removeEventListener("change", read);
  }, [on]);
  return on && wide;
}
