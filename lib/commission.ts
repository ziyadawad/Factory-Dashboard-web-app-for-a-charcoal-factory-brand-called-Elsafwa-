// 💰 عمولة المندوب (من sales.commission في الكونفج): شهرية على إجمالي باكت الشهر، وسعر الشريحة اللي وصلها على كل الباكت.
// قبل startMonth = 0. ملف من غير import من السيرفر عشان الداشبورد وتطبيق المناديب والسيرفر يستخدموه
// A rep's commission (sales.commission in the config): monthly on the month's total packets, the reached tier's rate on
// every packet. Before startMonth = 0. No server imports so the dashboard, the rep app and the server all use it
import { dashboardConfig } from "@/config/dashboard.config";

export type CommissionTier = { from: number; to: number | null; rate: number };
export interface Commission {
  month: string; // YYYY-MM
  started: boolean; // الشهر ده من startMonth أو بعده - the month is at or after startMonth
  startMonth: string;
  packets: number; // باكت الشهر (المرتجع مخصوم، والسالب = 0) - the month's packets (returns subtracted, negative = 0)
  rate: number; // ج.م للباكت (0 قبل البداية) - EGP per packet (0 before the start)
  amount: number;
  tier: number; // رقم الشريحة (من 0) - the tier index
  next: { rate: number; from: number; left: number } | null; // الشريحة الجاية وباقي كام باكت - the next tier and packets left
  tiers: CommissionTier[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function commissionTiers(): CommissionTier[] {
  const list = [...dashboardConfig.sales.commission.tiers].sort((a, b) => a.from - b.from);
  return list.map((t, i) => ({ from: t.from, to: list[i + 1] ? list[i + 1].from - 1 : null, rate: t.rate }));
}

export const commissionStart = () => dashboardConfig.sales.commission.startMonth;
// "1 يناير 2027" من startMonth - the start as Arabic text
export function commissionStartText(): string {
  const [y, m] = commissionStart().split("-").map(Number);
  const names = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  return `1 ${names[m - 1]} ${y}`;
}

export function commissionOf(packetsRaw: number, month: string): Commission {
  const tiers = commissionTiers();
  const packets = Math.max(0, Math.round((Number(packetsRaw) || 0) * 100) / 100);
  const startMonth = commissionStart();
  const started = month >= startMonth;
  // الشريحة بالباكت الكاملة (999.5 لسه في الأولى) - the tier by whole packets (999.5 is still the first)
  let tier = 0;
  for (let i = 0; i < tiers.length; i++) if (Math.floor(packets) >= tiers[i].from) tier = i;
  const nextTier = tiers[tier + 1];
  const rate = started ? tiers[tier].rate : 0;
  return {
    month,
    started,
    startMonth,
    packets,
    rate,
    amount: started ? r2(packets * rate) : 0,
    tier,
    next: nextTier ? { rate: nextTier.rate, from: nextTier.from, left: Math.max(0, Math.ceil(nextTier.from - packets)) } : null,
    tiers,
  };
}

// "7.5" / "10" - a rate as text
export const rateText = (rate: number) => (Number.isInteger(rate) ? String(rate) : rate.toFixed(1));
