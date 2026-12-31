// 📲 برنامج إرسال فواتير الصفوة على الواتساب (كمبيوتر الـ IT). صفحته: http://127.0.0.1:47811
// Elsafwa's WhatsApp invoice sender (the IT PC). Its page: http://127.0.0.1:47811
const fs = require("fs");
const http = require("http");
const path = require("path");
const { execFile } = require("child_process");
const QRCode = require("qrcode");
const { Client, LocalAuth, MessageMedia } = require("whatsapp-web.js");
const { makeWorker } = require("./core");

const PORT = 47811;
const POLL_MS = 5_000;
const config = JSON.parse(fs.readFileSync(path.join(__dirname, "config.json"), "utf8").replace(/^\uFEFF/, ""));
const BROWSERS = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  `${process.env.LOCALAPPDATA}/Google/Chrome/Application/chrome.exe`,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
];

const view = { state: "starting", qr: null, error: null, log: [] };
const logFile = path.join(__dirname, "sender.log");
function log(mark, item, text) {
  const line = { at: new Date().toLocaleString("ar-EG-u-nu-latn"), mark, what: item ? `${item.text.split("\n")[0]} ← ${item.groupName}` : "", text };
  view.log = [line, ...view.log].slice(0, 30);
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 1_000_000) fs.renameSync(logFile, `${logFile}.old`);
    fs.appendFileSync(logFile, `${line.at} ${mark} ${line.what} ${text}\n`);
  } catch {}
  console.log(mark, line.what, text);
}

// ===== 🖥️ الصفحة: الـ QR والحالة وآخر الرسايل، من الجهاز ده بس - the page: QR, state, last messages; this PC only =====
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const STATES = {
  starting: "⏳ بيفتح الواتساب…",
  qr: "📷 افتح الواتساب على الموبايل ← الأجهزة المرتبطة ← ربط جهاز، وامسح الكود ده",
  ready: "✅ الواتساب متوصل — الفواتير بتتبعت لوحدها. الصفحة دي ممكن تقفلها",
  down: "🔴 الواتساب اتفصل — بيحاول يتوصل تاني",
};
const page = () => `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta http-equiv="refresh" content="4"><title>إرسال فواتير الصفوة</title>
<style>body{font:18px Segoe UI,Tahoma,sans-serif;background:#0b0f19;color:#e5e7eb;max-width:820px;margin:30px auto;padding:0 16px}h1{color:#ff7a00}img{display:block;margin:20px auto;border-radius:12px}li{margin:8px 0}.e{color:#f87171}</style>
<h1>📲 إرسال فواتير الصفوة</h1><h2>${STATES[view.state]}</h2>${view.error ? `<p class="e">⚠️ ${esc(view.error)}</p>` : ""}${view.state === "qr" && view.qr ? `<img src="${view.qr}" width="340" height="340" alt="QR">` : ""}
<ul>${view.log.map((l) => `<li>${l.mark} ${esc(l.what)} — ${esc(l.text)} <small>(${esc(l.at)})</small></li>`).join("")}</ul></html>`;
const server = http.createServer((req, res) => {
  // حماية من صفحة نت بتقرا الـ QR باسم تاني للجهاز - no web page may read the QR through another name for this PC
  if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host ?? "")) return res.writeHead(403).end();
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(page());
});
// البورت مشغول = نسخة تانية شغالة: دي تقفل - the port is taken = another copy runs: this one leaves
server.on("error", () => {
  console.log("البرنامج شغال خلاص - already running");
  process.exit(3);
});
const show = () => process.env.WA_SENDER_QUIET || execFile("cmd", ["/c", "start", "", `http://127.0.0.1:${PORT}`], () => {});

// ===== 📲 الواتساب - WhatsApp =====
const acks = new Map();
let ready = false;
const client = new Client({
  authStrategy: new LocalAuth({ dataPath: path.join(__dirname, "session") }),
  authTimeoutMs: 300_000, // النت البطيء: واتساب ويب بياخد أكتر من نص دقيقة عشان يفتح - slow internet: WhatsApp Web may take over 30 s to open
  puppeteer: { headless: true, executablePath: config.browser || BROWSERS.find((b) => fs.existsSync(b)), args: ["--no-first-run", "--disable-extensions"] },
});
// أي مشكلة كبيرة = البرنامج يقفل، و run.cmd (setup.ps1) بيفتحه تاني بعد 10 ثواني - any big problem = leave; run.cmd opens it again after 10 s
const quit = async (why) => {
  ready = false;
  view.state = "down";
  log("🔴", null, why);
  await Promise.race([client.destroy().catch(() => {}), new Promise((r) => setTimeout(r, 8_000))]);
  process.exit(1);
};
let shown = false;
client.on("qr", async (qr) => {
  view.qr = await QRCode.toDataURL(qr, { width: 340, margin: 2 });
  view.state = "qr";
  if (!shown) show();
  shown = true;
});
client.on("message_ack", (m, ack) => {
  acks.set(m.id._serialized, ack);
  if (acks.size > 500) acks.delete(acks.keys().next().value);
});
client.on("auth_failure", () => quit("الدخول فشل — امسح الكود تاني"));
client.on("disconnected", (why) => quit(`الواتساب اتفصل (${why})`));
client.on("ready", () => {
  if (ready) return;
  ready = true;
  view.state = "ready";
  view.qr = null;
  log("✅", null, "الواتساب متوصل");
  void loop();
});

const wa = {
  async send(item, file) {
    const chat = await client.getChatById(item.groupId).catch(() => null);
    if (!chat) throw new Error("الرقم اللي على البرنامج مش في الجروب ده");
    const media = file && new MessageMedia(file.mime, file.data.toString("base64"), file.fileName);
    const m = await client.sendMessage(item.groupId, media ?? item.text, {
      sendSeen: false,
      ...(file ? (file.picture ? { caption: item.text } : { sendMediaAsDocument: true }) : {}),
      ...(item.reply ? { quotedMessageId: item.reply.id, ignoreQuoteErrors: true } : {}),
    });
    if (!m?.id?._serialized) throw new Error("الواتساب ما بعتش الرسالة");
    return { id: m.id._serialized, ack: Math.max(m.ack ?? 0, acks.get(m.id._serialized) ?? 0) };
  },
  async ack(id) {
    if ((acks.get(id) ?? 0) >= 1) return acks.get(id);
    const m = await client.getMessageById(id).catch(() => undefined);
    return m === undefined ? 0 : m === null ? null : (m.ack ?? 0);
  },
};

async function loop() {
  const round = makeWorker({ base: config.base, secret: config.secret, wa, stateFile: path.join(__dirname, "state.json"), log });
  let bad = 0;
  while (ready) {
    // مش بيسأل غير والواتساب متوصل فعلا، فالداشبورد بيقول «مفصول» صح - asks only while WhatsApp is really connected, so the dashboard's state is true
    const s = await Promise.race([client.getState().catch(() => null), new Promise((r) => setTimeout(() => r(null), 15_000))]);
    if (s !== "CONNECTED") {
      if (++bad >= 12) return quit("الواتساب مش بيرد");
      view.error = "الواتساب مش متوصل — اتأكد إن النت شغال";
    } else {
      bad = 0;
      try {
        await round();
        view.error = null;
      } catch (e) {
        if (view.error !== e.message) log("⚠️", null, e.message);
        view.error = e.message;
      }
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

process.on("unhandledRejection", (e) => log("⚠️", null, String(e?.message ?? e)));
server.listen(PORT, "127.0.0.1", () => client.initialize().catch((e) => quit(String(e?.message ?? e))));
