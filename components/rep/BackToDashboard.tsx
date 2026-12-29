// compact = جوه هيدر الموبايل (سطرين صغيرين) - inside a phone's header (two small lines)
// ↩️ بيظهر بس لو الأبلكيشن اتفتح من «أبلكيشن البيع» في الداشبورد - shown only when the app was opened from the dashboard's sell page
export default function BackToDashboard({ className = "", compact = false, onLeave }: { className?: string; compact?: boolean; onLeave?: () => void }) {
  return (
    // onLeave = اتفتح بضغطة: الرجوع بيقفل الجلسة - opened by one tap: going back also ends the session
    <a
      href="/?page=home"
      data-back-dashboard
      aria-label="رجوع للداشبورد"
      onClick={onLeave && ((e) => (e.preventDefault(), onLeave()))}
      className={`inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-brandOrange/50 bg-brandOrange/10 font-extrabold text-brandOrange active:scale-95 ${compact ? "h-9 gap-1 px-2 text-center text-[11px] leading-[13px] min-[440px]:h-10" : "h-10 px-4 text-[14px]"} ${className}`}
    >
      {compact ? <>↩️ <span>رجوع<span className="block max-[389px]:hidden">للداشبورد</span></span></> : "↩️ رجوع للداشبورد"}
    </a>
  );
}
