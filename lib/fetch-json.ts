// طلب JSON بمهلة: لو السيرفر مردش في الوقت بيطلع خطأ عربي بدل "جاري التحميل" اللي مبيخلصش. المهلة بتشمل قراية الرد كله
// A JSON request with a deadline: no answer in time = an Arabic error instead of an endless loader. The deadline covers
// reading the whole body too
import { dashboardConfig } from "@/config/dashboard.config";

export class RequestError extends Error {}

export async function fetchJson<T>(url: string, timeoutMs: number): Promise<T> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  try {
    const res = await fetch(url, { cache: "no-store", signal: stop.signal });
    if (res.status === 401) {
      window.location.href = "/login";
      throw new RequestError("لازم تسجل دخول تاني");
    }
    const body = (await res.json().catch(() => {
      if (stop.signal.aborted) throw new DOMException("timeout", "AbortError");
      return null;
    })) as (T & { error?: string }) | null;
    if (!res.ok || body === null) throw new RequestError(body?.error ?? `السيرفر رجّع خطأ (${res.status})`);
    return body;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(stop.signal.aborted ? `مفيش رد من السيرفر بعد ${Math.round(timeoutMs / 1000)} ثانية` : "مفيش اتصال بالسيرفر");
  } finally {
    clearTimeout(timer);
  }
}

// بيانات الموردين (الرئيسية والصفحة ولوحة المورد بنفس المهلة، لأن الطلب مشترك) - suppliers data: the launcher, the page and the panel share the request, so also the deadline
export const suppliersFetcher = <T,>(url: string) => fetchJson<T>(url, dashboardConfig.suppliers.loadTimeoutSeconds * 1000);
