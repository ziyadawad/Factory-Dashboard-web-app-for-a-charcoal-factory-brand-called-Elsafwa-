// ⚙️ أشكال بيانات صفحة «إدارة المصنع» (السيرفر والصفحة) - the control page's data shapes (server and page)
import type { ActionId, ControlSettings, SectionId, UserControl } from "./perms";
import type { ScreenId } from "./access";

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
export type MessageLink = { type: "invoice" | "customer" | "page" | "load"; id: string; label: string; url?: string };
export interface ControlMessage {
  id: number;
  thread: number; // أول رسالة في المحادثة - the conversation's first message
  sender: string;
  senderName: string;
  recipients: string[];
  body: string;
  link: MessageLink | null;
  reads: Record<string, string>; // مين قراها وإمتى - who read it, and when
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
  item?: string; // ⚖️ شكاير وخشب: اسم الصنف ووحدة السعر ده (كارت واحد لكل صنف) - sacks and wood: the item and this price's unit (one card per item)
  unit?: string;
  blocked?: string | null; // ليه مينفعش يتحطله سعر دلوقتي - why a price can't be set now
}
export interface PricesPayload {
  today: string;
  tomorrow: string;
  list: string; // اسم قايمة ERPNext - the ERPNext list's name
  targets: PriceTarget[];
  retail: PriceTarget[]; // 🏪 أسعار الكيس، وشكاير المصنع (السعر 0 = لسه متحطش) - the bag prices and the factory's sacks (a 0 price = not set yet)
  retailNote: string | null; // أسعار الكيس والشكاير متقرتش - the bag and sack prices couldn't be read
}
export interface PricePreview {
  title: string;
  from: string;
  rows: { label: string; before: number; after: number }[];
  erp: { code: string; before: number | null; after: number; state: "insert" | "same" | "conflict" }[];
  warnings: string[];
  problem: string | null;
}
