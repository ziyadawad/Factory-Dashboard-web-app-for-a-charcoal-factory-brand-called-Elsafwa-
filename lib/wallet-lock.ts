// 🔒 محفظة ليها يوم بداية (wallets.accounts[].opensOn): مقفولة لحد 00:00 القاهرة في اليوم ده، وبتفتح لوحدها. نفس الحساب على السيرفر
// (بيرفض) وعلى الشاشة (رمادي). وأرقام المحافظ اللي الأدمن كتبها من الكارت (بتتحمّل مع ملخص «إدارة المصنع»)
// A wallet with a start day (wallets.accounts[].opensOn): locked until Cairo 00:00 of that day, then opens by itself. The same check on
// the server (refuses) and on screen (greyed). Plus the wallet numbers the admin wrote on the card (loaded with the control snapshot)
import { dashboardConfig } from "@/config/dashboard.config";
import { cairoToday } from "./cairo-day";
import type { RepOptions, RepPayTarget } from "./rep-types";

const walletOf = (number: string | null | undefined) => dashboardConfig.wallets.accounts.find((a) => a.accountNumber === number);
export const lockText = (day: string) => `🔒 تبدأ ${day.split("-").reverse().map(Number).join("/")}`;
// نص القفل، أو null لو مفتوحة - the lock's text, or null when open
export const lockOn = (opensOn: string | null | undefined, today = cairoToday()): string | null => (opensOn && today < opensOn ? lockText(opensOn) : null);
export const walletLock = (number: string | null | undefined, today?: string) => lockOn(walletOf(number)?.opensOn, today);

let phones: Record<string, string[]> = {};
export const setWalletPhones = (m: Record<string, string[]> | undefined) => void (phones = m ?? {});
export const walletPhones = (number: string | null | undefined): string[] => (number && phones[number]) || walletOf(number)?.vodafoneNumbers || [];

// 📱 النسخة اللي على الموبايل ممكن تكون من قبل ما المحفظة تفتح: القفل بيتحسب من يوم النهارده مش من النسخة - the phone's copy may be from before
// the wallet opened: the lock comes from today's date, not from the copy
const live = (t: RepPayTarget, today: string): RepPayTarget =>
  t.opensOn && (!t.problem || t.problem === lockText(t.opensOn)) ? { ...t, problem: lockOn(t.opensOn, today) } : t;
export function liveLocks(o: RepOptions | null, today: string): RepOptions | null {
  return o?.payTargets?.vodafone.some((t) => t.opensOn) ? { ...o, payTargets: { ...o.payTargets, vodafone: o.payTargets.vodafone.map((t) => live(t, today)) } } : o;
}
