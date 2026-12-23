"use client";

// 🖨️ تقرير يوم المندوب: صفحة A4 واحدة (فاتحة للطباعة، عربي RTL بخط Cairo) بتتعرض معاينة وبتتنزل صورة PNG أو PDF.
// الصفحة بتتصور في المتصفح (html-to-image، الخط متضمن) فالعربي بيطلع زي الشاشة بالظبط في الملفين. اليوم الطويل: الصفوف
// والخط بيصغروا لحد ما يدخل صفحة واحدة، ولو مستحيل: صورة أطول / PDF على أكتر من صفحة (القطع بين الصفوف). قراية بس
// A rep's daily report: one A4 page (light, print-friendly, Arabic RTL in Cairo) shown as a preview and downloaded as a
// PNG or a PDF. The page is captured in the browser (html-to-image, the font embedded), so the Arabic reads exactly as on
// screen in both files. A long day shrinks rows and type until it fits one page; if it can't: a taller image / a PDF
// over more pages (cut between rows). Read only
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { DayReport as Report, DayReportInvoice } from "@/lib/day-report-types";
import { formatNumber, formatTime12, toEnglishDigits } from "@/lib/format";

const W = 794; // A4 بـ 96dpi - A4 at 96 dpi
const H = 1123;
const FONT = "'Cairo Variable', 'Cairo Numbers', Arial, sans-serif";
const COMPANY = "مصنع الصفوة للفحم";
const DENSITIES = [1, 0.93, 0.86, 0.8, 0.74, 0.68, 0.62];
const C = {
  text: "#1d2230",
  muted: "#5b6577",
  line: "#e2ddd5",
  zebra: "#f7f8fa",
  card: "#fbfaf8",
  head: "#c9500a",
  orange: "#e8700f",
  green: "#15803d",
  red: "#b91c1c",
  blue: "#1d4ed8",
  amber: "#b45309",
};
const WEEKDAYS = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];

// السالب / الموجب جوه عزل LTR عشان العلامة متتنقلش في العربي - signs inside an LTR isolate so they stay put in RTL
const ltr = (text: string) => `\u2066${text}\u2069`;
const n = (v: number) => (v < 0 ? ltr(formatNumber(Math.round(v * 100) / 100)) : formatNumber(Math.round(v * 100) / 100));
const dmy = (date: string) => date.split("-").reverse().join("-");
const weekday = (date: string) => WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
const time12 = (t: string) => (t ? formatTime12(t, true) : "—");
const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").trim();
export const reportFileName = (r: Pick<Report, "rep" | "date">) => safeName(`تقرير-${r.rep.name}-${r.date}`);

// ===== الصفحة نفسها (ستايل inline عشان الصورة تطلع زي المعاينة) - the page itself (inline styles so the capture matches) =====
function Page({ r, density, pageRef }: { r: Report; density: number; pageRef: React.Ref<HTMLDivElement> }) {
  const f = (px: number) => `${Math.round(px * density * 10) / 10}px`;
  const cellPad = `${f(2.5)} ${f(5)}`;
  const th: React.CSSProperties = { background: C.head, color: "#fff", fontWeight: 800, fontSize: f(11.5), padding: cellPad, textAlign: "center", whiteSpace: "nowrap", border: `1px solid ${C.head}` };
  const td: React.CSSProperties = { fontSize: f(12), padding: cellPad, textAlign: "center", borderBottom: `1px solid ${C.line}`, verticalAlign: "middle", lineHeight: 1.35 };
  const tdStart: React.CSSProperties = { ...td, textAlign: "start" };
  const table: React.CSSProperties = { width: "100%", borderCollapse: "collapse", tableLayout: "auto" };
  const section = (title: string, extra?: React.ReactNode) => (
    <div style={{ display: "flex", alignItems: "baseline", gap: f(8), margin: `${f(9)} 0 ${f(4)}`, borderBottom: `2px solid ${C.orange}`, paddingBottom: f(2) }}>
      <span style={{ fontSize: f(14.5), fontWeight: 900, color: C.text }}>{title}</span>
      {extra && <span style={{ fontSize: f(11.5), color: C.muted, fontWeight: 600 }}>{extra}</span>}
    </div>
  );
  const s = r.summary;
  const factory = r.rep.factory;
  const boxes: [string, string, string?, string?][] = [
    ["الباكت المباع", n(s.packets), undefined, C.text],
    ["المبيعات", `${n(s.amount)}`, "ج.م", C.text],
    ["الخصومات", `${n(s.discount)}`, "ج.م", s.discount ? C.blue : C.muted],
    ["فلوس دخلت النهارده", `${n(s.moneyIn)}`, "ج.م", C.green],
    ["الباقي على العملاء (آجل)", `${n(s.remaining)}`, "ج.م", s.remaining ? C.red : C.muted],
    ["التحصيلات", `${n(s.collections.amount)}`, `ج.م · ${s.collections.count} تحصيل`, s.collections.amount ? C.green : C.muted],
    ["عدد العملاء", n(s.customers), `${s.invoices} فاتورة${s.returns ? ` · ${s.returns} مرتجع` : ""}`, C.text],
    [factory ? "النقدي اللي دخل" : "نقدي مع المندوب", `${n(s.cashWithRep)}`, "ج.م", C.amber],
  ];
  const byId = new Map(r.invoices.map((i) => [i.id, i]));
  const live = r.invoices.filter((i) => !i.isReturn);
  const sum = (pick: (i: DayReportInvoice) => number, rows = r.invoices) => rows.reduce((a, i) => a + pick(i), 0);
  const empty = (text: string) => <p style={{ fontSize: f(12), color: C.muted, margin: `${f(2)} 0` }}>{text}</p>;

  return (
    <div
      ref={pageRef}
      dir="rtl"
      lang="ar"
      style={{ width: `${W}px`, minHeight: `${H}px`, boxSizing: "border-box", padding: `${f(22)} ${f(26)} ${f(18)}`, background: "#ffffff", color: C.text, fontFamily: FONT, display: "flex", flexDirection: "column" }}
    >
      {/* الهيدر - header */}
      <div style={{ display: "flex", alignItems: "center", gap: f(12), borderBottom: `3px solid ${C.orange}`, paddingBottom: f(8) }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="" style={{ width: f(58), height: f(58), objectFit: "contain" }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: f(20), fontWeight: 900, lineHeight: 1.2 }}>
            {COMPANY} <span style={{ color: C.orange }}>· تقرير يومي</span>
          </div>
          <div style={{ fontSize: f(15), fontWeight: 800, lineHeight: 1.5 }}>
            {r.rep.name}
            <span style={{ color: C.muted, fontWeight: 700 }}>
              {" "}
              · {r.rep.van}
              {r.rep.line ? ` · ${r.rep.line}` : ""}
            </span>
          </div>
        </div>
        <div style={{ textAlign: "end" }}>
          <div style={{ fontSize: f(18), fontWeight: 900, lineHeight: 1.25 }}>
            {weekday(r.date)} <span style={{ fontFamily: FONT }}>{dmy(r.date)}</span>
          </div>
          <div style={{ fontSize: f(11), color: C.muted }}>
            اتطبع {dmy(new Date(r.generatedAt).toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }))} · {formatTime12(r.generatedAt, true)}
          </div>
        </div>
      </div>

      {/* أ. الملخص - summary */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: f(6), marginTop: f(9) }}>
        {boxes.map(([label, value, unit, color]) => (
          <div key={label} style={{ border: `1px solid ${C.line}`, background: C.card, borderRadius: f(8), padding: `${f(4)} ${f(8)}` }}>
            <div style={{ fontSize: f(11), color: C.muted, fontWeight: 700, whiteSpace: "nowrap" }}>{label}</div>
            <div style={{ fontSize: f(19), fontWeight: 900, color, lineHeight: 1.3, whiteSpace: "nowrap" }}>
              {value} {unit && <span style={{ fontSize: f(10.5), fontWeight: 700, color: C.muted }}>{unit}</span>}
            </div>
          </div>
        ))}
      </div>

      {/* ب. المبيعات - sales */}
      {section("المبيعات", `${s.invoices} فاتورة${s.returns ? ` · ${s.returns} مرتجع` : ""}`)}
      {r.invoices.length === 0 ? (
        empty("مفيش بيع اليوم ده")
      ) : (
        <table style={table}>
          <thead>
            <tr>
              {["#", "الوقت", "العميل", "المنطقة", "الأصناف", "باكت", "الإجمالي", "خصم", "المدفوع", "الباقي", "الدفع"].map((h) => (
                <th key={h} style={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.invoices.map((inv, i) => {
              const addon = inv.addOnOf && byId.has(inv.addOnOf);
              const bg = inv.isReturn ? "#fff1f1" : addon ? "#fff7ed" : i % 2 ? C.zebra : "#fff";
              return (
                <tr key={inv.id} style={{ background: bg }} data-row>
                  <td style={{ ...td, color: C.muted }}>{i + 1}</td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{time12(inv.time)}</td>
                  <td style={{ ...tdStart, fontWeight: 700 }}>
                    {addon && <span style={{ color: C.orange, fontWeight: 900 }}>↳ </span>}
                    {toEnglishDigits(inv.customer)}
                    {inv.isReturn && <span style={{ color: C.red, fontWeight: 900 }}> (مرتجع)</span>}
                    {inv.addOnOf && <div style={{ fontSize: f(10), color: C.orange, fontWeight: 700 }}>➕ إضافة على فاتورة {inv.addOnOf}</div>}
                  </td>
                  <td style={{ ...td, color: C.muted }}>{inv.area ? toEnglishDigits(inv.area) : "—"}</td>
                  <td style={{ ...tdStart, fontSize: f(11) }}>{inv.items || "—"}</td>
                  <td style={{ ...td, fontWeight: 800 }}>{n(inv.packets)}</td>
                  <td style={{ ...td, fontWeight: 800 }}>{n(inv.total)}</td>
                  <td style={{ ...td, color: inv.discount ? C.blue : C.muted }}>{inv.discount ? n(inv.discount) : "—"}</td>
                  <td style={{ ...td, color: C.green }}>{inv.paid ? n(inv.paid) : "—"}</td>
                  <td style={{ ...td, color: inv.remaining ? C.red : C.muted, fontWeight: inv.remaining ? 800 : 400 }}>{inv.remaining ? n(inv.remaining) : "—"}</td>
                  <td style={{ ...tdStart, fontSize: f(10.5) }}>
                    {inv.method}
                    {inv.transfer && (
                      <div style={{ color: C.amber, fontWeight: 700 }}>
                        ⏳ تحويل {n(inv.transfer.expected)}
                        {inv.transfer.approved ? ` · اتأكد ${n(inv.transfer.approved)}` : ""}
                        {inv.transfer.pending ? ` · مستني ${n(inv.transfer.pending)}` : ""}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            <tr style={{ background: "#fdf0e4", fontWeight: 900 }} data-row>
              <td style={{ ...tdStart, fontWeight: 900 }} colSpan={5}>
                الإجمالي
              </td>
              <td style={{ ...td, fontWeight: 900 }}>{n(sum((i) => i.packets))}</td>
              <td style={{ ...td, fontWeight: 900 }}>{n(sum((i) => i.total))}</td>
              <td style={{ ...td, fontWeight: 900, color: C.blue }}>{n(sum((i) => i.discount))}</td>
              <td style={{ ...td, fontWeight: 900, color: C.green }}>{n(sum((i) => i.paid))}</td>
              <td style={{ ...td, fontWeight: 900, color: C.red }}>{n(sum((i) => i.remaining, live))}</td>
              <td style={td} />
            </tr>
          </tbody>
        </table>
      )}

      {/* ج. التحصيلات - collections */}
      {section("التحصيلات (فلوس من غير بيع)", s.collections.count ? `${s.collections.count} تحصيل · ${n(s.collections.amount)} ج.م` : undefined)}
      {r.collections === null ? (
        empty("سجل التحصيلات مش متاح دلوقتي")
      ) : r.collections.length === 0 ? (
        empty("مفيش تحصيلات اليوم ده")
      ) : (
        <table style={table}>
          <thead>
            <tr>
              {["الوقت", "العميل", "المبلغ", "الطريقة", "الرصيد قبل ← بعد", "الإيصال"].map((h) => (
                <th key={h} style={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.collections.map((c, i) => (
              <tr key={c.receiptNo} style={{ background: i % 2 ? C.zebra : "#fff" }} data-row>
                <td style={{ ...td, whiteSpace: "nowrap" }}>{time12(c.time)}</td>
                <td style={{ ...tdStart, fontWeight: 700 }}>{toEnglishDigits(c.customer)}</td>
                <td style={{ ...td, fontWeight: 800, color: C.green }}>
                  {n(c.amount)}
                  {c.failed > 0 && <div style={{ fontSize: f(10), color: C.red }}>متسجلش {n(c.failed)}</div>}
                </td>
                <td style={{ ...tdStart, fontSize: f(11) }}>
                  {c.parts && c.parts.length > 1
                    ? c.parts.map((p, j) => (
                        <div key={j}>
                          {p.label} <b>{n(p.amount)}</b>
                        </div>
                      ))
                    : c.method}
                </td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>
                  {c.before === null ? "—" : n(c.before)} ← {c.after === null ? "—" : n(c.after)}
                </td>
                <td style={{ ...td, color: C.muted, fontSize: f(10.5) }}>{c.receiptNo}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* د + هـ: الفلوس بالطريقة + الأصناف - money by method + products */}
      <div style={{ display: "grid", gridTemplateColumns: "1.45fr 1fr", gap: f(14) }}>
        <div>
          {section("الفلوس اللي دخلت بالطريقة")}
          <table style={table}>
            <thead>
              <tr>
                {["الطريقة", "من البيع", "من التحصيل", "الإجمالي"].map((h) => (
                  <th key={h} style={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.money.length === 0 && (
                <tr data-row>
                  <td style={{ ...td, color: C.muted }} colSpan={4}>
                    مفيش فلوس دخلت
                  </td>
                </tr>
              )}
              {r.money.map((m, i) => (
                <tr key={m.key} style={{ background: i % 2 ? C.zebra : "#fff" }} data-row>
                  <td style={{ ...tdStart, fontWeight: 700, fontSize: f(11) }}>{m.key}</td>
                  <td style={td}>{m.sales ? n(m.sales) : "—"}</td>
                  <td style={td}>{m.collections ? n(m.collections) : "—"}</td>
                  <td style={{ ...td, fontWeight: 800 }}>{n(m.total)}</td>
                </tr>
              ))}
              {r.transfers.count > 0 && (
                <tr data-row>
                  <td style={{ ...tdStart, fontWeight: 700, fontSize: f(11), color: C.amber }}>⏳ تحويل آجل ({r.transfers.count})</td>
                  <td style={{ ...td, fontSize: f(11) }} colSpan={2}>
                    <span style={{ color: C.green }}>اتأكد {n(r.transfers.approved)}</span> · <span style={{ color: C.amber }}>مستني {n(r.transfers.pending)}</span>
                  </td>
                  <td style={{ ...td, fontWeight: 800 }}>{n(r.transfers.approved)}</td>
                </tr>
              )}
              <tr style={{ background: "#fdf0e4" }} data-row>
                <td style={{ ...tdStart, fontWeight: 900 }}>الإجمالي</td>
                <td style={{ ...td, fontWeight: 900 }}>{n(r.money.reduce((a, m) => a + m.sales, 0))}</td>
                <td style={{ ...td, fontWeight: 900 }}>{n(r.money.reduce((a, m) => a + m.collections, 0))}</td>
                <td style={{ ...td, fontWeight: 900, color: C.green }}>{n(s.moneyIn)}</td>
              </tr>
            </tbody>
          </table>
          <div style={{ marginTop: f(5), border: `2px solid ${C.amber}`, background: "#fffbeb", borderRadius: f(8), padding: `${f(3)} ${f(10)}`, display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: 900 }}>
            <span style={{ fontSize: f(12.5) }}>{factory ? "النقدي اللي دخل" : "نقدي المفروض مع المندوب"}</span>
            <span style={{ fontSize: f(15.5), color: C.amber }}>
              {n(s.cashWithRep)} <span style={{ fontSize: f(10.5) }}>ج.م</span>
            </span>
          </div>
          <div style={{ fontSize: f(10), color: C.muted, marginTop: f(2) }}>= النقدي من البيع + النقدي من التحصيل</div>
        </div>
        <div>
          {section("الأصناف اللي اتباعت", s.packets ? `${n(s.packets)} باكت` : undefined)}
          {r.columns.length === 0 ? (
            empty("مفيش بيع")
          ) : (
            <table style={table}>
              <tbody>
                {r.columns.map((c, i) => (
                  <tr key={c.label} style={{ background: i % 2 ? C.zebra : "#fff" }} data-row>
                    <td style={{ ...tdStart, fontWeight: 700 }}>{c.label}</td>
                    <td style={{ ...td, fontWeight: 900, width: "40%" }}>{n(c.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* و. العربية - the truck (مش للمصنع - not for the factory) */}
      {r.truck && (
        <>
          {section("العربية", "تحميل / تفريغ اليوم + الرصيد آخر اليوم")}
          {r.truck.moves.length === 0 ? (
            empty("مفيش تحميل ولا تفريغ اليوم ده")
          ) : (
            <table style={table}>
              <thead>
                <tr>
                  {["الوقت", "النوع", "من / إلى", "الأصناف", "الكمية", "رقم الحركة"].map((h) => (
                    <th key={h} style={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.truck.moves.map((m, i) => (
                  <tr key={m.id} style={{ background: i % 2 ? C.zebra : "#fff" }} data-row>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>{time12(m.time)}</td>
                    <td style={{ ...td, fontWeight: 800, color: m.kind === "load" ? C.green : m.kind === "unload" ? C.red : C.text }}>{m.kind === "load" ? "تحميل" : m.kind === "unload" ? "تفريغ" : "تحويل"}</td>
                    <td style={{ ...td, fontSize: f(11) }}>{m.other || "—"}</td>
                    <td style={{ ...tdStart, fontSize: f(11) }}>{m.items}</td>
                    <td style={{ ...td, fontWeight: 800 }}>{m.qty > 0 ? ltr(`+${n(m.qty)}`) : n(m.qty)}</td>
                    <td style={{ ...td, color: C.muted, fontSize: f(10) }}>{m.id}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: f(5), marginTop: f(5), fontSize: f(12) }} data-row>
            <span style={{ fontWeight: 900 }}>رصيد العربية آخر اليوم:</span>
            {r.truck.stock === null ? (
              <span style={{ color: C.muted }}>مش متاح</span>
            ) : r.truck.stock.length === 0 ? (
              <span style={{ color: C.muted }}>فاضية</span>
            ) : (
              <>
                {r.truck.stock.map((x) => (
                  <span key={x.name} style={{ border: `1px solid ${C.line}`, background: C.card, borderRadius: "999px", padding: `0 ${f(8)}`, fontWeight: 700 }}>
                    {x.name} <b>{n(x.qty)}</b>
                  </span>
                ))}
                <span style={{ fontWeight: 900, color: C.orange }}>= {n(r.truck.stockTotal ?? 0)}</span>
              </>
            )}
          </div>
        </>
      )}

      {r.notes.length > 0 && <p style={{ fontSize: f(10.5), color: C.red, marginTop: f(6) }}>⚠ {r.notes.join(" · ")}</p>}

      {/* ز. الإجمالي + التوقيعات - totals + signatures */}
      <div style={{ flex: 1, minHeight: f(8) }} />
      <div data-row style={{ marginTop: f(10), borderTop: `2px solid ${C.text}`, paddingTop: f(5), fontSize: f(12.5), fontWeight: 800, display: "flex", flexWrap: "wrap", gap: `0 ${f(14)}` }}>
        <span>الإجمالي:</span>
        <span>{s.invoices} فاتورة</span>
        <span>{n(s.packets)} باكت</span>
        <span>مبيعات {n(s.amount)} ج.م</span>
        <span>خصم {n(s.discount)}</span>
        <span style={{ color: C.green }}>دخل {n(s.moneyIn)}</span>
        <span style={{ color: C.red }}>آجل {n(s.remaining)}</span>
        <span>تحصيل {n(s.collections.amount)}</span>
      </div>
      <div data-row style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: f(24), marginTop: f(10) }}>
        {["توقيع المندوب", "توقيع المحاسب"].map((label) => (
          <div key={label} style={{ border: `1px solid ${C.muted}`, borderRadius: f(8), height: f(64), padding: `${f(4)} ${f(10)}`, fontSize: f(12), fontWeight: 800, color: C.muted }}>
            {label}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: f(9.5), color: C.muted, marginTop: f(6) }}>
        <span>لوحة متابعة الصفوة — تقرير يومي</span>
        <span>{r.rep.name} · {dmy(r.date)}</span>
      </div>
    </div>
  );
}

// ===== الملفات - the files =====
function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

async function capture(node: HTMLElement) {
  const { toCanvas, getFontEmbedCSS } = await import("html-to-image");
  await Promise.all([document.fonts.load(`400 16px 'Cairo Variable'`), document.fonts.load(`900 16px 'Cairo Variable'`)]).catch(() => undefined);
  await document.fonts.ready;
  await Promise.all(Array.from(node.querySelectorAll("img")).map((img) => img.decode().catch(() => undefined)));
  const fontEmbedCSS = await getFontEmbedCSS(node);
  const height = Math.max(H, node.scrollHeight);
  const canvas = await toCanvas(node, { pixelRatio: 2, fontEmbedCSS, backgroundColor: "#ffffff", width: W, height, canvasWidth: W, canvasHeight: height });
  return { canvas, height, scale: canvas.width / W };
}

// أماكن القطع بين الصفوف (لو التقرير أطول من صفحة) - cut points between rows (when the report is taller than a page)
function pageCuts(node: HTMLElement, height: number): number[] {
  const top = node.getBoundingClientRect().top;
  const scale = node.getBoundingClientRect().height / node.offsetHeight || 1;
  const ends = Array.from(node.querySelectorAll<HTMLElement>("[data-row], thead"))
    .map((el) => (el.getBoundingClientRect().bottom - top) / scale)
    .sort((a, b) => a - b);
  const cuts = [0];
  while (height - cuts[cuts.length - 1] > H) {
    const start = cuts[cuts.length - 1];
    const fit = ends.filter((e) => e > start + 40 && e <= start + H);
    cuts.push(fit.length ? fit[fit.length - 1] : start + H);
  }
  cuts.push(height);
  return cuts;
}

export async function downloadPng(node: HTMLElement, name: string) {
  const { canvas } = await capture(node);
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
  if (!blob) throw new Error("png");
  saveBlob(blob, `${name}.png`);
}

export async function downloadPdf(node: HTMLElement, name: string) {
  const [{ canvas, height, scale }, { jsPDF }] = await Promise.all([capture(node), import("jspdf")]);
  const cuts = pageCuts(node, height);
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  for (let i = 0; i < cuts.length - 1; i++) {
    const page = document.createElement("canvas");
    page.width = Math.round(W * scale);
    page.height = Math.round(H * scale);
    const ctx = page.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, page.width, page.height);
    const y = Math.round(cuts[i] * scale);
    const h = Math.round((cuts[i + 1] - cuts[i]) * scale);
    ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
    if (i > 0) pdf.addPage("a4", "portrait");
    pdf.addImage(page.toDataURL("image/jpeg", 0.93), "JPEG", 0, 0, 210, 297);
  }
  pdf.setProperties({ title: name });
  saveBlob(pdf.output("blob"), `${name}.pdf`);
}

// ===== المعاينة + الزرارين - the preview + the two buttons =====
export function DayReportModal({ rep, date: initialDate, minDate, maxDate, onClose }: { rep: string; date: string; minDate?: string; maxDate?: string; onClose: () => void }) {
  const [date, setDate] = useState(initialDate);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"png" | "pdf" | null>(null);
  const [density, setDensity] = useState(0);
  const [fit, setFit] = useState(0.5);
  const [pageH, setPageH] = useState(H);
  const page = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    setReport(null);
    setError(null);
    setDensity(0);
    fetch(`/api/sales/day-report?rep=${encodeURIComponent(rep)}&date=${date}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!live) return;
        if (!res.ok) setError(body.error ?? "التقرير مش متاح دلوقتي");
        else setReport(body as Report);
      })
      .catch(() => live && setError("غير متصل — جرب تاني بعد شوية"));
    return () => {
      live = false;
    };
  }, [rep, date]);

  // صفحة واحدة: صغّر لحد ما يدخل - one page: shrink until it fits
  useLayoutEffect(() => {
    if (!report || !page.current) return;
    if (page.current.scrollHeight > H + 1 && density < DENSITIES.length - 1) setDensity(density + 1);
    else setPageH(page.current.scrollHeight);
  }, [report, density]);

  // المعاينة على قد الشاشة - the preview sized to the screen
  useLayoutEffect(() => {
    const measure = () => box.current && setFit(Math.min(1, (box.current.clientWidth - 8) / W));
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const save = useCallback(
    async (kind: "png" | "pdf") => {
      if (!report || !page.current || busy) return;
      setBusy(kind);
      try {
        await (kind === "png" ? downloadPng : downloadPdf)(page.current, reportFileName(report));
      } catch (e) {
        console.error("[day-report] export failed:", e);
        alert("الملف ما اتعملش — جرب تاني");
      } finally {
        setBusy(null);
      }
    },
    [report, busy]
  );

  const pages = report ? Math.ceil((pageH - 1) / H) : 1;
  const btn = "h-11 rounded-xl px-4 text-[16px] font-extrabold whitespace-nowrap disabled:opacity-50";
  // جوه لوحة المندوب زي باقي اللوحات (على الموبايل الصفحة كلها متصغرة) - inside the rep panel like the other overlays
  return (
    <div className="fixed inset-0 below-hdr z-[90] flex flex-col bg-black/85" onClick={onClose} role="dialog" aria-label="تقرير اليوم">
      <div className="shrink-0 flex flex-wrap items-center gap-2 px-3 py-2 bg-card border-b border-cardBorder" onClick={(e) => e.stopPropagation()}>
        <p className="text-[18px] font-extrabold text-white">🖨️ تقرير اليوم</p>
        <input
          type="date"
          value={date}
          min={minDate}
          max={maxDate}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          aria-label="اليوم"
          className="h-10 rounded-lg border border-cardBorder bg-background/70 px-2 font-numbers text-[16px] text-white [color-scheme:dark]"
        />
        <span className="flex-1" />
        <button type="button" disabled={!report || !!busy} onClick={() => save("png")} className={`${btn} border border-brandOrange/70 bg-brandOrange/15 text-brandOrange`}>
          {busy === "png" ? "جاري التحميل..." : "⬇️ صورة (PNG)"}
        </button>
        <button type="button" disabled={!report || !!busy} onClick={() => save("pdf")} className={`${btn} bg-brandOrange text-white`}>
          {busy === "pdf" ? "جاري التحميل..." : "⬇️ PDF"}
        </button>
        <button type="button" onClick={onClose} aria-label="إغلاق" className="p-2 rounded-xl border border-cardBorder text-gray-300 hover:text-white">
          <X size={24} />
        </button>
      </div>
      {report && pages > 1 && (
        <p className="shrink-0 bg-amber-500/15 text-amber-300 text-center text-[14px] font-bold py-1" onClick={(e) => e.stopPropagation()}>
          اليوم طويل: الـ PDF هيطلع {pages} صفحات والصورة أطول
        </p>
      )}
      <div ref={box} className="flex-1 min-h-0 overflow-auto p-1 sm:p-4" onClick={(e) => e.stopPropagation()}>
        {error ? (
          <p className="text-center text-xl text-gray-300 mt-16">{error}</p>
        ) : !report ? (
          <p className="text-center text-xl text-gray-400 mt-16">جاري تحضير التقرير...</p>
        ) : (
          <div style={{ width: W * fit, height: pageH * fit, margin: "0 auto" }} dir="ltr">
            <div style={{ width: W, transform: `scale(${fit})`, transformOrigin: "top left", boxShadow: "0 4px 30px rgba(0,0,0,.5)" }}>
              <Page r={report} density={DENSITIES[density]} pageRef={page} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
