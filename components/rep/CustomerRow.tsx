"use client";

// 👤 صف عميل في «اختار العميل» و«تحصيل من مين؟»: كارت بارتفاع محتواه، الاسم · العنوان · التليفون، والمديونية على الشمال في النص.
// shrink-0 مهمة: الصف جوه عمود بيتزحلق، ومن غيرها ممكن يتضغط والسطور تركب فوق بعض
// A customer row in the two pickers: a card as tall as its content: name · address · phone, the debt on the left, centered.
// shrink-0 matters: the row sits in a scrolling column, where it could otherwise be squeezed and its lines overlap
import type { RepCustomer } from "@/lib/rep-types";
import { money } from "./api";

export default function CustomerRow({ c, owe, onPick }: { c: RepCustomer; owe: number; onPick: (c: RepCustomer) => void }) {
  const place = c.address || c.area;
  return (
    <button type="button" data-customer-row onClick={() => onPick(c)} className="flex w-full shrink-0 items-center gap-3 rounded-xl border border-cardBorder bg-card/80 px-4 py-3 text-start active:bg-white/10">
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[18px] font-bold text-white">{c.name}</span>
          {c.distributor && <span className="shrink-0 rounded-md border border-cyan-400/60 bg-cyan-400/15 px-1.5 text-[12px] font-black leading-[20px] text-cyan-300">موزع</span>}
        </span>
        {place && <span className="block truncate text-[14px] text-gray-400">📍 {place}</span>}
        {c.phone && <span className="block truncate text-[14px] text-gray-400">📞 <bdi dir="ltr" className="font-numbers">{c.phone}</bdi></span>}
      </span>
      {owe > 0 && (
        <span className="shrink-0 text-end">
          <span className="block font-numbers text-[18px] font-extrabold text-statusRed">{money(owe)}</span>
          <span className="block text-[12px] text-gray-400">مديونية</span>
        </span>
      )}
    </button>
  );
}
