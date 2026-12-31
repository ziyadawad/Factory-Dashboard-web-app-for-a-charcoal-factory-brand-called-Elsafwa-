import type { RawMaterials } from "./types";

// 📦 أرصدة المخازن: مصدر واحد لصفحة «أرصدة المخازن» و«عرض المخازن». كل رقم = رصيد ERPNext (Bin) في مخزن واحد مكتوب اسمه
// The stock board: one source for the stock page and the control page's view. Every number = the ERPNext Bin of one named warehouse
export const STOCK_BOARD_API = "/api/stock/board";
export interface BoardCard {
  code: string;
  name: string;
  unit: string;
  qty: number; // في مخزن القسم بس - in the section's warehouse only
  min: number; // أقل منه = «محتاج نزوّد» - below it the card asks for more
}
export interface BoardSection { warehouse: string; title: string; cards: BoardCard[] }
export interface StockBoard {
  packaged: BoardSection;
  sacks: BoardSection;
  retail: BoardSection;
  raw: RawMaterials;
  rawMore: { title: string; section: BoardSection }[]; // باقي الخامات اللي عليها رصيد، قسم لكل مخزن - the other raw items in stock, a group per warehouse
}
// الباكت والشيكارة والكيس والكرتونة بيبانوا عدد صحيح لفوق (37.8 ← 38). الطن والكيلو زي ما هم
// Packets, sacks, bags and cartons show as a whole number rounded up (37.8 → 38); tons and kilos stay as they are
export const countUp = (n: number, unit: string) => (/باكت|شيكار|كيس|كرتون/.test(unit) ? Math.ceil(Math.round(n * 1000) / 1000) || 0 : n);
