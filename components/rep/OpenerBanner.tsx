// 🔑 مفتوح من الداشبورد من غير رقم: مين داخل باسم مين، ورجوع. كل حاجة هنا بتتسجل عليه - opened from the dashboard with no PIN: who is
// inside as whom, and the way back. Everything done here is logged under both names
export default function OpenerBanner({ opener, user, wide, onLeave }: { opener: string; user: string; wide: boolean; onLeave: () => void }) {
  return (
    <div data-opener className={`z-50 flex shrink-0 items-center gap-2 rounded-2xl border border-amber-400/60 bg-amber-400 px-3 py-1 text-black ${wide ? "mb-2" : "sticky top-0 mb-3"}`}>
      <p className="min-w-0 flex-1 text-[15px] font-extrabold leading-tight">🔑 <bdi>{opener}</bdi> داخل كـ <bdi>{user}</bdi></p>
      <button type="button" onClick={onLeave} className="inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full bg-black px-3 text-[13px] font-extrabold text-white active:scale-95">↩️ رجوع للداشبورد</button>
    </div>
  );
}
