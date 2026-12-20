# لينكات المشاركة (Share links) — `/link/<scope>-<random>`

لينك من غير باسورد بيفتح صفحات نطاق واحد بس، **قراية بس**. الباسورد العادي و`/operator` و`/rep` زي ما هما.
A password-free link that opens one scope's pages only, **read-only**. The main password, `/operator` and `/rep` are unchanged.

| النطاق (scope) | الصفحات |
| --- | --- |
| `attendance` | الحضور (من غير مرتبات ولا تقارير) |
| `operations` | الموردين، الإنتاج والأفران، أرصدة المخازن |
| `sales` | العملاء، مبيعات المناديب (ومعاها 🛎️ طلبات العملاء: قراية و"اتنفذ" بس) |
| `money` | الخزنة الرئيسية، انستا والمحافظ، الصدقات، المدينون المتنوعون |

مفيش "ملخص الشهر" في أي نطاق. No month summary in any scope.

## اللينكات - the links

- شكل اللينك: `https://elsafwadashboard.vercel.app/link/<النطاق>-<12 حرف عشوائي>`، مثلا `/link/sales-<random>`.
- بتتحفظ في متغير البيئة `SHARE_LINKS` **بس** (JSON: لينك → نطاق)، مثلا:
  `SHARE_LINKS={"attendance-<random>":"attendance","operations-<random>":"operations","sales-<random>":"sales","money-<random>":"money"}`
- `<random>` = 12 حرف وأرقام عشوائي (crypto). توليد واحد جديد:
  `node -e "const A='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';let s='';while(s.length<12){const b=require('crypto').randomBytes(1)[0];if(b<248)s+=A[b%62]}console.log(s)"`
- **عمرها ما بتتكتب في الكود ولا بتتعمل commit** (الريبو public). محلي: `.env.local`. على Vercel: Settings → Environment Variables.
- Links live only in `SHARE_LINKS` (never in the code or a commit: the repo is public).

## 🔒 إلغاء لينك - revoking a link

1. غيّر الجزء العشوائي أو امسح اللينك من `SHARE_LINKS` (في Vercel → Settings → Environment Variables → `SHARE_LINKS` → Edit، وفي `.env.local`).
2. اعمل **Redeploy** (Vercel → Deployments → آخر deployment → ⋯ → Redeploy).
3. اللينك القديم بيبطل على طول ("اللينك ده مش شغال")، حتى لو حد فاتحه: كل طلب بيتفحص.

Change the random part or remove the link in `SHARE_LINKS`, then redeploy. The old link stops at once (every request is checked).

## الحماية - how it is enforced

- صفحات اللينك تحت مساره بس: `/link/<اللينك>?page=…` و`/link/<اللينك>/customers`، وبيانات الـ API من `/link/<اللينك>/api/…`.
  الـ `middleware.ts` بيفحص اللينك مع **كل** طلب (صفحة أو API)، وبعدين السيرفر بيفحصه تاني (`lib/share.ts`).
- صفحات النطاق بس (أي صفحة تانية ← صفحة البداية بتاعته)، وAPIs النطاق بس بـ GET (أي API تاني أو أي كتابة = 403).
  `/api/dashboard` بيرجع أقسام النطاق بس، من غير كاش.
- على لينك المشاركة **دخول الباسورد متجاهَل**: المتصفح اللي داخل بالباسورد بيشوف النطاق بس على اللينك، وكل حاجة على الروابط العادية.
- مفيش كوكي للينك: لو حد كتب `/` أو أي صفحة تانية من متصفح لينك بس ← صفحة الدخول بالباسورد.
- كل التنقل جوه اللينك (🏠، الكروت، رجوع / قدام) بيفضل تحت `/link/<اللينك>`.
- اللينكات القديمة `/v/…` ← "اللينك ده مش شغال".
- النطاقات والـ APIs المسموحة: `lib/share-scopes.ts`.
