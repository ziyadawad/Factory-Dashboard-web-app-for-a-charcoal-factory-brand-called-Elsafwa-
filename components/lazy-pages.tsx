"use client";

// ⚡ كل صفحة كودها لوحده: الموقع بيفتح بكود الرئيسية بس، والباقي بينزل في الهدوء بعدها (warmPages) فالضغطة بتفتح على طول
// Every page is its own chunk: the site opens with the launcher's code only and the rest downloads quietly afterwards
// (warmPages), so a tap opens at once
import dynamic from "next/dynamic";
import PageSkeleton, { SheetSkeleton } from "./PageSkeleton";

const load = {
  attendance: () => import("./AttendanceSection"),
  workers: () => import("./FloorWorkersSection"),
  hr: () => import("./hr/HrTools"),
  day: () => import("./hr/AttendanceDay"),
  account: () => import("./AccountDetailsPanel"),
  entry: () => import("./TreasuryEntry"),
  treasuries: () => import("./RepTreasuries"),
  production: () => import("./ProductionPage"),
  stock: () => import("./StockSection"),
  sales: () => import("./SalesRepsSection"),
  distributors: () => import("./DistributorsSection"),
  wallets: () => import("./WalletsSection"),
  suppliers: () => import("./SuppliersPage"),
  debtors: () => import("./home/DebtorsView"),
  month: () => import("./home/MonthSummaryView"),
  sell: () => import("./sell/SellPage"),
  website: () => import("./website/WebsitePage"),
  whatsapp: () => import("./whatsapp/WhatsAppPage"),
  control: () => import("./control/ControlPage"),
  charity: () => import("./CharitySection"),
  // اللوحات - the sheets
  attendancePanel: () => import("./AttendanceDetailsPanel"),
  hrReports: () => import("./HrReportsPanel"),
  charityPanel: () => import("./CharityDetailsPanel"),
  supplierPanel: () => import("./SupplierDetailsPanel"),
  productionPanel: () => import("./ProductionDetailsPanel"),
  productionMonth: () => import("./ProductionMonthPanel"),
  stockPanel: () => import("./StockDetailsPanel"),
};
const pageLoading = () => <PageSkeleton />;
const sheetLoading = () => <SheetSkeleton />;

export const AttendanceSection = dynamic(load.attendance, { ssr: false, loading: pageLoading });
export const FloorWorkersSection = dynamic(load.workers, { ssr: false, loading: pageLoading });
export const HrTools = dynamic(load.hr, { ssr: false });
export const AttendanceDay = dynamic(load.day, { ssr: false, loading: pageLoading });
export const AccountDetailsPanel = dynamic(load.account, { ssr: false, loading: pageLoading });
export const TreasuryEntryButton = dynamic(load.entry, { ssr: false });
export const RepTreasuriesLive = dynamic(() => load.treasuries().then((m) => m.RepTreasuriesLive), { ssr: false });
export const ProductionPage = dynamic(load.production, { ssr: false, loading: pageLoading });
export const StockSection = dynamic(load.stock, { ssr: false, loading: pageLoading });
export const SalesRepsSection = dynamic(load.sales, { ssr: false, loading: pageLoading });
export const DistributorsSection = dynamic(load.distributors, { ssr: false, loading: pageLoading });
export const WalletsSection = dynamic(load.wallets, { ssr: false, loading: pageLoading });
export const SuppliersPage = dynamic(load.suppliers, { ssr: false, loading: pageLoading });
export const DebtorsView = dynamic(load.debtors, { ssr: false, loading: pageLoading });
export const MonthSummaryView = dynamic(load.month, { ssr: false, loading: pageLoading });
export const SellPage = dynamic(load.sell, { ssr: false, loading: pageLoading });
export const WebsitePage = dynamic(load.website, { ssr: false, loading: pageLoading });
export const WhatsAppPage = dynamic(load.whatsapp, { ssr: false, loading: pageLoading });
export const ControlPage = dynamic(load.control, { ssr: false, loading: pageLoading });
export const CharitySection = dynamic(load.charity, { ssr: false, loading: pageLoading });
export const AttendanceDetailsPanel = dynamic(load.attendancePanel, { ssr: false, loading: sheetLoading });
export const HrReportsPanel = dynamic(load.hrReports, { ssr: false, loading: sheetLoading });
export const CharityDetailsPanel = dynamic(load.charityPanel, { ssr: false, loading: sheetLoading });
export const SupplierDetailsPanel = dynamic(load.supplierPanel, { ssr: false, loading: sheetLoading });
export const ProductionDetailsPanel = dynamic(load.productionPanel, { ssr: false, loading: sheetLoading });
export const ProductionMonthPanel = dynamic(load.productionMonth, { ssr: false, loading: sheetLoading });
export const StockDetailsPanel = dynamic(load.stockPanel, { ssr: false, loading: sheetLoading });

const OF_PAGE: Record<string, (keyof typeof load)[]> = {
  main: ["attendance", "workers", "hr", "day", "attendancePanel"], treasury: ["account", "entry", "treasuries"], production: ["production", "productionPanel", "productionMonth"],
  stock: ["stock", "stockPanel"], sales: ["sales"], distributors: ["distributors"], wallets: ["wallets"], suppliers: ["suppliers", "supplierPanel"], debtors: ["debtors"],
  month: ["month"], sell: ["sell"], website: ["website"], whatsapp: ["whatsapp"], audit: ["control"], charity: ["charity", "charityPanel"],
};
const quiet = (p: Promise<unknown>) => p.catch(() => undefined); // النت وقع: هتنزل وقت الفتح - offline: it loads when opened
export const warmPage = (id: string) => void OF_PAGE[id]?.forEach((k) => void quiet(load[k]()));
// صفحة ورا صفحة بعد ما الرئيسية تهدى، ولا حاجة لو الموبايل موفّر بيانات - page after page once the launcher settles; nothing on data saver
export function warmPages(ids: string[]): () => void {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return () => {};
  let stop = false;
  const timer = setTimeout(async () => {
    for (const id of ids) for (const k of OF_PAGE[id] ?? []) {
      if (stop) return;
      await quiet(load[k]());
      await new Promise((r) => setTimeout(r, 60));
    }
  }, 2_500);
  return () => {
    stop = true;
    clearTimeout(timer);
  };
}
