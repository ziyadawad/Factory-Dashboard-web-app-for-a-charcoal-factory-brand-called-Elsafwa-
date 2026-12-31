// 📅 أشكال نقل التحميل (السيرفر والصفحة) - the load move's shapes (server and page)
export interface LoadJobItem {
  kind: "invoice" | "collection";
  name?: string; // الفاتورة - the invoice
  id?: number; // التحصيل - the collection
  label: string;
  state: "wait" | "done" | "failed";
  now?: string; // رقمها الجديد - its new number
  error?: string;
}
export interface LoadPlan {
  doc: string;
  day: string;
  date: string;
  from: string;
  manualBy: string | null; // ✋ اتعمل يدوي في ERPNext بواسطة - made by hand in ERPNext by
  items: { code: string; qty: number }[];
  targets: LoadJobItem[]; // بترتيب التنفيذ: الفواتير وبعدها التحصيلات - in running order: the invoices, then the collections
}
export interface LoadCheck {
  problems: string[]; // أي واحدة = مفيش نقل - any = no move
  blocked: { name: string; reason: string }[];
  bridge: boolean; // محتاج تحميل مؤقت - needs a temporary load
  crossMonth: boolean;
}
export interface LoadJob {
  id: number;
  repId: string;
  doc: string;
  bridge: string | null;
  newDoc: string | null;
  day: string;
  date: string;
  crossOk: boolean;
  manualOk: boolean;
  items: LoadJobItem[];
  status: "open" | "done" | "failed" | "dropped";
  note: string | null;
  by: string;
}
