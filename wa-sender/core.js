// 📤 شغل الطابور: ياخد المستني من الداشبورد ← يبعته ← يستنى تأكيد الواتساب ← يبلّغ. من غير أي علاقة بمكتبة الواتساب (عشان يتجرب لوحده)
// The queue's work: take what waits from the dashboard → send it → wait for WhatsApp's confirmation → report. Knows nothing of the WhatsApp
// library, so it can be tested on its own
const fs = require("fs");

const SURE_MS = 45_000; // أقل من دقيقة الحجز على السيرفر - less than the server's one-minute claim
const GAP_MS = 3_000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const UNSURE = "البرنامج وقف وهو بيبعت — بص في الجروب قبل ما تبعت تاني";

// wa = { send(item, file) → { id, ack }, ack(id) → رقم أو null (مش لاقيها) }. ack ≥ 1 = سيرفر الواتساب استلمها (علامة ✓)
// ack ≥ 1 = WhatsApp's own server has the message (the ✓ mark); null = not found
function makeWorker({ base, secret, wa, stateFile, log, sureMs = SURE_MS, gapMs = GAP_MS, stepMs = 1_000 }) {
  const headers = { "x-it-secret": secret };
  // اللي اتبعت ولسه متبلّغش، محفوظ على الجهاز: عمره ما يتبعت مرتين حتى لو البرنامج اتقفل في النص
  // Sent but not reported yet, kept on disk: never sent twice, even when the program dies midway
  let state = {};
  try {
    state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
  } catch {}
  const save = () => {
    fs.writeFileSync(`${stateFile}.tmp`, JSON.stringify(state));
    fs.renameSync(`${stateFile}.tmp`, stateFile);
  };
  const call = async (path, init = {}) => {
    const res = await fetch(base + path, { ...init, headers: { ...headers, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(res.status === 401 ? "السر غلط (401)" : `الداشبورد رد بـ ${res.status}`);
    return res;
  };
  const report = async (item, body) => {
    await call("/api/wa/outbox", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: item.id, ...body }) });
    delete state[item.id];
    save();
    log(body.status === "sent" ? "✅" : "❌", item, body.error ?? "وصلت الجروب");
  };
  const confirm = async (item, id, first) => {
    const until = Date.now() + sureMs;
    for (let ack = first; ; ack = await wa.ack(id)) {
      const late = Date.now() > until;
      // مش لاقيها: ممكن الواتساب لسه بيحمّل بعد الفتح، فبيستنى الأول - not found: WhatsApp may still be loading after a start, so wait first
      if (ack === null) {
        if (late) return report(item, { status: "failed", error: UNSURE });
        await wait(stepMs);
        continue;
      }
      if (ack < 0) return report(item, { status: "failed", error: "الواتساب رفض الرسالة" });
      if (ack >= 1) return report(item, { status: "sent", messageId: id });
      if (late) return log("⏳", item, "مستني تأكيد الواتساب"); // هترجع في السؤال الجاي - offered again on a later poll
      await wait(stepMs);
    }
  };

  async function one(item) {
    const old = state[item.id];
    if (old?.messageId) return confirm(item, old.messageId, await wa.ack(old.messageId));
    if (old) return report(item, { status: "failed", error: UNSURE });
    const doc = item.image ?? item.document;
    const file = doc ? { ...doc, data: Buffer.from(await (await call(doc.url)).arrayBuffer()), picture: !!item.image } : null;
    if (doc && !file.data.length) throw new Error("الصورة فاضية");
    state[item.id] = { at: Date.now() };
    save();
    let sent;
    try {
      sent = await wa.send(item, file);
    } catch (e) {
      return report(item, { status: "failed", error: String(e?.message ?? e).slice(0, 300) });
    }
    state[item.id] = { at: Date.now(), messageId: sent.id };
    save();
    await confirm(item, sent.id, sent.ack);
    await wait(gapMs);
  }

  // لفة واحدة. كل رسالة لوحدها: مشكلة في واحدة مبتوقفش الباقي - one round; a problem with one message doesn't stop the rest
  return async function round() {
    const { items } = await (await call("/api/wa/outbox?limit=1&docs=1&images=1")).json();
    for (const item of items) {
      try {
        await one(item);
      } catch (e) {
        log("⚠️", item, e?.message ?? String(e));
      }
    }
    return items.length;
  };
}
module.exports = { makeWorker };
