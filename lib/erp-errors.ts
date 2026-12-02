// أخطاء ERPNext بالعربي الواضح (للتاب "⚠ متسجلش في السيستم" وللرسايل) - ERPNext errors in plain Arabic (for the
// "not written" tab and the toasts). الرسالة الأصلية بتفضل في الآخر بين قوسين لو مش متترجمة كلها - the raw text is kept when not fully translated

const DOCTYPE_AR: Record<string, string> = {
  Customer: "العميل (Customer)",
  Address: "العنوان (Address)",
  Contact: "الموبايل (Contact)",
  Territory: "المنطقة (Territory)",
  "Sales Person": "المندوب (Sales Person)",
  "Customer Group": "نوع العميل (Customer Group)",
};
const PERM_AR: Record<string, string> = { write: "Write", create: "Create", read: "Read", delete: "Delete", submit: "Submit", cancel: "Cancel" };
const dt = (name: string) => DOCTYPE_AR[name.trim()] ?? name.trim();

export function erpErrorAr(raw: unknown): string {
  const text = (raw instanceof Error ? raw.message : String(raw ?? ""))
    .replace(/^ERPNext \/api\/[^:]+: /, "")
    .replace(/<[^>]+>/g, "")
    .trim();
  if (!text) return "خطأ غير معروف";
  // قفل الداشبورد نفسه (رسالته عربي من الأول) - the dashboard's own lock (already Arabic)
  if (text.startsWith("🔒")) return text;
  // رسالة عربي من الداشبورد (زي "مش رقم موبايل") - an Arabic message from the dashboard itself
  if (/[\u0600-\u06FF]/.test(text) && !/Error|HTTP \d|Exception|Traceback/.test(text)) return text;

  // مفيش صلاحية: "Insufficient Permission for Address" / "No permission for Contact" / "Not permitted" / "You do not have enough permissions to complete the action"
  const perm =
    /(?:Insufficient Permission|No permission|not permitted)\s*(?:to|for)?\s*(write|create|read|delete|submit|cancel)?\s*(?:for|on)?\s*([A-Z][A-Za-z ]+?)(?:\s*[:.,)]|$)/i.exec(text) ??
    /User .*? does not have doctype access via role permission for document (\w[\w ]+)/i.exec(text);
  if (perm) {
    const kind = perm.length > 2 ? PERM_AR[(perm[1] ?? "").toLowerCase()] ?? "Write" : "Read";
    const doc = perm.length > 2 ? perm[2] : perm[1];
    if (doc) return `مفيش صلاحية ${kind} على ${dt(doc)} ليوزر الداشبورد في ERPNext`;
  }
  if (/HTTP 403|PermissionError|not have enough permissions/i.test(text)) {
    const doc = /\b(Customer|Address|Contact|Territory|Sales Person)\b/.exec(text)?.[1];
    return `مفيش صلاحية على ${doc ? dt(doc) : "المستند ده"} ليوزر الداشبورد في ERPNext`;
  }
  // لينك لحاجة مش موجودة: "Could not find Territory: X" / "Territory X not found"
  const link = /Could not find (?:Row #\d+: )?([A-Z][A-Za-z ]+?):\s*([^,.\n]+)/i.exec(text) ?? /([A-Z][A-Za-z ]+?)\s+(.+?)\s+not found/i.exec(text);
  if (link) {
    const doc = link[1].trim();
    const what = link[2].trim().replace(/\)+$/, "");
    if (/^Territory$/i.test(doc)) return `المنطقة مش موجودة في ERPNext: ${what}`;
    if (/^Customer Group$/i.test(doc)) return `نوع العميل مش موجود في ERPNext: ${what}`;
    if (/^Sales Person$/i.test(doc)) return `المندوب مش موجود في ERPNext: ${what}`;
    if (/^Customer$/i.test(doc)) return `العميل مش موجود في ERPNext (ممكن اتمسح أو اتغير اسمه): ${what}`;
    return `${dt(doc)} مش موجود في ERPNext: ${what}`;
  }
  if (/DuplicateEntryError|Duplicate entry|already exists/i.test(text)) {
    const what = /(?:Customer|Name)\s+([^ ]+.*?)\s+already exists/i.exec(text)?.[1];
    return `الاسم موجود قبل كده في ERPNext${what ? `: ${what}` : ""} — اختار اسم تاني`;
  }
  if (/MandatoryError|Mandatory fields required|Value missing for/i.test(text)) {
    const fields = /(?:required in [^:]+:|Value missing for [^:]+:)\s*(.+)$/i.exec(text)?.[1];
    return `ناقص خانة إجبارية في ERPNext${fields ? `: ${fields.trim().replace(/\)+$/, "")}` : ""}`;
  }
  if (/TimestampMismatchError|has been modified after you have opened it/i.test(text)) return "حد عدّل العميل في ERPNext في نفس الوقت — اضغط «🔁 إعادة التسجيل»";
  if (/is a group node|group node|Group type Customer Group|non-group Customer Group/i.test(text)) return "نوع العميل في ERPNext مجموعة رئيسية (Group) — ERPNext مش بيحفظ عميل فيها؛ غيّر نوعه من ERPNext";
  if (/LinkExistsError|is linked with/i.test(text)) return "مينفعش — عليه مستندات مربوطة في ERPNext";
  if (/no answer|request failed|timed? ?out|ECONNRESET|fetch failed|HTTP 5\d\d|HTTP 429|not JSON|Cloudflare/i.test(text)) return "ERPNext مش بيرد دلوقتي — اضغط «🔁 إعادة التسجيل» بعد شوية";
  if (/HTTP 401/i.test(text)) return "مفتاح يوزر الداشبورد في ERPNext اترفض (اتغير أو اليوزر اتقفل)";
  if (/ValidationError|InvalidPhoneNumber|Invalid/i.test(text)) return `ERPNext رفض القيمة: ${text.replace(/^.*?(?:ValidationError|Error)\)?:?\s*/i, "").slice(0, 160)}`;
  // مش متترجمة: الرسالة زي ما هي - not translated: the raw message
  return `ERPNext رفض: ${text.slice(0, 180)}`;
}

// غلط متخزن (ممكن يكون فيه كذا جزء "الخانة: الرسالة" بينهم " · ") بالعربي - a stored error (maybe several "field: message" parts) in Arabic
export function storedErrorAr(stored: string): string {
  return stored
    .split(" · ")
    .map((part) => {
      const m = /^([؀-ۿ][؀-ۿ /]*?):\s*(.+)$/.exec(part.trim());
      return m ? `${m[1]}: ${erpErrorAr(m[2])}` : erpErrorAr(part);
    })
    .join(" · ");
}
