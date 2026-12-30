// شكل الصفحة وهي بتتحمّل: كروت فاضية بتنبض بدل شاشة سودة أو «جاري التحميل» - a page while it loads: pulsing empty cards instead of a blank screen
export default function PageSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <div role="status" aria-label="جاري التحميل" className="flex h-full min-h-[300px] flex-col gap-4">
      <span className="h-14 shrink-0 animate-pulse rounded-2xl bg-white/[0.06]" />
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 min-[700px]:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: cards }, (_, i) => <span key={i} className="min-h-[90px] animate-pulse rounded-2xl bg-white/[0.05]" style={{ animationDelay: `${i * 90}ms` }} />)}
      </div>
    </div>
  );
}
// نفس الفكرة جوه لوحة - the same inside a sheet
export const SheetSkeleton = () => (
  <div role="status" aria-label="جاري التحميل" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
    <span className="h-[70vh] w-full max-w-[1100px] animate-pulse rounded-2xl border border-cardBorder bg-card" />
  </div>
);
