// 🆕 العملاء الجدد من تطبيق المناديب: الأنواع + حساب العمولة + المسافة (من غير import من السيرفر عشان الصفحة والسيرفر يستخدموه)
// New customers from the reps' app: types + the commission rule + the distance (no server imports: the page and server share it)
import { dashboardConfig } from "@/config/dashboard.config";

export const NEW_CUSTOMERS = dashboardConfig.newCustomers;
// الجدول في Neon (التجارب بتستخدم جدول لوحدها) - the Neon table (tests use their own)
export const NEW_CUSTOMERS_TABLE = /^[a-z_]{3,40}$/.test(process.env.NEW_CUSTOMERS_TABLE ?? "") ? process.env.NEW_CUSTOMERS_TABLE! : "rep_new_customers";

export type NewCustomerStatus = "pending" | "approved" | "rejected";
export const STATUS_TEXT: Record<NewCustomerStatus, string> = {
  pending: "⏳ عميل جديد - مستني التأكيد",
  approved: "✅ عميل جديد - اتأكد",
  rejected: "❌ مرفوض كعميل جديد",
};
export interface GeoPoint {
  lat: number;
  lng: number;
}
export interface NearCustomer {
  id: string;
  name: string;
  meters: number;
}
export interface NewCustomerRecord {
  id: number;
  customerId: string;
  name: string;
  phone: string | null;
  area: string;
  address: string;
  type: string;
  repId: string;
  repName: string;
  gps: GeoPoint & { accuracy: number; at: string };
  near: NearCustomer[]; // عملاء متسجلين قريبين جداً وقت التسجيل - customers registered very close, when he was created
  createdAt: string; // ISO
  status: NewCustomerStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  reason: string;
}
export interface FirstSale {
  invoice: string;
  date: string;
  sold: number; // باكت الفاتورة - the invoice's packets
  returned: number; // مرتجعها - its returns
  packets: number; // الصافي - net
  amount: number;
}
export interface NewCustomerRow extends NewCustomerRecord {
  day: string; // يوم التسجيل بالقاهرة - the Cairo day he was created
  first: FirstSale | null;
}
export interface NewCustomersPayload {
  rows: NewCustomerRow[];
  salesOk: boolean; // فواتير ERPNext وصلت - ERPNext's invoices arrived
  canDecide: boolean;
}

// 👀 بيشوفوا الصفحة والجرس (newCustomers.users). القرار للأدمن بس (بيتفحص في الـ API)
// Who sees the page and the bell. Deciding is the admin's only (checked in the API)
export const seesNewCustomers = (viewer: { name: string; legacy: boolean }) => viewer.name === "dev" || (!viewer.legacy && NEW_CUSTOMERS.users.includes(viewer.name));

// 💰 عميل بعمولة = متسجل من startDay (بلوكيشن). الباقي مش «عميل جديد» للعمولة - eligible = created from startDay on
export const earnsCommission = (r: Pick<NewCustomerRow, "day">) => r.day >= NEW_CUSTOMERS.commissionFrom;
// العمولة لو اتأكد: باكت أول فاتورة (صافي) × السعر - the commission if approved: the first invoice's net packets × the rate
export const commissionOfFirst = (r: Pick<NewCustomerRow, "day" | "first" | "status">) =>
  r.status !== "rejected" && r.first && earnsCommission(r) ? Math.round(r.first.packets * NEW_CUSTOMERS.perPacket * 100) / 100 : 0;

export const mapsLink = (p: GeoPoint) => `https://maps.google.com/?q=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
export const mapEmbed = ({ lat, lng }: GeoPoint, d = 0.002) =>
  `https://www.openstreetmap.org/export/embed.html?bbox=${lng - d},${lat - d},${lng + d},${lat + d}&layer=mapnik&marker=${lat},${lng}`;

export function metersBetween(a: GeoPoint, b: GeoPoint): number {
  const rad = Math.PI / 180;
  const s = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(s)));
}
