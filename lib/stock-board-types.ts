import type { RawMaterials } from "./types";

// 📦 أرصدة المخازن: مصدر واحد لصفحة «أرصدة المخازن» و«عرض المخازن». كل رقم = رصيد ERPNext (Bin) في مخزن واحد مكتوب اسمه
// The stock board: one source for the stock page and the control page's view. Every number = the ERPNext Bin of one named warehouse
export const STOCK_BOARD_API = "/api/stock/board";
export interface BoardCard {
  code: string;
  name: string;
  unit: string;
  qty: number; // في مخزن القسم بس - in the section's warehouse only
  others: { warehouse: string; title: string; qty: number }[]; // نفس الصنف في مخازن تانية (من غير القطاعي والعربيات) - the same item elsewhere (retail and vans have their own sections)
  low: boolean;
}
export interface BoardSection { warehouse: string; title: string; cards: BoardCard[] }
export interface BoardVan { warehouse: string; title: string; person: string; packets: number; cartons: number; sacks: number; van: boolean }
export interface StockBoard {
  packaged: BoardSection;
  sacks: BoardSection;
  retail: BoardSection;
  vans: BoardVan[];
  raw: RawMaterials;
  rawAt: { wood: string; packaging: string }; // المخازن اللي أرقام الخامات منها - the warehouses the raw numbers come from
}
