// 📲 إرسال فواتير الصفوة من جوه برنامج الواتساب القديم، بنفس اتصاله (من غير ربط جديد). صفحته: http://127.0.0.1:47811
// أهم قاعدة هنا: أي مشكلة بتتكتب في sender.log وبس، وعمرها ما توقف البرنامج القديم ولا القراية
// Elsafwa's invoice sending inside the old WhatsApp program, over its own connection (no new link). Its page: http://127.0.0.1:47811
// The main rule: any problem is only written to sender.log; it never stops the old program or its reading
const fs = require("fs");
const http = require("http");
const path = require("path");
const { makeWorker } = require("./core");

const PORT = Number(process.env.ELSAFWA_PAGE_PORT) || 47811;
const POLL_MS = Number(process.env.ELSAFWA_POLL_MS) || 5_000;
const file = (name) => path.join(__dirname, name);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (p, ms) => Promise.race([Promise.resolve(p).catch(() => null), wait(ms).then(() => null)]);

const view = { state: "starting", qr: null, error: null, log: [] };
function log(mark, item, text) {
  const line = { at: new Date().toLocaleString("en-GB"), mark, what: item ? `${item.text.split("\n")[0]} ← ${item.groupName}` : "", text };
  view.log = [line, ...view.log].slice(0, 30);
  try {
    if (fs.existsSync(file("sender.log")) && fs.statSync(file("sender.log")).size > 1_000_000) fs.renameSync(file("sender.log"), file("sender.log.old"));
    fs.appendFileSync(file("sender.log"), `${line.at} ${mark} ${line.what} ${text}\n`);
  } catch {}
}

// ===== 🖥️ الصفحة، من الجهاز ده بس - the page, this PC only =====
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const STATES = {
  starting: "⏳ البرنامج بيفتح الواتساب…",
  qr: "📷 ربط الواتساب بتاع البرنامج القديم واقع — من الموبايل: الأجهزة المرتبطة ← ربط جهاز، وامسح الكود ده مرة واحدة (للقراية والإرسال مع بعض)",
  ready: "✅ الواتساب متوصل — الفواتير بتتبعت لوحدها",
  down: "🔴 الواتساب مش متوصل",
};
const page = () => `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta http-equiv="refresh" content="4"><title>إرسال فواتير الصفوة</title>
<style>body{font:18px Segoe UI,Tahoma,sans-serif;background:#0b0f19;color:#e5e7eb;max-width:820px;margin:30px auto;padding:0 16px}h1{color:#ff7a00}img{display:block;margin:20px auto;border-radius:12px}li{margin:8px 0}.e{color:#f87171}</style>
<h1>📲 إرسال فواتير الصفوة</h1><h2>${STATES[view.state]}</h2>${view.error ? `<p class="e">⚠️ ${esc(view.error)}</p>` : ""}${view.state === "qr" ? (view.qr ? `<img src="${view.qr}" width="340" height="340" alt="QR">` : `<p class="e">الكود ظاهر في شاشة البرنامج القديم</p>`) : ""}
<ul>${view.log.map((l) => `<li>${l.mark} ${esc(l.what)} — ${esc(l.text)} <small dir="ltr">(${esc(l.at)})</small></li>`).join("")}</ul></html>`;
function servePage() {
  const server = http.createServer((req, res) => {
    // حماية من صفحة نت بتقرا الـ QR باسم تاني للجهاز - no web page may read the QR through another name for this PC
    if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host ?? "")) return res.writeHead(403).end();
    if (req.url === "/state") return res.writeHead(200, { "Cache-Control": "no-store" }).end(view.state);
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(page());
  });
  server.on("error", (e) => log("⚠️", null, `الصفحة ما فتحتش: ${e.message}`));
  server.listen(PORT, "127.0.0.1");
  server.unref(); // البرنامج القديم يقفل عادي - the old program can still end by itself
}

// ===== 📲 الواتساب بتاع البرنامج القديم - the old program's WhatsApp =====
let current = null; // آخر Client البرنامج فتحه - the latest Client it opened
let started = false;
const seen = new WeakSet();
const acks = new Map();

function use(client, MessageMedia) {
  current = { client, MessageMedia };
  if (seen.has(client)) return;
  seen.add(client);
  client.on("qr", (qr) => {
    if (view.state !== "qr") log("📷", null, "محتاج ربط: الـ QR ظهر");
    view.state = "qr";
    try {
      require("qrcode").toDataURL(qr, { width: 340, margin: 2 }).then((url) => (view.qr = url), () => {});
    } catch {
      view.qr = null;
    }
  });
  client.on("message_ack", (m, ack) => {
    const id = m?.id?._serialized;
    if (!id) return;
    acks.set(id, ack);
    if (acks.size > 500) acks.delete(acks.keys().next().value);
  });
  if (started) return;
  started = true;
  log("▶️", null, "الإضافة اشتغلت جوه برنامج الواتساب");
  servePage();
  loop().catch((e) => log("🔴", null, String(e?.message ?? e)));
}

const wa = {
  async send(item, doc) {
    const { client, MessageMedia } = current;
    if (!(await client.getChatById(item.groupId).catch(() => null))) throw new Error("الرقم اللي على البرنامج مش في الجروب ده");
    const media = doc && new MessageMedia(doc.mime, doc.data.toString("base64"), doc.fileName);
    const m = await client.sendMessage(item.groupId, media ?? item.text, {
      sendSeen: false,
      ...(doc ? (doc.picture ? { caption: item.text } : { sendMediaAsDocument: true }) : {}),
      ...(item.reply ? { quotedMessageId: item.reply.id, ignoreQuoteErrors: true } : {}),
    });
    const id = m?.id?._serialized;
    if (!id) throw new Error("الواتساب ما بعتش الرسالة");
    return { id, ack: Math.max(m.ack ?? 0, acks.get(id) ?? 0) };
  },
  async ack(id) {
    if ((acks.get(id) ?? 0) >= 1) return acks.get(id);
    const m = await current.client.getMessageById(id).catch(() => undefined);
    return m === undefined ? 0 : m === null ? null : (m.ack ?? 0);
  },
};

async function loop() {
  const config = JSON.parse(fs.readFileSync(file("config.json"), "utf8").replace(/^\uFEFF/, ""));
  const round = makeWorker({ base: config.base, secret: config.secret, wa, stateFile: file("state.json"), log });
  for (;;) {
    // بيسأل الطابور والواتساب متوصل فعلا بس، فالداشبورد بيقول الحقيقة - asks only while WhatsApp is really connected, so the dashboard tells the truth
    const state = await within((async () => current.client.getState())(), 15_000);
    if (state === "CONNECTED" && current.client.info) {
      if (view.state !== "ready") log("✅", null, "الواتساب متوصل");
      view.state = "ready";
      view.qr = null;
      try {
        await round();
        view.error = null;
      } catch (e) {
        if (view.error !== e.message) log("⚠️", null, e.message);
        view.error = e.message;
      }
    } else if (view.state === "ready") {
      view.state = "down";
      log("🔴", null, `الواتساب اتفصل (${state ?? "مش بيرد"})`);
    }
    await wait(POLL_MS);
  }
}
module.exports = { use, log };
