// 📤 تقرير يومي واحد: عمل الـ PDF ووضعه في طابور الواتساب. لوحده عشان كروم يتشحن مع مسار واحد بس (/api/daily-reports/run)
// One daily report: making its PDF and queueing it for WhatsApp. On its own so Chrome ships with a single route only (/api/daily-reports/run)
import { cairoTimeOf, cairoToday } from "./cairo-day";
import { agentState, DAILY_TABLE as T, DailyError, dailyQuery as q, MAX_TRIES } from "./daily-reports";
import { dailyDef, fileNameOf } from "./daily-reports-types";
import { archived, generate, saveSnapshot, savedSnapshot } from "./ready-reports-store";
import { reportPdf } from "./report-pdf";
import { queueDocument } from "./wa-send";

export async function runDaily(id: number, manual: boolean, origin: string): Promise<{ title: string; file: string; group: string }> {
  const day = cairoToday();
  if (manual && (await agentState()) !== "on") throw new DailyError("برنامج الواتساب على كمبيوتر الـ IT مش متوصل أو محتاج تحديث عشان يبعت ملفات", 409);
  // اللي بيحجز الصف هو بس اللي بيبعت، و«ابعت دلوقتي» مبيلغيش ميعاد النهارده - only whoever claims the row sends it; "send now" doesn't cancel today's time
  const [r] = manual
    ? await q(`UPDATE ${T} SET status = 'running', error = NULL, tries = ${MAX_TRIES}, claimed_at = now() WHERE id = $1 AND NOT (status = 'running' AND claimed_at > now() - interval '100 seconds') RETURNING *`, [id])
    : await q(
        `UPDATE ${T} SET status = 'running', error = NULL, tries = CASE WHEN last_day = $2 THEN tries + 1 ELSE 1 END, last_day = $2, claimed_at = now()
         WHERE id = $1 AND is_on AND at_time <= $3 AND NOT (status = 'running' AND claimed_at > now() - interval '100 seconds')
           AND (last_day IS DISTINCT FROM $2 OR (status IN ('failed', 'running') AND tries < ${MAX_TRIES} AND claimed_at < now() - interval '110 seconds')) RETURNING *`,
        [id, day, cairoTimeOf(new Date()).slice(0, 5)]
      );
  if (!r) throw new DailyError("التقرير بيتعمل دلوقتي أو اتبعت", 409);
  const title = dailyDef(r.report)?.title ?? String(r.report);
  const file = fileNameOf(String(r.file_name), day);
  try {
    const { pdf } = await makePdf(origin, String(r.report), day, (r.employee as { id: string } | null)?.id ?? "");
    const outbox = await queueDocument({ groupId: String(r.group_id), fileName: file, mime: "application/pdf", body: pdf });
    await q(`UPDATE ${T} SET status = 'queued', outbox_id = $2 WHERE id = $1`, [id, outbox]);
  } catch (e) {
    const message = (e instanceof Error ? e.message : "حصل خطأ").slice(0, 300);
    await q(`UPDATE ${T} SET status = 'failed', error = $2 WHERE id = $1`, [id, message]).catch(() => undefined);
    throw new DailyError(`${title}: ${message}`, 502);
  }
  return { title, file, group: String(r.group_name) };
}
export async function makePdf(origin: string, report: string, day: string, employee: string) {
  // أرقام المبيعات بتتحسب من ERPNext دلوقتي؛ لو مردش، المحفوظ من شوية أحسن من مفيش - sales numbers come fresh from ERPNext; if it is down, a saved set beats nothing
  if (report.startsWith("sales:") && archived(day)) {
    const have = await savedSnapshot(day);
    if (!have || Date.now() - Date.parse(have.generatedAt) > 10 * 60_000)
      await generate(day, "auto").then(saveSnapshot).catch((e) => {
        if (!have) throw e;
      });
  }
  return reportPdf(origin, { report, day, employee });
}
