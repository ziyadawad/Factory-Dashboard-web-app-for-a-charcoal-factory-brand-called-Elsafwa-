// ⚙️ أشكال بيانات صفحة «إدارة المصنع» (السيرفر والصفحة) - the control page's data shapes (server and page)
import type { ActionId, ControlSettings, SectionId, UserControl } from "./perms";
import type { ScreenId } from "./access";
import type { PriceMode } from "./item-modes";

export interface ControlUser {
  id: string; // username أو "rep:<id>" - a username or "rep:<id>"
  kind: "admin" | "user" | "rep";
  name: string;
  role: string;
  photo: string | null;
  color: string | null;
  login: boolean; // له باسورد / رقم سري في Vercel (من غير ما نعرضه) - has a password / PIN in Vercel (never shown)
  manager: boolean; // بيشوف إدارة المصنع في config - sees the control page in config
  primary: boolean; // الأدمن الأساسي: محدش بيغير صلاحياته - the primary admin: nobody changes these permissions
  lastLogin: string | null; // ISO
  seen: string | null; // ISO
  online: boolean;
  control: UserControl;
  screens: ScreenId[]; // الافتراضي من config - config's default
  actions: Record<ActionId, boolean>; // الافتراضي من config - config's default
  sells: string[]; // حسابات البيع الافتراضية - the default sales app accounts
}
export interface ControlPayload {
  me: string;
  admin: boolean;
  primary: boolean; // الأدمن الأساسي: المعاينة وترتيب المستخدمين - the primary admin: viewing as and the users' order
  tabs: SectionId[];
  users: ControlUser[];
  settings: ControlSettings;
}

// load = 🚚 إشعار تحميل عربية (id = المندوب، url = المستند في ERPNext)، من السيرفر بس - a van-load notice (id = the rep, url = its
// ERPNext document), made by the server only
export type MessageLink = { type: "invoice" | "customer" | "page"; id: string; label: string };
// 📢 جروبات الأدمن: كل واحد بترد عليه لوحده - the admin's broadcast groups: each person answers privately
export type MessageGroup = "all" | "users" | "reps";
export interface ControlMessage {
  id: number;
  thread: number; // أول رسالة في المحادثة - the conversation's first message
  sender: string;
  senderName: string;
  recipients: string[];
  body: string;
  link: MessageLink | null;
  reads: Record<string, string>; // مين قراها وإمتى - who read it, and when
  group: MessageGroup | null;
  at: string;
}
export interface MessagesPayload {
  me: string;
  names: Record<string, string>;
  photos?: Record<string, string | null>;
  messages: ControlMessage[]; // الأقدم الأول - oldest first
}

// ===== 💲 الأسعار - prices =====
export interface PriceTarget {
  id: string; // group:<id> | item:<code> | sack:<name> | erp:<code>
  kind: "tiers" | "single";
  title: string;
  items: { code: string; name: string; erp: number | null; erpFrom: string | null }[];
  tiers: { from: number; price: number }[]; // single = سطر واحد - single = one row
  since: string | null; // يبدأ من - effective from
  next: { from: string; tiers: { from: number; price: number }[] }[]; // اللي جاي - upcoming
  history: { from: string; prices: string; source: string }[];
  unit?: string; // وحدة السعر ده: كيلو / طن / شيكارة / كيس - this price's unit
  blocked?: string | null; // ليه مينفعش يتحطله سعر دلوقتي - why a price can't be set now
}
// 🗂️ كارت واحد لكل صنف (أو مجموعة شرايح) بكل أسعاره - one card per item (or tier group) with all its prices
export interface PriceCard {
  key: string; // كود الصنف، أو id الهدف لو مش صنف واحد - the item code, or the target's id when it isn't one item
  title: string;
  category: string;
  moved: boolean; // اتنقل من الصفحة - moved from the page
  // ⚖️ بيتباع إزاي (null = صنف بوحدة واحدة، مفيش اختيار)، والأدمن اختار ولا من أسعاره - how it is sold (null = one unit, no choice), and whether the admin chose
  mode: PriceMode | null;
  modes: PriceMode[];
  missing: string[]; // ناقصه إيه بالنسبة لطريقة بيعه (فاضي = كامل) - what its mode still lacks (empty = complete)
  code: string | null; // كود الصنف في ERPNext (null = مجموعة أو من الكونفج) - null = a group or config-only
  // on = من طريقة بيعه، وcalc = محسوب من الوحدة التانية - on = part of its mode; calc = worked out from the other unit
  prices: { unit: string; mode: "kg" | "ton" | "unit"; on: boolean; calc: number | null; target: PriceTarget }[];
  note?: string;
  places: PricePlace[]; // 📦 مكانه في لوحة الأسعار، زي أرصدة المخازن (القطاعي والرئيسي = سعر واحد) - where it sits, as on the stock board (retail and main share one price)
  unsold: boolean; // 🚫 مش للبيع - not for sale
}
export interface PricePlace { at: "retail" | "packaged" | "sacks" | "raw" | "other"; title: string; order: number }
export interface PricesPayload {
  today: string;
  tomorrow: string;
  list: string; // اسم قايمة ERPNext - the ERPNext list's name
  categories: { id: string; icon: string; label: string }[];
  cards: PriceCard[];
  units: Record<string, string[]>; // القسم ← وحدات ERPNext بتاعته - category → its ERPNext units
  retailNote: string | null; // أسعار الكيس والشكاير متقرتش - the bag and sack prices couldn't be read
}
// ➕ منتج جديد: الوحدات المتاحة لكل قسم - a new product: each category's available units
export interface NewProduct {
  key: string;
  name: string;
  category: string;
  uom: string;
  mode: PriceMode;
  prices: { kg?: number; ton?: number; unit?: number };
  photo: string | null; // data URL
}
