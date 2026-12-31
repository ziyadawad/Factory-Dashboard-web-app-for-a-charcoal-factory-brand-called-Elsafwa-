# كمبيوتر الـ IT ← الداشبورد: جروبات الواتساب (WhatsApp agent → dashboard)

الصفحة 7 **واتساب** بتعرض جروبات الواتساب. الكتابة من الشات **مقفولة بباسورد** (`WA_SEND_PASSWORD`)، والداشبورد
عمره ما بيكلم الواتساب بنفسه: الرسالة بتتحط في طابور، وكمبيوتر الـ IT هو اللي بيبعتها (القسم 4 تحت).
البرنامج على كمبيوتر الـ IT (مثلا whatsapp-web.js أو Baileys) بيقرا الجروبات ويبعت الرسايل والملفات للداشبورد.
Page 7 **واتساب** shows WhatsApp groups. Typing in a chat is **password-locked** (`WA_SEND_PASSWORD`) and the dashboard
never talks to WhatsApp itself: a message goes to an outbox and the IT PC sends it (section 4 below). A program on the
IT PC (e.g. whatsapp-web.js or Baileys) reads the groups and pushes messages and files to the dashboard.

## التخزين على Vercel (Storage) — مجاني

| | فين | ليه | متغير البيئة |
|---|---|---|---|
| الرسايل | **Neon Postgres** (Vercel → Storage → Create → Neon، الخطة Free) | بحث، صفحات، ومسح الأقدم من 90 يوم بسهولة | `DATABASE_URL` (بيتضاف لوحده) |
| الصور والملفات والفويس | **Vercel Blob** (Vercel → Storage → Create → Blob) | ملفات **private** (محدش يفتحها غير من الداشبورد بعد الدخول) وبتتمسح لوحدها بعد 30 يوم | `BLOB_READ_WRITE_TOKEN` (بيتضاف لوحده) |

الجداول بتتعمل لوحدها أول مرة. المدد في `config/dashboard.config.ts` ← `whatsapp.retentionDays` (`text: 90`، `media: 30`).
Tables are created automatically. Retention lives in `whatsapp.retentionDays` (text 90 days, media 30 days).

## الحماية (Security)

- الإرسال من كمبيوتر الـ IT بس: هيدر `x-it-secret` = `IT_AGENT_SECRET` (نفس سر الإيجنت والميزان).
  Pushing requires `x-it-secret` = `IT_AGENT_SECRET` (the same secret as the IT agent and the scale).
- القراية (`/api/wa/groups`، `/messages`، `/search`، `/media/{id}`) لازم كوكي الدخول بتاع الداشبورد — مفيش أي حاجة public.
  Reading needs the dashboard login cookie; nothing is public. Files are private Blobs streamed by the server.

## 1) الرسايل والجروبات: `POST /api/wa/ingest`

`Content-Type: application/json` — ابعت الجديد بس (كل 30 ثانية مثلا)، بحد أقصى 1000 رسالة و~4 MB في الطلب.
Send only what is new (e.g. every 30 s); at most 1000 messages and ~4 MB per request.
**`{}` فاضي = نبضة**: بيحدّث "آخر مزامنة من كمبيوتر الـ IT" (ابعتها كل دقيقة حتى لو مفيش جديد، وإلا الصفحة تكتب تحذير بعد 5 دقايق).
**An empty `{}` is a heartbeat**: send it every minute even with nothing new, or the page warns after 5 minutes.

```jsonc
{
  "groups": [
    {
      "id": "120363012345678901@g.us",   // ثابت - stable id (max 120)
      "name": "إدارة المصنع",
      "participants": 24,                 // اختياري - optional
      "pictureMediaId": "grp-120363012345678901-pic"  // اختياري: id ملف اترفع بـ /api/wa/upload - optional, an uploaded file id
    }
  ],
  "messages": [
    {
      "id": "3EB0C767D26A1B2C3D4E",       // ثابت ومميز (max 160). نفس الـ id تاني = تعديل أو مسح - same id again = edit / delete
      "groupId": "120363012345678901@g.us",
      "senderName": "أحمد محمد",
      "at": "2026-11-23T10:42:00+02:00",  // وقت الرسالة - message time (ISO)
      "type": "text",                     // text | image | video | audio | voice | document | sticker | system
      "text": "الطرحة الجاية الساعة 2",   // أو الـ caption بتاع الصورة - or the media caption (max 8000)
      "replyTo": { "id": "3EB0…", "senderName": "محمود", "text": "إمتى الطرحة الجاية؟" },  // اختياري - optional
      "media": { "id": "3EB0C767D26A1B2C3D4E" },  // اختياري: نفس الـ id اللي هيترفع بيه الملف - the id used in /upload
      "deleted": false                    // true = "الرسالة اتمسحت" - shown as deleted
    }
  ]
}
```

الرد: `{ "ok": true, "groups": { "received": 1, "saved": 1 }, "messages": { "received": 1, "saved": 1, "rejected": 0 }, "reasons": {} }`.
جروب لسه مبعتش اسمه بيظهر بالـ id لحد ما الاسم يوصل.
The reply says how many were received / saved / rejected and why.

**أشكال تانية مقبولة** (من مكتبات الواتساب على طول) - **other accepted shapes** (straight from WhatsApp libraries):

| الحقل | بيتقري من |
|---|---|
| `id` | `id` (نص أو `{ "_serialized": "…" }`)، `messageId`، `key.id` |
| `groupId` | `groupId`، `chatId`، `remoteJid`، `key.remoteJid`، `chat.id`، أو `from` / `to` اللي آخره `@g.us` |
| `at` | `at`، `timestamp`، `messageTimestamp`، `t` — ISO أو epoch **بالثواني أو بالملي ثانية** |
| الراسل | `senderName`، `pushName`، `notifyName`، `sender.name`، وإلا رقم `author` / `participant` |
| النص | `text`، `body`، `caption`، `message` |
| النوع | `chat`→text، `ptt`→voice، `revoked`→اتمسحت، `image` / `video` / `audio` / `document` / `sticker` |
| الملف | `media.id`، `mediaId`، أو `hasMedia: true` (= نفس `id` الرسالة في `/upload`) |
| الرد | `replyTo`، `quotedMsg`، `quoted` |
| الجروبات | `groups` أو `chats`؛ الاسم `name` / `subject`؛ الأعضاء رقم أو ليستة |

**لو اتبعت رسايل ومفيش ولا واحدة اتحفظت = `422`** وفي الرسالة السبب وأسامي الحقول اللي وصلت (مش 200)، و"آخر مزامنة" مش بتتحرك.
لو الداتابيز فشلت = `500`. **When messages were sent but none could be saved the reply is `422`** with the reasons and
the field names received (never 200), and the last sync does not move. A database failure is `500`.

## 3) الحالة: `GET /api/wa/status` (هيدر `x-it-secret`)

```json
{ "database": "neon-postgres", "counts": { "groups": 26, "messages": 48, "media": 3 },
  "latestReceivedAt": "…", "latestMessageAt": "…", "lastSyncAt": "…",
  "lastIngest": { "at": "…", "groups": {…}, "messages": { "received": 10, "saved": 10, "rejected": 0 }, "reasons": {}, "sampleRejectedKeys": null } }
```
عدد الصفوف في Postgres وآخر طلب (اتبعت كام / اتحفظ كام / ليه اترفض). Row counts in Postgres and the last request.

## 2) الملفات: `POST /api/wa/upload`

الـ body = **الملف نفسه** (مش JSON ولا multipart)، وهيدرز:
The body is the **raw file** (not JSON or multipart), with headers:

| هيدر | |
|---|---|
| `x-it-secret` | السر - the secret |
| `x-media-id` | نفس `media.id` في الرسالة (أو `pictureMediaId` للجروب) - the same id as in the message |
| `Content-Type` | مثلا `image/jpeg`، `audio/ogg`، `application/pdf` |
| `x-file-name` | اسم الملف بـ `encodeURIComponent` (اختياري) - the file name, URI-encoded (optional) |

- أكبر ملف **4 MB** (حد Vercel للطلب 4.5 MB). الأكبر (فيديوهات طويلة) يتساب أو يتبعت مصغّر.
  At most **4 MB** per file (Vercel's request limit is 4.5 MB); skip or downscale bigger ones.
- ممكن الملف يترفع قبل أو بعد الرسالة. لحد ما يترفع الرسالة بتكتب "الملف مش متاح".
  The file may come before or after its message; until then the bubble says the file is unavailable.

## 4) الإرسال من الداشبورد: `GET /api/wa/outbox` و `PATCH /api/wa/outbox` (هيدر `x-it-secret`)

اسأل **كل 5 ثواني** (بس لو الواتساب متوصل). Poll **every 5 seconds** (only while WhatsApp is connected).

```jsonc
// GET /api/wa/outbox?limit=10  ←  الأقدم الأول - oldest first
{ "items": [
  { "id": 42, "groupId": "120363012345678901@g.us", "groupName": "جروب كريم عوض",
    "text": "الطلبية جاهزة",                       // نص بس - text only
    "reply": { "id": "3EB0…", "sender": "كريم", "text": "الطلبية امتى؟" },  // أو null: ابعتها رد (quoted) على الرسالة دي
    "senderLabel": "لوحة الإدارة", "status": "pending", "createdAt": "…" }
] }
```

- اللي بيرجع "متاخد" لمدة 60 ثانية: لو ما بعتش الـ PATCH في الوقت ده بيرجع تاني (يعني الإيجنت وقع في النص).
  **ابعت كل واحدة مرة واحدة بس** واحفظ الـ ids اللي بعتها لحد ما الـ PATCH ينجح.
  Each returned item is claimed for 60 s; without a PATCH by then it is offered again. **Send each id once** and
  remember the sent ids until the PATCH succeeds.
- رسالة فضلت مستنية أكتر من `whatsapp.outboxMaxAgeMinutes` (30 دقيقة) بتتلغي (`failed` / `expired`) ومش بترجع.
  A message pending longer than `outboxMaxAgeMinutes` (30) is cancelled and never offered.

بعد الإرسال - after sending:

```jsonc
// PATCH /api/wa/outbox   (واحدة أو list - one item or a list)
{ "id": 42, "status": "sent", "messageId": "3EB0C767D26A1B2C3D4E" }   // messageId = id الرسالة في الواتساب (مهم)
{ "id": 43, "status": "failed", "error": "group not found" }
```

`messageId` لازم يبقى **نفس الـ id** اللي الرسالة هترجع بيه في `/api/wa/ingest`، عشان الشات يعرضها مرة واحدة بعلامة ✓.
`messageId` must be the **same id** the message comes back with in `/api/wa/ingest`, so the chat shows it once with ✓.
الرد: `{ "ok": true, "updated": 1 }` (رسالة مش `pending` بتتساب). The reply counts updated items (non-pending are skipped).

### 📎 الملفات (🗓️ التقارير اليومية) — تحديث مطلوب في البرنامج · Files (the daily reports) — the program needs this update

الداشبورد بيبعت تقارير PDF كل يوم لجروبات بيختارها الأدمن (إدارة المصنع ← التقارير الجاهزة ← 🗓️ التقارير اليومية). **الملفات بتتعرض بس على
برنامج بيقول إنه بيعرف يبعتها**، فالنسخة القديمة شغالة زي ما هي ومش بيوصلها ملفات. 3 خطوات:
The dashboard sends daily PDF reports to groups the admin picks. **Files are only offered to a program that says it can send them**, so an old version
keeps working and never receives one. Three steps:

1. زوّد `docs=1` على نفس السؤال اللي كل 5 ثواني: `GET /api/wa/outbox?limit=10&docs=1`. السؤال ده هو كمان **منبه التقارير**: من غيره مفيش تقرير بيتعمل.
   Add `docs=1` to the same 5-second poll. That poll is also **the reports' alarm clock**: without it no report is made.
2. لو الرسالة فيها `document`: نزّل الملف بنفس الهيدر `x-it-secret`، وابعته **document** بالاسم اللي في `fileName` ومن غير كلام (سيب `text`).
   When an item has `document`, download it with the same `x-it-secret` header and send it as a **document** named `fileName`, with no caption (ignore `text`).
3. ابعت الـ `PATCH` زي أي رسالة (`sent` + `messageId`، أو `failed` + `error`). `PATCH` as for any message.

```jsonc
{ "id": 51, "groupId": "120363012345678901@g.us", "text": "📄 مبيعات 31-12-2026.pdf", "reply": null,
  "document": { "fileName": "مبيعات 31-12-2026.pdf", "mime": "application/pdf", "size": 184233, "url": "/api/wa/outbox/file?id=51" } }
```

```js
// whatsapp-web.js
const { MessageMedia } = require("whatsapp-web.js");
const { items } = await (await fetch(`${BASE}/api/wa/outbox?limit=10&docs=1`, { headers: { "x-it-secret": SECRET } })).json();
// جوه اللوب، قبل إرسال الكلام العادي - inside the loop, before the plain-text send
if (item.document) {
  const res = await fetch(BASE + item.document.url, { headers: { "x-it-secret": SECRET } });
  if (!res.ok) throw new Error(`file ${res.status}`);
  const media = new MessageMedia(item.document.mime, Buffer.from(await res.arrayBuffer()).toString("base64"), item.document.fileName);
  sent = await client.sendMessage(item.groupId, media, { sendMediaAsDocument: true });
}
// Baileys:  await sock.sendMessage(item.groupId, { document: buffer, mimetype: item.document.mime, fileName: item.document.fileName })
```

### 🖼️ صور فواتير المصنع — تحديث مطلوب في البرنامج · Factory invoice pictures — the program needs this update

أول ما فاتورة تتحفظ من تطبيق المصنع، الداشبورد بيرسم صورتها ويحطها في نفس الطابور ومعاها كلام صغير. **الصور بتتعرض بس على برنامج بيقول إنه بيعرف
يبعتها** (`images=1`)؛ من غيره الفاتورة بتستنى ومبتروحش كلام أبدا. لو البرنامج مقفول بتستناه 48 ساعة (`whatsapp.factoryInvoices.keepHours`) وبعدها بتبقى ❌. رسالة الإلغاء كلام عادي.
The moment an invoice is saved in the factory app the dashboard draws its picture and queues it with a short caption. **Pictures are only offered to a
program that says it can send them** (`images=1`); without it the invoice waits and never goes as text. An offline program is waited for 48 hours, then it fails. A cancel message is plain text.

1. زوّد `images=1` على السؤال: `GET /api/wa/outbox?limit=10&docs=1&images=1`. Add `images=1` to the poll.
2. لو الرسالة فيها `image`: نزّلها بهيدر `x-it-secret` وابعتها **صورة** (مش document) و`text` هو الكلام اللي تحتها.
   When an item has `image`, download it with the `x-it-secret` header and send it as a **picture** (not a document) with `text` as its caption.
3. استنى 3 ثواني بين كل صورة واللي بعدها، وابعت الـ `PATCH` زي أي رسالة. Wait 3 s between pictures, and `PATCH` as for any message.

```jsonc
{ "id": 77, "groupId": "120363012345678901@g.us", "text": "🧾 ACC-SINV-… · العميل · 1,800 ج.م", "reply": null,
  "image": { "fileName": "ACC-SINV-….png", "mime": "image/png", "size": 48211, "url": "/api/wa/outbox/file?id=77" } }
```

```js
// whatsapp-web.js — جوه اللوب، قبل إرسال الكلام العادي - inside the loop, before the plain-text send
if (item.image) {
  const res = await fetch(BASE + item.image.url, { headers: { "x-it-secret": SECRET } });
  if (!res.ok) throw new Error(`file ${res.status}`);
  const media = new MessageMedia(item.image.mime, Buffer.from(await res.arrayBuffer()).toString("base64"), item.image.fileName);
  sent = await client.sendMessage(item.groupId, media, { caption: item.text });
  await new Promise((r) => setTimeout(r, 3000));
}
// Baileys:  await sock.sendMessage(item.groupId, { image: buffer, caption: item.text })
```

### 🛡️ طريق الإرسال الوحيد · The only sending path

البرنامج عليه حارس بيرفض يقوم لو لقى أي نداء إرسال بره `index.js` ← `lib/outbox.js`. **ممنوع** إضافة أو ملف أو نسخة احتياطية جوه فولدره، وممنوع
إرسال من أي مكان تاني. صور الفواتير وملفات الـ PDF بتتضاف جوه `lib/outbox.js` نفسه، والنسخ الاحتياطية بره الفولدر.
The program has a guard that refuses to start when it finds a send call outside `index.js` → `lib/outbox.js`. **No** add-on, file or backup of ours inside
its folder, and no sending from anywhere else. Pictures and PDFs belong inside `lib/outbox.js` itself; backups stay outside the folder.

`wa-sender/setup.ps1` بيشيل الإضافة القديمة (كانت بتوقف البرنامج) وينقلها لـ `%LOCALAPPDATA%\ElsafwaWaBackup`، ومبيزودش أي كود:
`wa-sender/setup.ps1` takes out our earlier add-on (it stopped the program) and moves it to `%LOCALAPPDATA%\ElsafwaWaBackup`; it adds no code:

```powershell
irm https://raw.githubusercontent.com/ziyadawad/Factory-Dashboard-web-app-for-a-charcoal-factory-brand-called-Elsafwa-/main/wa-sender/setup.ps1 | iex
```

**صور الفواتير** (بموافقة صاحب المصنع 31/12/2026): `wa-sender/images.ps1` بيعدّل `lib/guard.js` و`lib/outbox.js` عشان التصريح اللي لمرة واحدة يشيل صورة
PNG/JPEG واحدة (4 ميجا) بكلامها، والصفحة بتقارنها بايت ببايت. أي حاجة تانية لسه ممنوعة، وبتتسجل `sent` بس بعد تأكيد سيرفر الواتساب.
**Invoice pictures** (owner's approval, 2026-12-31): `wa-sender/images.ps1` edits the guard and the outbox so a one-shot permit may carry one PNG/JPEG
(4 MB) with its caption, compared byte for byte in the page. All else stays blocked; `sent` only after WhatsApp's server confirms.

الحدود والباسورد على السيرفر (`whatsapp.sendLimits`: رسالة كل 10 ثواني، 30 في الساعة). كل محاولة بتتسجل في "سجل الإرسال".
Limits and the password are enforced on the server; every attempt is logged in "سجل الإرسال".

## الردود (Responses)

| | |
|---|---|
| `200` | اتحفظ - saved |
| `400` | الشكل غلط - bad payload |
| `401` | السر غلط أو مش موجود - bad or missing `x-it-secret` |
| `413` | كبير أوي - too large |
| `503` | `DATABASE_URL` / `BLOB_READ_WRITE_TOKEN` / `IT_AGENT_SECRET` مش متظبط - storage or secret not set up |

## مثال curl (Example)

```bash
curl -X POST https://elsafwadashboard.vercel.app/api/wa/ingest \
  -H "x-it-secret: $IT_AGENT_SECRET" -H "Content-Type: application/json" \
  -d '{"groups":[{"id":"g1@g.us","name":"إدارة المصنع","participants":24}],"messages":[{"id":"m1","groupId":"g1@g.us","senderName":"أحمد","at":"2026-11-23T10:42:00+02:00","type":"text","text":"تمام"}]}'

curl -X POST https://elsafwadashboard.vercel.app/api/wa/upload \
  -H "x-it-secret: $IT_AGENT_SECRET" -H "x-media-id: m2" -H "Content-Type: application/pdf" \
  -H "x-file-name: %D8%A7%D9%84%D9%81%D8%A7%D8%AA%D9%88%D8%B1%D8%A9.pdf" --data-binary @invoice.pdf
```
