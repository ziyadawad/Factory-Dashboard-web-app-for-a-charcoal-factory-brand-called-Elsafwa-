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
| الداشبورد - reading and deciding | `/api/sales/order-requests` (الباسورد أو لينك `sales`) |
| الإعدادات - settings | `prices.orders` في `config/dashboard.config.ts` |

- **السعر**: السيرفر بيحسب الأسعار والإجمالي من جديد. لو السعر اتغير والصفحة قديمة، العميل بيشوف الإجمالي الجديد ويبعت تاني.
- **الخط**: من `customers.areaRoutes` (نفس خريطة العملاء). منطقة مش معروفة = "مناطق أخرى". الشوارع والأسامي اللي في
  `prices.orders.hiddenAreas` مش بتظهر في القايمة، بس لسه بتتعرف لو العميل كتبها.
- **الحد**: `perHour` (5) طلبات في الساعة من نفس الـ IP، في جدول `login_attempts` بمفتاح `order:<ip>`.
- **الحالة**: `new` ← `handled` / `cancelled`، ومين وإمتى في `handled_by` / `handled_at`. لينك `sales` بيعلّم "اتنفذ" بس
  (وبيتسجل `share:sales`)، والإلغاء من الداشبورد الرئيسي.
- رقم الموبايل مش بيتكتب في لوج السيرفر. The phone number is never written to the server logs.
