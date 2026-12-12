import type { Metadata } from "next";

// لينك مشاركة غلط أو اتشال من SHARE_LINKS - an invalid or removed share link
export const metadata: Metadata = {
  title: "اللينك ده مش شغال - الصفوة",
  robots: { index: false, follow: false },
};

export default function ShareInvalidPage() {
  return (
    <main className="flex h-screen flex-col items-center justify-center gap-5 bg-background px-6 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/operator/logo-round.png" alt="الصفوة" className="h-24 w-24 rounded-full opacity-90" />
      <h1 className="text-[28px] font-extrabold text-white">اللينك ده مش شغال</h1>
      <p className="max-w-[420px] text-[17px] text-gray-400">اطلب لينك جديد من المسؤول عن لوحة المتابعة.</p>
    </main>
  );
}
