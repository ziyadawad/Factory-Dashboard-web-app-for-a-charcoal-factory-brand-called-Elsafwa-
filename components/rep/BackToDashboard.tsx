// ↩️ بيظهر بس لو الأبلكيشن اتفتح من «أبلكيشن البيع» في الداشبورد - shown only when the app was opened from the dashboard's sell page
export default function BackToDashboard({ className = "" }: { className?: string }) {
  return (
    <a href="/?page=home" className={`inline-flex h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-brandOrange/50 bg-brandOrange/10 px-4 text-[14px] font-extrabold text-brandOrange active:scale-95 ${className}`}>
      ↩️ رجوع للداشبورد
    </a>
  );
}
