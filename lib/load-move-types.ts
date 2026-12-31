// 📅 أشكال نقل التحميل (السيرفر والصفحة) - the load move's shapes (server and page)
export interface LoadJobItem {
  kind: "invoice" | "collection";
  name?: string; // الفاتورة - the invoice
  id?: number; // التحصيل - the collection
  label: string;
  hold?: string; // اليوم - the day. 🔁 في يوم تاني بس اتباعت من التحميل: بتتلغي لحظات وبترجع في نفس يومها - on another day but sold from the load: off for a moment, back on its own day
  off?: boolean; // لازم تتلغي قبل ما التحميل يتحرك - must be off before the load moves
  state: "wait" | "off" | "back" | "done" | "failed"; // off = ملغية مؤقتا، back = الفاتورة رجعت ولسه دفعاتها - off for now; back = the invoice returned, its payments not yet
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
  off: string[]; // فواتير اليوم اللي هتتلغي وترجع حوالين نقل التحميل - the day's invoices taken off and put back around the load
  held: { name: string; label: string; day: string; manual: string | null }[]; // ومعاهم فواتير أيام تانية بترجع في يومها - and other days' invoices, back on their own day
  needDay: string[]; // فواتير اليوم اللي معتمدة على التحميل ومش متعلّمة - the day's invoices that depend on the load and aren't included
  crossMonth: boolean;
}
export interface LoadJob {
  id: number;
  repId: string;
  doc: string;
  bridge: string | null; // 🕰️ تحميل مؤقت من النسخة القديمة للنقل (مش بيتعمل تاني) - a temporary load from the old way of moving (never made now)
  phase: "off" | "swap" | "on" | "pay" | "rest" | null; // null = نقل قديم - an old-style move
  back: boolean; // ↩️ بيرجّع كل حاجة زي ما كانت - putting everything back
  time: string;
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
