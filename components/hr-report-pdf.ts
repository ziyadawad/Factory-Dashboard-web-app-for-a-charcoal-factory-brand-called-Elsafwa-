"use client";

// تقرير الحضور / المرتبات → PDF في المتصفح: صفحات A4 بيضا للطباعة، الجداول بتتقسم على الصفحات وهيدرها بيتكرر،
// رقم الصفحة تحت، وخانات توقيع "المحاسب" / "اعتماد المدير العام" في الآخر. الخط Cairo متضمن (صورة لكل صفحة)
// A report → PDF in the browser: white, print-friendly A4 pages; tables split across pages with their header repeated,
// page numbers in the footer, and the signature boxes at the end. Cairo is embedded (each page is an image)
import type { HrReport, ReportBlock, ReportCell, ReportCol, ReportStat, Tone } from "@/lib/hr-report-types";
import { formatNumber } from "@/lib/format";

const FONT = "'Cairo Variable', 'Cairo Numbers', Arial, sans-serif";
const COMPANY = "مصنع الصفوة للفحم";

// ألوان الطباعة (نفس ألوان كشوف الإكسيل) - print colours (same as the Excel sheets)
const P = {
  page: "#ffffff",
  text: "#1d2230",
  muted: "#5b6577",
  line: "#e2ddd5",
  zebra: "#f7f8fa",
  card: "#fbfaf8",
  head: "#c9500a",
  navy: "#1d2230",
  orange: "#e8700f",
  gold: "#f5a623",
  red: "#b3261e",
  green: "#1e7b34",
  finalFill: "#e8f7ee",
};
const TONE: Record<Tone, string> = {
  default: P.text,
  green: "#15803d",
  red: "#dc2626",
  amber: "#b45309",
  blue: "#1d4ed8",
  orange: "#c9500a",
  gray: "#6b7280",
};
const CELL: Record<Tone | "none", { bg: string; border: string; text: string; note: string }> = {
  green: { bg: "#16A34A", border: "#128a3e", text: "#ffffff", note: "#ecfdf3" },
  red: { bg: "#DC2626", border: "#b91c1c", text: "#ffffff", note: "#fff1f1" },
  amber: { bg: "#F59E0B", border: "#d98a06", text: "#1f1300", note: "#3b2500" },
  blue: { bg: "#2563EB", border: "#1d4ed8", text: "#ffffff", note: "#eaf1ff" },
  gray: { bg: "#9CA3AF", border: "#868e9b", text: "#ffffff", note: "#f8fafc" },
  orange: { bg: "#ea580c", border: "#c2410c", text: "#ffffff", note: "#fff7ed" },
  default: { bg: "#ffffff", border: "#d9e0ea", text: "#a3aec0", note: "#a3aec0" },
  none: { bg: "#ffffff", border: "#d9e0ea", text: "#a3aec0", note: "#a3aec0" },
};
const WEEK_HEADER = ["السبت", "الأحد", "الاتنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"];

const num = (v: number) => formatNumber(Math.round(v * 100) / 100);

// ===== DOM صغير - a tiny DOM helper =====
type Style = Partial<CSSStyleDeclaration>;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, style: Style = {}, children: (Node | string | null | false)[] = [], attrs: Record<string, string> = {}) {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const child of children) if (child !== null && child !== false) node.append(child);
  return node;
}
const ltr = (text: string, style: Style = {}) => el("span", style, [text], { dir: "ltr" });

// ===== الخانات - cells =====
const MONEY_KINDS = new Set(["money", "deduct", "plus", "final", "grand"]);
function cellNode(col: ReportCol, value: ReportCell, totals: boolean): HTMLTableCellElement {
  const td = el("td", {
    padding: "3px 5px",
    borderBottom: `1px solid ${P.line}`,
    textAlign: col.kind === "name" || col.kind === "text" ? "right" : "center",
    whiteSpace: col.kind === "name" || col.kind === "text" ? "normal" : "nowrap",
    verticalAlign: "middle",
  });
  if (col.kind === "sign") {
    td.style.minWidth = "70px";
    return td;
  }
  if (value === null || value === "") {
    td.textContent = "";
    return td;
  }
  if (typeof value === "number") {
    const zero = value === 0 && MONEY_KINDS.has(col.kind) && col.kind !== "money";
    td.append(ltr(zero ? "—" : num(value)));
    if (!totals) {
      if (zero) td.style.color = "#a3aec0";
      else if (col.kind === "deduct") td.style.color = P.red;
      else if (col.kind === "plus") td.style.color = P.green;
    }
  } else if (col.kind === "mark") {
    td.textContent = value;
    if (!totals) td.style.color = value === "✓" ? "#15803d" : value === "✗" ? "#dc2626" : value === "½" ? "#b45309" : P.muted;
    td.style.fontWeight = "800";
  } else {
    // الوقت والكود بالأرقام - times and codes carry digits
    td.append(col.kind === "code" ? ltr(value) : value);
  }
  if (col.kind === "name") td.style.fontWeight = "700";
  if (col.kind === "code" && typeof value === "number") td.replaceChildren(ltr(String(value)));
  if (!totals && col.kind === "final") Object.assign(td.style, { fontWeight: "800", background: P.finalFill, color: P.green });
  if (!totals && col.kind === "grand") Object.assign(td.style, { fontWeight: "800", color: P.head });
  return td;
}

// continued = اسم الجدول (أو القسم) + "(تابع)" على الصفحة الجديدة - the table (or section) name + "(تابع)" on a new page
function tableShell(block: Extract<ReportBlock, { type: "table" }>, fontSize: number, continued: string | null) {
  const wrap = el("div", { display: "flex", flexDirection: "column", gap: "4px" });
  const title = continued !== null ? `${continued} (تابع)`.trim() : block.title;
  if (title) wrap.append(el("p", { margin: "0", fontWeight: "800", fontSize: "14px", color: P.text }, [title]));
  const thead = el("thead", {}, [
    el(
      "tr",
      {},
      block.cols.map((c) =>
        el("th", { background: P.head, color: "#ffffff", padding: "5px 5px", fontWeight: "800", fontSize: `${fontSize - 0.5}px`, border: `1px solid ${P.head}`, lineHeight: "1.35" }, [c.header])
      )
    ),
  ]);
  const tbody = el("tbody");
  const table = el("table", { width: "100%", borderCollapse: "collapse", fontSize: `${fontSize}px`, lineHeight: "1.5", color: P.text }, [thead, tbody]);
  wrap.append(table);
  return { wrap, tbody };
}

function rowNode(block: Extract<ReportBlock, { type: "table" }>, row: ReportCell[], index: number, totals: boolean) {
  const tr = el("tr", totals ? { background: P.navy, color: "#ffffff", fontWeight: "800" } : { background: index % 2 ? P.zebra : "#ffffff" });
  block.cols.forEach((c, i) => tr.append(cellNode(c, row[i] ?? null, totals)));
  return tr;
}

// ===== باقي البلوكات - the other blocks =====
function statsNode(items: ReportStat[]) {
  return el(
    "div",
    { display: "grid", gridTemplateColumns: `repeat(${Math.min(items.length, 7)}, minmax(0, 1fr))`, gap: "8px" },
    items.map((s) => {
      const color = TONE[s.tone ?? "default"];
      return el("div", { background: P.card, border: `1.5px solid ${P.line}`, borderTop: `5px solid ${s.tone && s.tone !== "default" ? color : P.navy}`, borderRadius: "10px", padding: "4px 8px 6px", textAlign: "center" }, [
        el("p", { margin: "0", fontSize: "21px", fontWeight: "900", lineHeight: "1.4", color }, [
          typeof s.value === "number" ? ltr(num(s.value)) : s.value,
          s.unit ? el("span", { fontSize: "12px", color: P.muted, fontWeight: "700" }, [` ${s.unit}`]) : null,
        ]),
        el("p", { margin: "0", fontSize: "12px", fontWeight: "800", color: P.text }, [s.label]),
      ]);
    })
  );
}

function headingNode(block: Extract<ReportBlock, { type: "heading" }>) {
  return el("div", { display: "flex", alignItems: "baseline", gap: "10px", borderRight: `5px solid ${P.orange}`, paddingRight: "8px", marginTop: "4px" }, [
    el("p", { margin: "0", fontSize: "17px", fontWeight: "900", color: P.text }, [block.title]),
    block.note ? el("p", { margin: "0", fontSize: "12.5px", color: P.muted, fontWeight: "600" }, [block.note]) : null,
  ]);
}

function listNode(block: Extract<ReportBlock, { type: "list" }>) {
  if (!block.title) return el("p", { margin: "0", fontSize: "12.5px", color: P.muted, fontWeight: "600" }, [block.empty]);
  return el("div", { background: P.card, border: `1.5px solid ${P.line}`, borderRadius: "10px", padding: "6px 12px" }, [
    el("p", { margin: "0", fontWeight: "900", fontSize: "14px", color: P.text }, [block.title]),
    el("p", { margin: "0", fontSize: "13px", fontWeight: "600", lineHeight: "1.8", color: block.items.length ? TONE[block.tone ?? "default"] : P.muted }, [
      block.items.length ? block.items.join("، ") : block.empty,
    ]),
  ]);
}

function calendarNode(block: Extract<ReportBlock, { type: "calendar" }>) {
  const grid = el("div", { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "5px" });
  for (const d of WEEK_HEADER) grid.append(el("p", { margin: "0", textAlign: "center", fontWeight: "800", fontSize: "12.5px", color: P.text }, [d]));
  for (let i = 0; i < block.offset; i++) grid.append(el("div"));
  for (const day of block.days) {
    const t = CELL[day.tone];
    grid.append(
      el("div", { height: "52px", borderRadius: "7px", border: `1.5px solid ${t.border}`, background: t.bg, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", lineHeight: "1.3" }, [
        el("span", { fontWeight: "800", fontSize: "17px", color: t.text }, [String(day.day), day.half ? el("span", { fontSize: "12px", color: t.note }, [" ½"]) : null]),
        day.note ? el("span", { fontSize: "11px", fontWeight: "700", color: t.note }, [day.note]) : null,
      ])
    );
  }
  const legend = el(
    "div",
    { display: "flex", flexWrap: "wrap", gap: "2px 14px", fontSize: "11.5px", color: P.muted },
    (
      [
        ["green", "حاضر (وقت أول بصمة)"],
        ["red", "غائب"],
        ["amber", "نص يوم"],
        ["blue", "جمعة شغل"],
        ["gray", "إجازة / جمعة / إجازة رسمية"],
        ["none", "لسه / قبل البصمة أو التعيين"],
      ] as [Tone | "none", string][]
    ).map(([tone, label]) =>
      el("span", { display: "inline-flex", alignItems: "center", gap: "5px" }, [
        el("i", { width: "12px", height: "12px", borderRadius: "3px", background: CELL[tone].bg, border: `1.5px solid ${CELL[tone].border}`, display: "inline-block" }),
        label,
      ])
    )
  );
  return el("div", { display: "flex", flexDirection: "column", gap: "5px" }, [
    el("p", { margin: "0", fontWeight: "900", fontSize: "15px", color: P.text }, [block.title]),
    grid,
    legend,
  ]);
}

function profileNode(block: Extract<ReportBlock, { type: "profile" }>) {
  return el("div", { display: "flex", alignItems: "center", gap: "16px", background: P.card, border: `1.5px solid ${P.line}`, borderRadius: "12px", padding: "10px 14px" }, [
    el(
      "div",
      { width: "68px", height: "68px", flexShrink: "0", borderRadius: "50%", background: `linear-gradient(135deg, ${P.orange}, ${P.gold})`, color: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "26px", fontWeight: "900" },
      [block.initials]
    ),
    el("div", { flex: "1", minWidth: "0" }, [
      el("p", { margin: "0", fontSize: "21px", fontWeight: "900", color: P.text }, [block.name]),
      el(
        "div",
        { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "2px 14px", fontSize: "12.5px", marginTop: "2px" },
        block.fields.map(([label, value]) =>
          el("span", { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }, [el("span", { color: P.muted }, [`${label}: `]), el("b", {}, [/\d/.test(value) ? ltr(value) : value])])
        )
      ),
    ]),
  ]);
}

function breakdownNode(block: Extract<ReportBlock, { type: "breakdown" }>) {
  const box = el("div", { border: "2.5px solid #b45309", borderRadius: "12px", background: "#fffbf3", padding: "8px 16px", display: "flex", flexDirection: "column", gap: "2px" }, [
    el("p", { margin: "0 0 2px", color: "#92400e", fontWeight: "900", fontSize: "16px" }, [block.title]),
  ]);
  if (!block.rows.length) {
    box.append(el("p", { margin: "6px 0", textAlign: "center", color: P.muted, fontWeight: "600" }, [block.empty ?? "—"]));
    return box;
  }
  for (const r of block.rows) {
    const color = !r.value ? P.muted : r.sign === "−" ? "#dc2626" : r.sign === "+" ? "#15803d" : P.text;
    box.append(
      el("p", { margin: "0", display: "flex", justifyContent: "space-between", borderBottom: `1px solid ${P.line}`, padding: "1px 0", fontSize: "13.5px" }, [
        el("span", { fontWeight: "600" }, [r.label]),
        el("span", { fontWeight: "800", color }, [ltr(`${r.value && r.sign ? `${r.sign} ` : ""}${num(r.value)}`), r.unit ? ` ${r.unit}` : ""]),
      ])
    );
  }
  if (block.final) {
    box.append(
      el("div", { marginTop: "6px", borderRadius: "10px", background: "#16A34A", border: "2px solid #128a3e", padding: "2px 14px", display: "flex", justifyContent: "space-between", alignItems: "center" }, [
        el("span", { fontWeight: "900", fontSize: "17px", color: "#ffffff" }, [block.final.label]),
        el("span", { fontWeight: "900", fontSize: "26px", color: "#ffffff", lineHeight: "1.5" }, [ltr(num(block.final.value)), el("span", { fontSize: "13px", color: "#e7f8ee" }, [" ج.م"])]),
      ])
    );
  }
  return box;
}

function signaturesNode() {
  const box = (label: string) =>
    el("div", { flex: "1", border: `1.5px solid ${P.line}`, borderRadius: "10px", padding: "6px 14px 8px", background: P.card }, [
      el("p", { margin: "0", fontWeight: "900", fontSize: "14px", color: P.text }, [label]),
      el("div", { height: "46px", borderBottom: `1.5px dashed ${P.muted}` }),
      el("p", { margin: "3px 0 0", fontSize: "11.5px", color: P.muted }, ["الاسم: ............................   التاريخ: ....../....../........"]),
    ]);
  return el("div", { display: "flex", gap: "24px", marginTop: "8px" }, [box("المحاسب"), box("اعتماد المدير العام")]);
}

// ===== الصفحات - the pages =====
function pageShell(report: HrReport, W: number, H: number) {
  const pn = el("span", { fontWeight: "700" });
  const body = el("div", { flex: "1", minHeight: "0", position: "relative", overflow: "hidden", display: "flex", flexDirection: "column", gap: "9px" });
  const page = el(
    "div",
    { width: `${W}px`, height: `${H}px`, boxSizing: "border-box", padding: "20px 28px 12px", background: P.page, color: P.text, fontFamily: FONT, display: "flex", flexDirection: "column", gap: "10px", overflow: "hidden" },
    [
      el("div", { display: "flex", alignItems: "center", gap: "14px" }, [
        el("img", { width: "54px", height: "54px", objectFit: "contain" }, [], { src: "/logo.png", alt: "" }),
        el("div", { minWidth: "0", flex: "1" }, [
          el("p", { margin: "0", fontSize: "12px", color: P.muted, fontWeight: "800" }, [COMPANY]),
          el("p", { margin: "0", fontSize: "21px", fontWeight: "900", lineHeight: "1.4" }, [report.title]),
          el("p", { margin: "0", fontSize: "13px", color: P.text, fontWeight: "700" }, [report.range]),
        ]),
        el("p", { margin: "0", fontSize: "11.5px", color: P.muted, fontWeight: "700", flexShrink: "0", alignSelf: "flex-start" }, [report.issued]),
      ]),
      el("div", { height: "4px", borderRadius: "2px", background: `linear-gradient(to left, ${P.orange}, ${P.gold})` }),
      body,
      el("div", { display: "flex", justifyContent: "space-between", borderTop: `1px solid ${P.line}`, paddingTop: "4px", fontSize: "11px", color: P.muted }, [
        el("span", {}, [`لوحة متابعة الصفوة — ${report.title}`]),
        pn,
      ]),
    ]
  );
  page.setAttribute("dir", "rtl");
  return { page, body, pn };
}

function paginate(report: HrReport, host: HTMLElement) {
  const landscape = report.orientation === "landscape";
  const W = landscape ? 1123 : 794;
  const H = landscape ? 794 : 1123;
  const pages: { page: HTMLElement; body: HTMLElement; pn: HTMLElement }[] = [];
  let body!: HTMLElement;
  const newPage = () => {
    const shell = pageShell(report, W, H);
    host.append(shell.page);
    pages.push(shell);
    body = shell.body;
  };
  newPage();
  const used = () => {
    const last = body.lastElementChild as HTMLElement | null;
    return last ? last.offsetTop + last.offsetHeight : 0;
  };
  const fits = () => used() <= body.clientHeight;
  // بلوك واحد ميتقسمش: لو مدخلش يروح صفحة جديدة - an unbreakable block moves to a new page when it doesn't fit
  const place = (node: HTMLElement, room = 0) => {
    body.append(node);
    if (body.childElementCount > 1 && (!fits() || body.clientHeight - used() < room)) {
      node.remove();
      newPage();
      body.append(node);
    }
  };

  place(statsNode(report.stats));
  let heading = "";
  for (const block of report.blocks) {
    if (block.pdf === false) continue;
    if (block.type === "heading") {
      heading = block.title;
      if (block.pageBreak && body.childElementCount > 0) newPage();
      // العنوان ميفضلش لوحده آخر الصفحة - a heading never sits alone at the bottom of a page
      place(headingNode(block), 110);
    } else if (block.type === "table") {
      const cols = block.cols.length;
      const fontSize = cols > 14 ? 10.5 : cols > 10 ? 11.5 : 12.5;
      let shell = tableShell(block, fontSize, null);
      body.append(shell.wrap);
      const lines = block.rows.map((r, i) => rowNode(block, r, i, false));
      if (block.totals) lines.push(rowNode(block, block.totals, 0, true));
      for (const tr of lines) {
        shell.tbody.append(tr);
        if (fits()) continue;
        tr.remove();
        const empty = shell.tbody.childElementCount === 0;
        if (empty) shell.wrap.remove();
        newPage();
        shell = tableShell(block, fontSize, empty ? null : block.title ?? heading);
        body.append(shell.wrap);
        shell.tbody.append(tr);
      }
    } else if (block.type === "stats") place(statsNode(block.items));
    else if (block.type === "list") place(listNode(block));
    else if (block.type === "calendar") place(calendarNode(block));
    else if (block.type === "profile") place(profileNode(block));
    else if (block.type === "breakdown") place(breakdownNode(block));
  }
  place(signaturesNode());
  pages.forEach((p, i) => (p.pn.textContent = `صفحة ${i + 1} من ${pages.length}`));
  return { pages: pages.map((p) => p.page), W, H, landscape };
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// التقرير → ملف PDF بيتنزل - the report → a downloaded PDF file
export async function downloadReportPdf(report: HrReport, onProgress?: (done: number, total: number) => void) {
  const [{ toJpeg, getFontEmbedCSS }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  await Promise.all([document.fonts.load(`400 16px 'Cairo Variable'`), document.fonts.load(`900 16px 'Cairo Variable'`)]).catch(() => undefined);
  await document.fonts.ready;
  const host = el("div", { position: "fixed", left: "-30000px", top: "0", pointerEvents: "none" });
  document.body.appendChild(host);
  try {
    const { pages, W, H, landscape } = paginate(report, host);
    await Promise.all(Array.from(host.querySelectorAll("img")).map((img) => img.decode().catch(() => undefined)));
    const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: landscape ? "landscape" : "portrait", compress: true });
    const fontEmbedCSS = await getFontEmbedCSS(pages[0]);
    const pixelRatio = pages.length > 12 ? 1.6 : 2;
    for (let i = 0; i < pages.length; i++) {
      const url = await toJpeg(pages[i], { pixelRatio, quality: 0.92, fontEmbedCSS, backgroundColor: P.page, width: W, height: H });
      if (i > 0) pdf.addPage("a4", landscape ? "landscape" : "portrait");
      pdf.addImage(url, "JPEG", 0, 0, landscape ? 297 : 210, landscape ? 210 : 297);
      onProgress?.(i + 1, pages.length);
    }
    saveBlob(pdf.output("blob"), `${report.fileName}.pdf`.replace(/[\\/:*?"<>|]+/g, " "));
  } finally {
    host.remove();
  }
}
