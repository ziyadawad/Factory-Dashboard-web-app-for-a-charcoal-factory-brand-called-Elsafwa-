import type { Metadata } from "next";
import CustomersPage from "@/components/customers/CustomersPage";
import { ShareScopeProvider } from "@/lib/share-context";
import ViewAsGuard from "@/components/view-as/ViewAsGuard";
import { pageShare } from "@/lib/share";
import { pageViewAs } from "@/lib/view-as-server";
import { pageViewerInfo } from "@/lib/viewer";

// صفحة "👥 العملاء": برّه تقليب التلفزيون، بتتفتح من زرار في صفحة مبيعات المناديب (ورا الـ middleware زي الداشبورد)
// The "👥 العملاء" page: outside the TV rotation, opened from the reps sales page (behind the middleware like the dashboard)
export const metadata: Metadata = {
  title: "العملاء - الصفوة",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function Page() {
  const share = await pageShare();
  const page = (
    <ShareScopeProvider share={share} viewer={share ? null : await pageViewerInfo()}>
      <CustomersPage />
    </ShareScopeProvider>
  );
  return share ? page : <ViewAsGuard start={pageViewAs()}>{page}</ViewAsGuard>;
}
