import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import ViewAsShell from "@/components/view-as/ViewAsShell";
import { viewAsInfo } from "@/lib/view-as-info";
import { viewAsOf } from "@/lib/view-as-server";
import { pageViewer } from "@/lib/viewer";

// 👁️ شاشة المعاينة: شريط فوق + السيستم نفسه في إطار (الداشبورد بمقاس الشاشة، وتطبيق المندوب بمقاس موبايل)
// The preview screen: a top bar + the system itself in a frame (the dashboard full size, the rep app phone size)
export const metadata: Metadata = { title: "👁️ معاينة - الصفوة", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: { to?: string | string[] } }) {
  const va = viewAsOf(cookies());
  const info = va && !va.ended ? await viewAsInfo(va, await pageViewer()) : null;
  if (!info) redirect("/?page=home");
  const to = typeof searchParams.to === "string" && /^\/(?![/\\]|view-as)[^\\\s]*$/.test(searchParams.to) ? searchParams.to : null;
  return <ViewAsShell info={info} src={info.kind === "user" && to ? to : info.url} />;
}
