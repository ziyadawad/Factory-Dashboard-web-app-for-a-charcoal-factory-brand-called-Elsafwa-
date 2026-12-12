# لينكات المشاركة (Share links) — `/v/<token>`

لينك من غير باسورد بيفتح صفحات نطاق واحد بس، **قراية بس**. الباسورد العادي و`/operator` و`/rep` زي ما هما.
A password-free link that opens one scope's pages only, **read-only**. The main password, `/operator` and `/rep` are unchanged.

| النطاق (scope) | الصفحات |
| --- | --- |
| `attendance` | الحضور (من غير مرتبات ولا تقارير) |
| `operations` | الموردين، الإنتاج والأفران، أرصدة المخازن |
| `sales` | العملاء، مبيعات المناديب |
| `money` | الخزنة الرئيسية، انستا والمحافظ، الصدقات، المدينون المتنوعون |

مفيش "ملخص الشهر" في أي نطاق. No month summary in any scope.

## التوكنات - the tokens

- بتتحفظ في متغير البيئة `SHARE_LINKS` **بس** (JSON: token → scope)، مثلا:
  `SHARE_LINKS={"<token-1>":"attendance","<token-2>":"operations","<token-3>":"sales","<token-4>":"money"}`
- كل توكن عشوائي ≥ 32 حرف (`A-Z a-z 0-9 _ -`). توليد واحد جديد:
  `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
- **عمرها ما بتتكتب في الكود ولا بتتعمل commit** (الريبو public). محلي: `.env.local`. على Vercel: Settings → Environment Variables.
- Tokens live only in `SHARE_LINKS` (never in the code or a commit: the repo is public): `.env.local` locally, Vercel env vars in production.

## 🔒 إلغاء لينك - revoking a link

1. غيّر التوكن أو امسحه من `SHARE_LINKS` (في Vercel → Settings → Environment Variables → `SHARE_LINKS` → Edit، وفي `.env.local`).
2. اعمل **Redeploy** (Vercel → Deployments → آخر deployment → ⋯ → Redeploy).
3. اللينك القديم بيبطل على طول، وأي حد كان فاتحه بيلاقي "اللينك ده مش شغال" / بيترجع.

Change or remove the token in `SHARE_LINKS`, then redeploy. The old link stops working at once (its cookie no longer matches).

## الحماية - how it is enforced

- فتح `/v/<token>` = كوكي httpOnly (`share-token`) ← صفحة البداية بكروت النطاق بس. توكن غلط / اتشال = صفحة "اللينك ده مش شغال".
- الـ `middleware.ts` (بيشتغل قبل كاش الـ CDN): صفحات النطاق بس (أي صفحة تانية ← صفحة البداية بتاعته)، وAPIs النطاق بس بـ GET
  (أي API تاني أو أي كتابة = 403). `/api/dashboard` بيرجع أقسام النطاق بس (`lib/share.ts`، من غير كاش).
- نفس الفحص في الـ API routes (`dashboardAuthError` / `salaryAuthError` / `viewerAuthError`).
- الدخول بالباسورد بيكسب دايما (صاحب الداشبورد بيشوف كل حاجة حتى لو معاه كوكي لينك).
- النطاقات والـ APIs المسموحة: `lib/share-scopes.ts`.
