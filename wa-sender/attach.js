// 🔌 بيتنادى من أول سطر في برنامج الواتساب القديم: بيستلف الـ Client بتاعه أول ما يفتحه. أي خطأ بيتساب والبرنامج بيكمّل زي ما هو
// Called by the first line of the old WhatsApp program: borrows its Client when it opens one. Any error is swallowed; the program goes on as it was
exports.attach = (from) => {
  try {
    const host = require("./host");
    const req = require("module").createRequire(from);
    const lib = req("whatsapp-web.js");
    const proto = lib.Client.prototype;
    if (proto.__elsafwa) return;
    Object.defineProperty(proto, "__elsafwa", { value: true });
    const open = proto.initialize;
    proto.initialize = function (...args) {
      try {
        host.use(this, lib.MessageMedia);
      } catch (e) {
        host.log("🔴", null, String(e?.message ?? e));
      }
      return open.apply(this, args);
    };
  } catch (e) {
    try {
      require("./host").log("🔴", null, String(e?.message ?? e));
    } catch {}
  }
};
