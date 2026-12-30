"use client";

// 🏭🖨️ الطباعة الحرارية لتطبيق المصنع: نفس طباعة المناديب (lib/rep-print: نفس الشكل ونفس الأوامر) على بلوتوث / COM / USB. مش متوصلة = رسالة
// واضحة، وعمرها ما بتفتح شباك المتصفح لوحدها
// The factory app's thermal printing: the reps' own engine (lib/rep-print: same layout, same commands) over Bluetooth / COM / USB. Not connected =
// a clear message; it never opens the browser's print dialog by itself
import { useEffect } from "react";
import { loadPrintSettings } from "./factory-print";
import {
  bluetoothOff, connectPrinterEarly, connectSavedPrinter, loadPaper, loadPrinter, NoPrinterError, pickPrinter, type PrinterKind, printerStatus, printReceipt, setFactoryPrinting,
  watchBluetooth, watchPorts,
} from "./rep-print";
import type { RepReceipt } from "./rep-types";

export const PRINTER_OFF = "الطابعة مش متوصلة — وصّلها";
const WAIT_MS = 9_000; // المحفوظة بتاخد كام ثانية ترد - how long the saved printer gets to answer

// نرجع للطابعة المحفوظة، ولو مردتش في وقتها = مش متوصلة - reconnect the saved printer; no answer in time = not connected
async function ready(): Promise<void> {
  if (printerStatus().phase === "connected") return;
  const saved = loadPrinter();
  if (!saved) throw new NoPrinterError(PRINTER_OFF);
  if (saved.kind === "bluetooth" && (await bluetoothOff())) throw new NoPrinterError("البلوتوث مقفول 📴 — افتحه من الجهاز وحاول تاني");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([connectSavedPrinter(), new Promise((_, fail) => (timer = setTimeout(() => fail(new Error("no answer")), WAIT_MS)))]);
  } catch (e) {
    console.warn("[print] saved printer:", e);
    throw new NoPrinterError(PRINTER_OFF);
  } finally {
    clearTimeout(timer);
  }
}

export async function printThermal(r: RepReceipt): Promise<void> {
  await ready();
  await printReceipt(r, loadPaper(), loadPrintSettings().note.trim());
}

// وصّل طابعة جديدة (من الضغطة نفسها) - connect a new printer (from the tap itself)
export async function connectFactoryPrinter(kind: PrinterKind) {
  try {
    return await pickPrinter(kind);
  } catch (e) {
    // ويندوز بيحجز طابعة الـ USB اللي ليها تعريف - Windows keeps a USB printer that has a driver to itself
    if (kind === "usb" && e instanceof Error && (e.name === "SecurityError" || /access denied|unable to claim/i.test(e.message)))
      throw new NoPrinterError("ويندوز ماسك طابعة الـ USB دي بالتعريف بتاعها — وصّلها بلوتوث، أو اطبع عليها من «طباعة عادية من المتصفح»");
    throw e;
  }
}

// 🔁 يرجع لوحده: أول ما التطبيق يفتح، لما يرجع قدام، لما الطابعة / البلوتوث يرجعوا، وكل 30 ثانية وهي واقعة
// Reconnects by itself: when the app opens, when it comes back to the front, when the printer / Bluetooth returns, and every 30 s while it is down
export function useFactoryPrinter(on: boolean) {
  useEffect(() => {
    if (!on) return;
    setFactoryPrinting(true);
    const go = () => document.visibilityState === "visible" && printerStatus().phase === "off" && connectPrinterEarly();
    go();
    const id = setInterval(go, 30_000);
    document.addEventListener("visibilitychange", go);
    window.addEventListener("focus", go);
    const offBt = watchBluetooth(go);
    const offPorts = watchPorts(go);
    return () => {
      setFactoryPrinting(false);
      clearInterval(id);
      document.removeEventListener("visibilitychange", go);
      window.removeEventListener("focus", go);
      offBt();
      offPorts();
    };
  }, [on]);
}
