// 🧯 سبب الخطأ الحقيقي بالعربي + كود قصير (عشان يتبعت للدعم) — من غير أسرار ولا تفاصيل داخلية
// The real failure reason in Arabic + a short code (to send to support) — no secrets, no internals
import { NextResponse } from "next/server";
import { NO_STORE } from "./api-auth";
import { ErpUnavailableError, ErpWriteBlocked } from "./erp";
import { RepError } from "./rep-sales";

export type ApiFailure = { error: string; code: string; status: number };
export function failureOf(e: unknown): ApiFailure {
  const text = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  if (/exceeded the quota|HTTP status 402/i.test(text)) return { error: "قاعدة البيانات (Neon) واقفة: الحصة بتاعة الخطة خلصت — لازم ترقية الخطة أو استنى التجديد", code: "NEON_QUOTA_402", status: 503 };
  if (/NeonDbError|neon|ECONNREFUSED|fetch failed.*neon/i.test(text) && !(e instanceof RepError)) return { error: "قاعدة البيانات (Neon) مش بترد", code: "NEON_DB", status: 503 };
  if (e instanceof RepError) return { error: e.message, code: `APP_${e.status}`, status: e.status };
  if (e instanceof ErpWriteBlocked) return { error: e.message, code: "ERP_LOCKED", status: 403 };
  if (e instanceof ErpUnavailableError || /no answer after|timed? ?out|TimeoutError/i.test(text)) return { error: "ERPNext مردش في الوقت — جرب تاني بعد شوية", code: "ERP_TIMEOUT", status: 504 };
  if (/HTTP 403|permission/i.test(text)) return { error: "ERPNext رفض: يوزر الداشبورد مالوش صلاحية", code: "ERP_PERMISSION", status: 502 };
  if (/HTTP (4\d\d)/.test(text)) return { error: "ERPNext رفض الطلب", code: `ERP_${/HTTP (4\d\d)/.exec(text)![1]}`, status: 502 };
  if (/HTTP 5\d\d|ERPNext/i.test(text)) return { error: "ERPNext فيه مشكلة دلوقتي", code: "ERP_5XX", status: 502 };
  return { error: "حصلت مشكلة غير متوقعة", code: "UNKNOWN", status: 500 };
}
export function failResponse(e: unknown, tag: string): NextResponse {
  const f = failureOf(e);
  console.error(`[${tag}] ${f.code}:`, e instanceof Error ? e.message.slice(0, 300) : e);
  return NextResponse.json({ error: f.error, code: f.code }, { status: f.status, headers: NO_STORE });
}
