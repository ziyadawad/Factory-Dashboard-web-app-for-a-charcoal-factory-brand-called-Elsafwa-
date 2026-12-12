import DashboardApp from "@/components/DashboardApp";
import { pageShare } from "@/lib/share";

// الداشبورد: صاحبه بيشوف كل حاجة، ولينك المشاركة بيشوف نطاقه بس (من /link/<اللينك>، على السيرفر)
// The dashboard: the owner sees everything; a share link sees its scope only (from /link/<link>, on the server)
export const dynamic = "force-dynamic";

export default async function Page() {
  return <DashboardApp share={await pageShare()} />;
}
