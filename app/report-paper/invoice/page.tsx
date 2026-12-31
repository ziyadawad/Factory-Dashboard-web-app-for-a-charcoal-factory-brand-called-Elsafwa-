import { notFound } from "next/navigation";
import ReceiptPicture from "@/components/rep/ReceiptPicture";
import { cairoToday } from "@/lib/cairo-day";
import { rowReceipt } from "@/lib/factory-wa";
import { paperAllowed } from "@/lib/paper-sign";

export const dynamic = "force-dynamic";
export const metadata = { title: "فاتورة", robots: { index: false, follow: false } };

// 🔒 إيصال فاتورة مصنع للسيرفر نفسه وهو بيعمل صورة الواتساب: من غير توقيع سليم (3 دقايق) = الصفحة مش موجودة
// A factory invoice's receipt for the server's own WhatsApp picture: without a valid signature (3 minutes) the page doesn't exist
export default async function ReceiptPaperPage({ searchParams: p }: { searchParams: Record<string, string | undefined> }) {
  const ask = { report: p.report ?? "", day: p.day ?? "", employee: p.employee ?? "" };
  if (ask.report !== "factory-invoice" || ask.day !== cairoToday() || !/^\d+$/.test(ask.employee) || !paperAllowed(ask, p.exp ?? "", p.sig ?? "")) notFound();
  const receipt = await rowReceipt(Number(ask.employee));
  if (!receipt) notFound();
  return <ReceiptPicture receipt={receipt} />;
}
