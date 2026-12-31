"use client";

// 🔔 إشعار الجهاز (Windows / الموبايل) والداشبورد مفتوح حتى لو التاب مش قدامه. بيتفعّل بضغطة من الجرس، ومن غيره الصوت والكارت شغالين
// A device notification while the dashboard is open, even in a background tab. Turned on with a press in the bell; the chime and card work without it
export const noticeState = (): "on" | "ask" | "off" => (typeof Notification === "undefined" || Notification.permission === "denied" ? "off" : Notification.permission === "granted" ? "on" : "ask");
export const askNotice = async (): Promise<boolean> => (await Notification.requestPermission().catch(() => "denied")) === "granted";
export function deviceNotice(title: string, body: string, tag: string) {
  if (noticeState() !== "on") return;
  try {
    const n = new Notification(title, { body, tag, dir: "rtl", lang: "ar" });
    n.onclick = () => (window.focus(), n.close());
  } catch {} // موبايل أندرويد بيمنعها من غير service worker - Android refuses it without a service worker
}
