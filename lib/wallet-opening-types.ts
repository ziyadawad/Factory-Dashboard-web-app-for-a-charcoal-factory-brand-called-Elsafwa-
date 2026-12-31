// ➕ رصيد افتتاحي: الأنواع المشتركة - an opening balance: the shared types
import type { EntryAccount } from "./treasury-entry-types";
export type OpeningTarget = { kind: "wallet" | "box"; id: string }; // رقم حساب المحفظة / المندوب (أو المصنع) - the wallet's account number / the rep (or the factory)
export interface OpeningOptions {
  today: string;
  min: string | null; // خزن المناديب: مش قبل بدايتها - the boxes: not before their start
  account: string;
  balance: number;
  accounts: EntryAccount[];
}
export interface OpeningPreview {
  date: string;
  amount: number;
  debit: string;
  credit: string;
  party: string | null;
  note: string;
  target: { before: number; after: number };
  from: { before: number; after: number };
  warnings: string[];
}
export interface OpeningResult { name: string; url: string }
