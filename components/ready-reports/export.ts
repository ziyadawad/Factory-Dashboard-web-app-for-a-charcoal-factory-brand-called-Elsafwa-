// 📑 ملفات التقارير الجاهزة: الورقة ← صورة ← PDF / PNG / طباعة (كل ورقة باتجاهها)، والإكسيل بنفس الأرقام والألوان
// The ready reports' files: paper → picture → PDF / PNG / print (each page in its own orientation), and Excel with the
// same numbers and colours
import { sideText } from "@/lib/retail";
import type { Worksheet, Borders, Fill } from "exceljs";
import { dmyDash, monthNo, REPORTS, weekDay, type Cell, type ReadySnapshot, type ReportId, type ReportModel } from "@/lib/ready-reports-types";

export interface Shot {
  src: string;
  w: number;
  h: number;
}
const decode = (src: string) =>
  new Promise<HTMLImageElement>((ok, no) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => no(new Error("image"));
    img.src = src;
  });
const isSafari = () => /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent) || /iPhone|iPad/.test(navigator.userAgent);
export async function raster(svg: string, w: number, h: number, ratio: number, type: "image/jpeg" | "image/png", first: boolean): Promise<string> {
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  let img = await decode(url);
  if (isSafari()) {
    // سفاري بيرسم أول مرة قبل ما الخط واللوجو يجهزوا - Safari paints before the embedded font and logo are ready
    await new Promise((ok) => setTimeout(ok, first ? 500 : 80));
    img = await decode(url);
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const out = canvas.toDataURL(type, 0.93);
  canvas.width = canvas.height = 0; // ذاكرة الموبايل - frees phone memory
  return out;
}
const RESET = "*{box-sizing:border-box;margin:0;border:0 solid}table{border-collapse:collapse;text-indent:0}img{display:block;max-width:100%}";
export async function shootPapers(nodes: HTMLElement[], onPage: (i: number) => void): Promise<Shot[]> {
  const { getFontEmbedCSS } = await import("html-to-image");
  await document.fonts.ready;
  const css = RESET + (nodes[0] ? await getFontEmbedCSS(nodes[0]) : "");
  const out: Shot[] = [];
  for (let i = 0; i < nodes.length; i++) {
    onPage(i + 1);
    const [w, h] = [nodes[i].offsetWidth, nodes[i].offsetHeight];
    const wrap = document.createElement("div");
    const style = document.createElement("style");
    style.textContent = css;
    wrap.append(style, nodes[i].cloneNode(true));
    const html = new XMLSerializer().serializeToString(wrap);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2.5}" height="${h * 2.5}" viewBox="0 0 ${w} ${h}"><foreignObject x="0" y="0" width="${w}" height="${h}">${html}</foreignObject></svg>`;
    out.push({ src: await raster(svg, w, h, 2.5, "image/jpeg", i === 0), w, h });
    await new Promise((ok) => setTimeout(ok, 0)); // العداد يتحدث - lets the counter repaint
  }
  return out;
}
export async function pdfOf(shots: Shot[], title: string): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const way = (s: Shot) => (s.w > s.h ? "landscape" : "portrait");
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: way(shots[0]), compress: true });
  shots.forEach((s, i) => {
    if (i) pdf.addPage("a4", way(s));
    pdf.addImage(s.src, "JPEG", 0, 0, s.w > s.h ? 297 : 210, s.w > s.h ? 210 : 297);
  });
  pdf.setProperties({ title });
  return pdf.output("blob");
}
// كذا ورقة = صورة واحدة تحت بعض، بمساحة يقدر عليها الآيفون - several pages = one tall picture, within what an iPhone canvas allows
const MAX_PIXELS = 14_000_000;
export async function pngOf(shots: Shot | Shot[]): Promise<Blob> {
  const imgs = await Promise.all((Array.isArray(shots) ? shots : [shots]).map((s) => decode(s.src)));
  const [w, h] = [Math.max(...imgs.map((x) => x.width)), imgs.reduce((s, x) => s + x.height, 0)];
  const k = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  let y = 0;
  for (const img of imgs) {
    ctx.drawImage(img, ((w - img.width) / 2) * k, y * k, img.width * k, img.height * k);
    y += img.height;
  }
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("png"))), "image/png"));
}
// كل ورقة بتتطبع باتجاهها - every page prints in its own orientation
export async function printShots(shots: Shot[], title: string) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  const one = shots.every((s) => s.w > s.h) ? "landscape" : shots.every((s) => s.w < s.h) ? "portrait" : "";
  doc.open();
  doc.write(
    `<!doctype html><html><head><title>${title.replace(/[<>&]/g, "")}</title><style>@page{size:A4 ${one};margin:0}@page p{size:A4 portrait;margin:0}@page l{size:A4 landscape;margin:0}html,body{margin:0}img{display:block;break-after:page}.p{page:p;width:210mm;height:296.5mm}.l{page:l;width:297mm;height:209.5mm}img:last-child{break-after:auto}</style></head><body>${shots.map((s) => `<img class="${s.w > s.h ? "l" : "p"}" src="${s.src}">`).join("")}</body></html>`
  );
  doc.close();
  await Promise.all(Array.from(doc.querySelectorAll("img")).map((img) => (img.complete ? null : new Promise((ok) => (img.onload = img.onerror = ok)))));
  frame.contentWindow?.focus();
  frame.contentWindow?.print();
  setTimeout(() => frame.remove(), 60_000);
}

// ===== 📊 Excel =====
type Style = { bg?: string; color?: string; size?: number; bold?: boolean; under?: boolean; font?: string; fmt?: string };
const thin: Partial<Borders> = Object.fromEntries((["top", "left", "bottom", "right"] as const).map((k) => [k, { style: "thin", color: { argb: "FF000000" } }]));
const argb = (hex: string) => `FF${hex.replace("#", "").toUpperCase()}`;
export function sheetWriter(ws: Worksheet) {
  return (r: number, c: number, v: Cell | string | number | null, st: Style = {}, to?: [number, number]) => {
    if (to) ws.mergeCells(r, c, to[0], to[1]);
    const cell = ws.getCell(r, c);
    const over = v && typeof v === "object" ? v.over : undefined;
    cell.value = v && typeof v === "object" ? v.text ?? v.v : v;
    if (st.fmt) cell.numFmt = st.fmt;
    if (over) cell.note = `متعدل — الأصل ${over.original ?? "—"} (${over.reason}) — ${over.by}`;
    const fill: Fill | undefined = st.bg ? { type: "pattern", pattern: "solid", fgColor: { argb: argb(st.bg) } } : undefined;
    for (let i = r; i <= (to?.[0] ?? r); i++)
      for (let j = c; j <= (to?.[1] ?? c); j++) {
        const x = ws.getCell(i, j);
        x.border = thin;
        x.font = { name: st.font ?? "Times New Roman", size: st.size ?? 13, bold: st.bold ?? true, underline: st.under, color: { argb: argb(st.color ?? "#000000") } };
        x.alignment = { horizontal: "center", vertical: "middle", wrapText: true, readingOrder: "rtl" };
        if (fill) x.fill = fill;
      }
  };
}
const RED = "#FF0000";
const BLUE = "#8DB4E2";
const PEACH = "#FABF8F";
export async function excelOf(s: ReadySnapshot, m: ReportModel, ids: ReportId[], hidden: Set<string>, holder: HTMLElement, logo: string): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "EL SAFWA";
  const date = dmyDash(s.day);
  const chart = async (ws: Worksheet, name: string, col: number, row: number) => {
    const svg = holder.querySelector<SVGSVGElement>(`[data-chart="${name}"]`);
    if (!svg) return;
    const [w, h] = [svg.width.baseVal.value, svg.height.baseVal.value];
    const src = await raster(new XMLSerializer().serializeToString(svg), w, h, 2, "image/png", true);
    ws.addImage(wb.addImage({ base64: src, extension: "png" }), { tl: { col, row }, ext: { width: w, height: h } });
  };
  for (const id of ids) {
    const def = REPORTS.find((r) => r.id === id)!;
    const ws = wb.addWorksheet(def.title.replace(/[()\\/?*[\]:]/g, "").slice(0, 31), {
      views: [{ rightToLeft: true, showGridLines: false }],
      pageSetup: { paperSize: 9, orientation: def.landscape ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 1, horizontalCentered: true },
    });
    const put = sheetWriter(ws);
    const widths = (...w: number[]) => w.forEach((x, i) => (ws.getColumn(i + 1).width = x));
    if (id === "r1" || id === "r2") {
      const x = m[id]!;
      const first = id === "r1";
      const oval = first ? "#ADB9CA" : "#BDD7EE";
      widths(24, 20, 20, 20, 20);
      ws.getRow(1).height = 74;
      if (logo.startsWith("data:")) ws.addImage(wb.addImage({ base64: logo, extension: "png" }), { tl: { col: 2.1, row: 0.05 }, ext: { width: 92, height: 92 } });
      put(2, 1, "مصنع الصفوه - مصنع التعبئة", { color: RED, size: 16 }, [2, 5]);
      put(3, 1, `تقرير يومي لمبيعات ${first ? "المناديب" : "الموزعين"} — ${weekDay(s.day)} الموافق ${date}`, { size: 13 }, [3, 5]);
      ["الاسم", "عدد", "النقديه", "المتحصل", "الباقي"].forEach((h, i) => put(4, i + 1, h, { bg: oval, size: 14 }));
      const tint = first ? ["#FFF2CC", "#DEEBF7", "#EDEDED", "#D9E1F2"] : ["#FBE5D6", "#E2F0D9", "#F2F2F2", "#DEEBF7", "#FFF2CC", "#D9E1F2", "#EADCF4", "#E7E6E6"];
      let r = 5;
      x.rows.forEach((p, i) => {
        const bg = tint[i % tint.length];
        [p.name, p.packets, p.value, p.paid, p.credit].forEach((v, k) => put(r, k + 1, v, { bg }));
        r++;
      });
      r++;
      if (!hidden.has(`${id}.summary`)) {
        put(r, 2, first ? "بيان تفصيلي للمبيعات" : "بيان تفصيلي مبيعات الموزعين والقطاعي", { color: RED, size: 15 }, [r, 4]);
        const lines: [string, Cell, Style][] = [["اجمالي المبيعات", x.packets, {}], ["متوسط سعر", x.avg, { bg: first ? "#FFE699" : "#C5E0B4" }], ["قيمه المبيعات", x.value, {}], ["اجمالي التحصيل", x.paid, { bg: oval, color: RED }], ["اجمالي الباقي", x.credit, { color: RED }]];
        for (const [label, c, st] of lines) {
          r++;
          put(r, 2, label, { ...st, color: "#000000" }, [r, 3]);
          put(r, 4, c, st);
        }
        if (!first && m.coal?.day.count.v) {
          r++;
          put(r, 2, "شكاير الفحم (المصنع) — عدد", {}, [r, 3]);
          put(r, 4, m.coal.day.count, {});
          r++;
          put(r, 2, "شكاير الفحم (المصنع) — قيمة", {}, [r, 3]);
          put(r, 4, m.coal.day.value, {});
        }
        if (!first && s.sources)
          for (const [label, v] of [["بيع المصنع — قطاعي", s.sources.retail], ["بيع المصنع — المخزن الرئيسي", s.sources.main]] as const) {
            r++;
            put(r, 2, `${label}: ${sideText(v)}`, {}, [r, 4]);
          }
        r++;
      }
      if (!hidden.has(`${id}.charts`)) {
        await chart(ws, `${id}-bars`, 0, r);
        await chart(ws, first ? "r1-share" : "r2-share", 2.6, r);
      }
    } else if (id === "r3" || id === "r4") {
      const x = m[id]!;
      const last = id === "r4" && !hidden.has("r4.last");
      const old = id === "r4" || x.old.v !== 0;
      const cols = 1 + (old ? 1 : 0) + x.months.length + 2 + (last ? 2 : 0);
      widths(24, ...Array.from({ length: cols - 1 }, () => 17));
      put(1, 1, `تقرير مديونية ${id === "r3" ? "المناديب حتى يوم" : "الموزعين حتى"} ${date}`, { bg: "#C4BD97", size: 20 }, [1, cols]);
      [id === "r3" ? "اسم المندوب" : "الاسم", ...(old ? ["قديم"] : []), ...x.months.map((k) => `مديونية شهر ${monthNo(k)}`), "اجمالي المديونية", "النسبة المئوية", ...(last ? ["تاريخ اخر دفعه", "مبلغ اخر دفعه"] : [])].forEach((h, i) => put(2, i + 1, h, { bg: BLUE }));
      let r = 3;
      for (const p of x.rows) {
        let c = 1;
        put(r, c++, p.name);
        for (const v of [...(old ? [p.old] : []), ...p.m]) put(r, c++, v, { font: "Cambria" });
        put(r, c++, p.total, { color: RED, font: "Cambria" });
        put(r, c++, p.share.v / 100, { color: RED, under: true, font: "Cambria", fmt: "0%" });
        if (last && "lastDate" in p) {
          put(r, c++, p.lastDate, { bold: false, font: "Calibri" });
          put(r, c++, p.lastAmount, { bold: false, font: "Calibri" });
        }
        r++;
      }
      let c = 1;
      put(r, c++, "الاجمالي", { color: RED, size: 16 });
      for (const v of [...(old ? [x.old] : []), ...x.m]) put(r, c++, v, { bg: BLUE, size: 16, font: "Cambria" });
      put(r, c++, x.total, { bg: BLUE, color: RED, size: 16, font: "Cambria" });
      put(r, c++, x.total.v ? 1 : 0, { color: RED, under: true, font: "Cambria", fmt: "0%" });
      if (last) for (let i = 0; i < 2; i++) put(r, c++, null);
      if (!hidden.has(`${id}.chart`)) await chart(ws, `${id}-bars`, 0, r + 1);
    } else if (m.r5) {
      const x = m.r5;
      const cols = Math.max(3 + x.reps.length * 2, 2 + x.dists.length * 2);
      widths(20, ...Array.from({ length: cols - 1 }, () => 11.5));
      let r = 0;
      const pctOf = (n: number, st: Style, c: number) => put(r, c, n / 100, { ...st, fmt: "0%", font: "Cambria" });
      const N: Style = { font: "Cambria" };
      if (!hidden.has("r5.reps")) {
        const end = 3 + x.reps.length * 2;
        put(++r, 1, `تقرير المناديب حتى يوم ${weekDay(s.day)} ${date}`, { bg: "#D9D9D9", size: 16 }, [r, end]);
        r++;
        put(r, 1, "", {}, [r + 1, 1]);
        x.reps.forEach((p, i) => put(r, 2 + i * 2, p.name, {}, [r, 3 + i * 2]));
        put(r, end - 1, "الاجمالي", {}, [r + 1, end]);
        r++;
        x.reps.forEach((_, i) => (put(r, 2 + i * 2, "اليومي"), put(r, 3 + i * 2, "التراكمي")));
        const pairs = (label: string, a: "dPackets" | "dVisits" | "dPressed", b: "cPackets" | "cVisits" | "cPressed", total: Cell, st: Style) => {
          put(++r, 1, label);
          x.reps.forEach((p, i) => (put(r, 2 + i * 2, p[a], N), put(r, 3 + i * 2, p[b], { ...N, bg: PEACH })));
          put(r, end - 1, total, { ...N, ...st }, [r, end]);
        };
        pairs("عدد الباكت", "dPackets", "cPackets", x.rt.packets, { bg: "#C00000", color: "#FFFFFF", size: 16 });
        for (const [label, k, p, bg, yellow] of [["المبيعات الجملة", "wholesale", "wholesalePct", undefined, undefined], ["المبيعات القطاعي", "retail", "retailPct", "#C5D9F1", "#FFFF00"]] as const) {
          put(++r, 1, label);
          x.reps.forEach((rep, i) => (put(r, 2 + i * 2, rep[k], { ...N, bg }), pctOf(rep[p], { bg: yellow }, 3 + i * 2)));
          put(r, end - 1, x.rt[k], { ...N, bg });
          pctOf(x.rt[p], { bg: yellow }, end);
        }
        pairs("عدد الزيارات", "dVisits", "cVisits", x.rt.visits, { bg: PEACH, color: RED, size: 16 });
        pairs("عدد المضغوط", "dPressed", "cPressed", x.rt.pressed, { bg: PEACH, color: RED });
        put(++r, 1, "عدد الاكياس");
        x.reps.forEach((p, i) => put(r, 2 + i * 2, p.sacks, { ...N, bg: i % 2 ? undefined : PEACH }, [r, 3 + i * 2]));
        put(r, end - 1, x.rt.sacks, { ...N, bg: PEACH, color: RED }, [r, end]);
      }
      if (!hidden.has("r5.dists")) {
        const end = 2 + x.dists.length * 2;
        put(++r, 1, `تقرير الموزعين حتى يوم ${weekDay(s.day)} ${date}`, { bg: "#D9D9D9", size: 16 }, [r, end]);
        r++;
        put(r, 1, "بيان", { bg: "#C5D9F1" }, [r + 1, 1]);
        x.dists.forEach((p, i) => put(r, 2 + i * 2, p.name, { size: 12 }, [r, 3 + i * 2]));
        put(r, end, "الاجمالي", {}, [r + 1, end]);
        r++;
        x.dists.forEach((_, i) => (put(r, 2 + i * 2, "اليومي"), put(r, 3 + i * 2, "التراكمي")));
        for (const [label, a, b, total, st] of [["عدد الزيارات", "dVisits", "cVisits", x.dt.visits, { color: RED }], ["عدد الباكت", "dPackets", "cPackets", x.dt.packets, { bg: "#C00000", color: "#FFFFFF" }], ["عدد المضغوط", "dPressed", "cPressed", x.dt.pressed, { color: RED }]] as const) {
          put(++r, 1, label);
          x.dists.forEach((p, i) => (put(r, 2 + i * 2, p[a], N), put(r, 3 + i * 2, p[b], { ...N, bg: PEACH })));
          put(r, end, total, { ...N, ...st });
        }
        put(++r, 1, "عدد الاكياس");
        x.dists.forEach((p, i) => put(r, 2 + i * 2, p.sacks, { ...N, bg: i % 2 ? undefined : PEACH }, [r, 3 + i * 2]));
        put(r, end, x.dt.sacks, { ...N, color: RED });
      }
      const line = (label: string, c: Cell, unit: string) => {
        r++;
        put(r, 1, label, { bg: "#DDD9C4" }, [r, cols - 3]);
        put(r, cols - 2, c, { bg: "#DDD9C4", font: "Cambria" }, [r, cols - 1]);
        put(r, cols, unit, { bg: "#DDD9C4" });
      };
      if (!hidden.has("r5.bands")) {
        line("اجمالي كمية مبيعات الباكتات للمناديب والموزعين", x.packets, "باكت");
        line(`متوسط عدد الباكتات المباعة خلال ${x.days.v} يوم`, x.perDay, "باكت");
        line("متوسط سعر البيع", x.avg, "جنيه");
        line("اجمالي مبيعات الاكياس للمناديب والموزعين والهدايا", x.sacks, "كيس");
        line("متوسط سعر بيع الكيس", x.sackAvg, "جنيه");
        line("اجمالي قيمة المبيعات للمناديب والموزعين", x.value, "جنيه");
        line("اجمالي قيمة المبيعات للمناديب", x.valueReps, "جنيه");
        line("اجمالي قيمة المبيعات للموزعين", x.valueDists, "جنيه");
        if (m.coal?.month.count.v) {
          line("شكاير الفحم من المصنع (غير الإجمالي)", m.coal.month.count, "شيكارة");
          line("قيمة شكاير الفحم من المصنع", m.coal.month.value, "جنيه");
        }
      }
      if (!hidden.has("r5.split")) {
        const names: Record<string, string> = { cash: "خزنة", vodafone: "تحويل فودافون كاش", debt: "مديونية", instapay: "انستا باي", other: "تسويات على الفواتير" };
        for (const k of x.split) {
          r++;
          put(r, 1, names[k.key], {}, [r, 3]);
          put(r, 4, k.cell, { ...N, color: RED }, [r, 5]);
          put(r, 6, k.share / 100, { fmt: "0%", color: RED, under: true, font: "Cambria" });
          put(r, 7, "من اجمالي قيمة المبيعات", {}, [r, 9]);
        }
        await chart(ws, "r5-split", 0, r + 1);
      }
    }
  }
  return new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
