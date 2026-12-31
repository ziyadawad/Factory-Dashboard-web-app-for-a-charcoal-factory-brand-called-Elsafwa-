"use client";

// 🧾 الإيصال الحراري 80 مم كصورة واحدة (نفس رسمة الطباعة)، للسيرفر وهو بيبعت الفاتورة على الواتساب
// The 80 mm thermal receipt as one picture (the printing's own drawing), for the server when it sends an invoice on WhatsApp
import { useEffect, useState } from "react";
import { renderReceipt } from "@/lib/rep-print";
import type { RepReceipt } from "@/lib/rep-types";

export default function ReceiptPicture({ receipt }: { receipt: RepReceipt }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    renderReceipt(receipt, 80)
      .then((c) => setSrc(c.toDataURL("image/png")))
      .catch((e) => (console.error("[factory-wa] picture:", e), setFailed(true)));
  }, [receipt]);
  if (failed) return <p data-receipt-error>الصورة ما اترسمتش</p>;
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img data-receipt-picture src={src} alt="" /> : null;
}
