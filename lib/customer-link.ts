// من فاتورة / دفعة لتفاصيل العميل في صفحة «👥 العملاء»، والرجوع لنفس المكان بعد ما تتقفل.
// في الذاكرة بس (التنقل جوه الأبلكيشن): بعد الريفريش أو في تاب جديد مفيش رجوع، واللوحة بتتقفل عادي
// From an invoice / payment to the customer's details on the customers page, and back to the same place when closed.
// In memory only (in-app navigation): after a reload or in a new tab there is no way back and the panel just closes
import type { RepInvoice } from "./types";

// لوحة المندوب اللي الفاتورة اتفتحت منها - the rep panel the invoice was opened from
export type RepPanelPlace = {
  rep: string;
  view: string;
  tab: "days" | "debt";
  openDay: string | null;
  query: string;
  picked: string | null;
  allMonths: boolean;
  invoice: RepInvoice | null;
};
export type CustomerReturn = { customer: string; repPanel?: RepPanelPlace };

let saved: CustomerReturn | null = null;
// علامة على خانة الفاتورة في تاريخ المتصفح: بتبقى الحالية في الرجوع الحقيقي بس (مش 🏠 ولا لينك تاني). مش popstate، لأن
// الداشبورد بيترسم قبل ما الحدث يوصل - a mark on the invoice's own history entry: it is current again only after a real
// "back" (not 🏠 or another link). Not popstate: the dashboard is already rendered before that event arrives
export const rememberReturn = (place: CustomerReturn) => {
  saved = place;
  window.history.replaceState({ ...window.history.state, customerReturn: true }, "");
};
export const peekReturn = () => saved;
export const returningPlace = () =>
  typeof window !== "undefined" && (window.history.state as { customerReturn?: boolean } | null)?.customerReturn ? saved : null;
export const forgetReturn = () => {
  saved = null;
};

// الاسم بيتبعت عشان لو العميل مش في القايمة البحث يتملي بيه - the name fills the search box when the id isn't in the list
export const customerHref = (id: string, name: string) => `/customers?customer=${encodeURIComponent(id)}&name=${encodeURIComponent(name)}`;
