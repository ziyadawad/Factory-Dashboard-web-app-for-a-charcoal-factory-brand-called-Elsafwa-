// 📥 فلوس المحافظ اللي المناديب بيستلموها بتدخل «تحت التأكيد - <المحفظة>» الأول، وبعد التأكيد بتتحول للمحفظة. والخزينة
// الرئيسية محدش بيدخلها غير «⬆️ توريد» من users.treasurers. قراية بس من الإعدادات (من غير سر)
// Wallet money received by reps goes into «تحت التأكيد - <wallet>» first and moves to the wallet once confirmed; nobody
// puts money into the main treasury except a «⬆️ توريد» by users.treasurers. Config only (no secrets)
import { dashboardConfig } from "@/config/dashboard.config";

const app = dashboardConfig.sales.repApp as { walletHolding?: Record<string, string>; mainTreasuryAccount?: string };
const HOLDING: Record<string, string> = app.walletHolding ?? {};

export const mainTreasuryAccount = (): string => app.mainTreasuryAccount ?? "1110 - الخزينة - AC";
// حساب تحت التأكيد بتاع المحفظة (رقمها) - a wallet's holding account (by its number)
export const holdingOf = (walletNumber: string | null | undefined): string | null => (walletNumber ? HOLDING[walletNumber] ?? null : null);
// المحفظة (رقمها) اللي الحساب ده تحت التأكيد بتاعها - the wallet (number) this holding account belongs to
export const walletOfHolding = (account: string | null | undefined): string | null => (account ? Object.entries(HOLDING).find(([, a]) => a === account)?.[0] ?? null : null);
export const holdingAccounts = (): string[] => Object.values(HOLDING);
export const walletConfig = (number: string | null | undefined) => dashboardConfig.wallets.accounts.find((a) => a.accountNumber === number) ?? null;

// 💰 مين يورّد للخزينة الرئيسية ويأكد المحافظ - who may deposit into the main treasury and confirm wallet receipts
export const treasurers = (): string[] => ((dashboardConfig.users as { treasurers?: string[] }).treasurers ?? []).map((u) => u.toLowerCase());
export const isTreasurer = (user: string | null | undefined): boolean => !!user && treasurers().includes(user.toLowerCase());
