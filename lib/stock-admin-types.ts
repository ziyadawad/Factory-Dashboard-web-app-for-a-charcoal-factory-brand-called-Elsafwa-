// 📦 أشكال بيانات تاب «المخزن والإنتاج» (السيرفر والصفحة) - the "stock and production" tab's data shapes (server and page)
export type WarehouseKind = "finished" | "raw" | "van" | "other";
// 📥👁️ تقسيمة الصفحة: الرئيسي (منتج تام) · القطاعي · الخامات · العربيات · تحت التسوية / التشغيل - the page's groups: main (finished), retail, raw, vans, in between
export type WarehouseGroup = "main" | "retail" | "raw" | "van" | "wip";
export interface StockWarehouse { name: string; title: string; kind: WarehouseKind; group: WarehouseGroup; url: string }
export interface StockItem { code: string; name: string; group: string; uom: string; url: string }
export interface StockBin { code: string; warehouse: string; qty: number; value: number } // value = القيمة بالتكلفة في ERPNext - at cost, from ERPNext
export interface StockPayload {
  today: string;
  warehouses: StockWarehouse[];
  items: StockItem[];
  bins: StockBin[]; // اللي فيه رصيد بس - non-zero only
  groups: string[];
  units: string[];
  priceList: string;
  can: { reco: boolean; item: boolean }; // صلاحية يوزر الداشبورد في ERPNext - the dashboard user's ERPNext rights
  erpUser: string;
}

export type StockKind = "receipt" | "issue" | "transfer" | "pack" | "split" | "reco" | "item"; // split = 🦷 شيكارة درس ← درس ناعم / خشن - the old درس into the two new items
export interface StockLineInput { code: string; qty: number; rate?: number | null }
export interface StockInput {
  kind: StockKind;
  key: string; // مفتاح العملية: نفس الضغطة عمرها ما تتسجل مرتين - the operation's key: one press never posts twice
  date: string;
  reason: string;
  warehouse?: string; // المخزن (في التحويل = منه، في التعبئة = مخزن الخامات) - the warehouse (transfer: from; packing: the materials')
  to?: string;
  items?: StockLineInput[];
  product?: { code: string; qty: number }; // التعبئة: المنتج اللي طلع - packing: the product made
  item?: { name: string; group: string; uom: string; warehouse: string; price: number | null };
}
export interface StockPreviewLine {
  code: string;
  warehouse: string;
  uom: string;
  before: number;
  after: number;
  role?: "in" | "out"; // التعبئة: خامة / منتج - packing: consumed / produced
}
export interface StockPreview {
  title: string;
  date: string;
  lines: StockPreviewLine[];
  facts: { label: string; value: string }[];
  warnings: string[];
  problem: string | null;
  manualBy: string | null; // اتعمل يدوي بواسطة - made by hand by
}
export interface StockResult { doctype: string; name: string; url: string; note?: string }

export type MoveSource = "page" | "van" | "app" | "manual";
export interface StockMoveLine { code: string; name: string; qty: number; uom: string; from: string | null; to: string | null }
// تعبئة (إنتاج أو القطاعي) · تحميل / تفريغ عربية · صرف · إضافة · تحويل · جرد · مبيعات · مرتجع · شراء · تجهيز خامات للتشغيل
// packing (production or retail filling), van load / unload, issue, receipt, transfer, count, sale, return, purchase, materials prepared for work
export type MoveKind = "fill" | "load" | "unload" | "issue" | "receipt" | "transfer" | "count" | "sale" | "return" | "buy" | "prep";
export interface StockMove {
  doctype: "Stock Entry" | "Stock Reconciliation" | "Sales Invoice" | "Purchase Invoice";
  kind: MoveKind;
  who: string; // مين عملها - who made it
  party: string | null; // العميل / المورد - the customer / supplier
  name: string;
  url: string;
  type: string; // نوع ERPNext - the ERPNext type
  date: string;
  time: string;
  created: string;
  status: "ok" | "cancelled";
  source: MoveSource;
  owner: string;
  note: string;
  amendedFrom: string | null;
  replacedBy: string | null;
  lines: StockMoveLine[];
  noEdit: string | null; // ليه مينفعش يتعدل من هنا - why it can't be edited here
  noCancel: string | null;
}
export interface StockMoves { moves: StockMove[]; from: string; to: string; today: string; maxDays: number }
export interface StockRecipe { from: string; date: string; warehouse: string; to: string; costCenter: string | null; perUnit: { code: string; qty: number }[] }
export interface StockDocLine { idx: number; code: string; name: string; uom: string; qty: number; from: string | null; to: string | null }
export interface StockDoc { doctype: string; name: string; date: string; type: string; note: string; lines: StockDocLine[] }
export type StockChange =
  | { action: "cancel"; doctype: string; name: string; key: string; reason: string }
  | { action: "edit"; doctype: string; name: string; key: string; reason: string; date: string; qtys: Record<string, number> };
