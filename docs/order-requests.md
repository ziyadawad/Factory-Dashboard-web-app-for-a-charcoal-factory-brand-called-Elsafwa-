# طلبات العملاء من صفحة الأسعار (Order requests)

العميل بيختار الكميات من `/prices` ويبعت طلب، والطلب بيظهر في الداشبورد: مبيعات المناديب ← **🛎️ الطلبات**.
صندوق وارد بس: **مفيش أي حاجة بتتعمل في ERPNext** ومفيش مسح (التاريخ بيفضل).
A customer picks quantities on `/prices` and sends a request; it appears on the dashboard's rep sales page under
**🛎️ الطلبات**. It is an inbox only: **nothing is created in ERPNext** and nothing is deleted.

| الحاجة | المكان |
| --- | --- |
| الأصناف والأسعار (نفس الصفحة والسيرفر) - items and prices | `lib/order-catalog.ts` |
| الحفظ والمراجعة - validation and storage | `lib/order-requests.ts`، جدول Neon `order_requests` (بيتعمل لوحده) |
| قواعد الفورم والسيرفر - rules shared by form and server | `lib/order-rules.ts` |
| الإرسال (عام، POST بس) - sending (public, POST only) | `/api/order-requests` |
| التتبع (عام) - tracking (public) | `GET /api/order-requests/track?phone=&order=` |
| إلغاء العميل (عام) - customer cancel (public) | `POST /api/order-requests/cancel` `{ phone, order }` |
| الداشبورد - reading and deciding | `/api/sales/order-requests` (الباسورد أو لينك `sales`) |
| الإعدادات - settings | `prices.orders` في `config/dashboard.config.ts` |

- **السعر**: السيرفر بيحسب الأسعار والإجمالي من جديد. لو السعر اتغير والصفحة قديمة، العميل بيشوف الإجمالي الجديد ويبعت تاني.
- **الخط**: من `customers.areaRoutes` (نفس خريطة العملاء). منطقة مش معروفة = "مناطق أخرى". الشوارع والأسامي اللي في
  `prices.orders.hiddenAreas` مش بتظهر في القايمة، بس لسه بتتعرف لو العميل كتبها.
- **الحد**: `perHour` (5) طلبات في الساعة من نفس الـ IP، في جدول `login_attempts` بمفتاح `order:<ip>`.
- **رقم الطلب**: العميل بيشوف رقم عشوائي زي `SF-7K3Q9` (عمود `code`)، والرقم الداخلي `id` للداشبورد بس.
  The customer sees a random number like `SF-7K3Q9`; the internal `id` is for the dashboard only.
- **الحالة**: `new` (📝 اتبعت) ← `confirmed` (✅ اتأكد) ← `shipping` (🚚 في الطريق، ومعاها `rep`) ← `delivered` (📦 اتسلّم)،
  أو `cancelled` (❌ ومعاها `reason` و`cancelled_by` = `customer` / `dashboard`). كل مرحلة ليها وقتها (`confirmed_at`،
  `shipped_at`، `delivered_at`، `cancelled_at`)، وآخر تغيير في `handled_by` / `handled_at`. مفيش رجوع لورا. لينك `sales`
  بيغيّر الحالة بس من غير إلغاء (وبيتسجل `share:sales`). الطلبات القديمة "handled" بقت `confirmed`.
- **التتبع على /prices** ("🛒 اطلب / تابع طلبك" ← "📦 طلباتي"): الطلبات اللي اتبعتت من الموبايل ده محفوظة فيه
  (`localStorage` `elsafwa:my-orders`)، ومن موبايل تاني لازم **رقم الموبايل + رقم الطلب مع بعض**. الرد من غير اسم ولا موبايل
  ولا عنوان، وأي غلط = نفس الرسالة "مش لاقيين طلب بالبيانات دي". الحد لكل IP: 60 بحث في 10 دقايق، و10 محاولات غلط في 30
  دقيقة (`login_attempts` بمفاتيح `track:<ip>` / `trackmiss:<ip>`). العميل يلغي بس وهو لسه "اتبعت".
  Tracking needs the phone AND the order number; the reply has no name, phone or address; any mismatch gives the same
  message; per IP: 60 lookups / 10 min and 10 misses / 30 min. A customer may cancel only while it is still "sent".
- رقم الموبايل مش بيتكتب في لوج السيرفر. The phone number is never written to the server logs.
