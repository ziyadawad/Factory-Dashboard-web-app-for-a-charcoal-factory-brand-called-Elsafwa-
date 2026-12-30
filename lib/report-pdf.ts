// 📄 ورق التقارير ← PDF على السيرفر: كروم من غير شاشة بيفتح /report-paper (بتوقيع قصير العمر) ويطبعها. نفس الورق اللي بيتفتح في الصفحة
// The report papers → a PDF on the server: a headless Chrome opens /report-paper (short-lived signature) and prints it. The very papers the page shows
import { paperUrl, type PaperAsk } from "./paper-sign";

async function browser() {
  const { chromium } = await import("playwright-core");
  // على Vercel: كروم المضغوط بتاع السيرفرات. على الجهاز: كروم المتسطب - on Vercel the packed server build; locally the installed Chrome
  if (!process.env.VERCEL) return chromium.launch({ channel: "chrome", headless: true });
  const packed = (await import("@sparticuz/chromium")).default;
  return chromium.launch({ args: packed.args, executablePath: await packed.executablePath(), headless: true });
}
export async function reportPdf(origin: string, a: PaperAsk): Promise<{ pdf: Buffer; pages: number }> {
  const b = await browser();
  try {
    const page = await b.newPage({ viewport: { width: 1280, height: 1200 } });
    await page.goto(paperUrl(origin, a), { waitUntil: "load", timeout: 45_000 });
    const error = await page.locator("[data-paper-error]").first().textContent({ timeout: 500 }).catch(() => null);
    if (error) throw new Error(error);
    const pages = await page.locator("[data-paper-sheet]").count();
    if (!pages) throw new Error("التقرير فاضي");
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(Array.from(document.images).map((i) => (i.complete ? null : new Promise((ok) => (i.onload = i.onerror = ok)))));
    });
    // ستايل الطباعة العام بيخبي كل حاجة برّه كشوف الطباعة، والورق ده بيتطبع زي ما هو على الشاشة - the app's print styles hide everything but its own sheets; this paper prints as on screen
    await page.emulateMedia({ media: "screen" });
    return { pdf: await page.pdf({ preferCSSPageSize: true, printBackground: true }), pages };
  } finally {
    await b.close().catch(() => undefined);
  }
}
