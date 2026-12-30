// 📊 إكسيل تقارير الـ HR: نفس جداول الورق وألوانه وترتيبه - the HR reports' Excel: the papers' tables, colours and order
import type { Worksheet } from "exceljs";
import { HR_PLACES, HR_REPORTS, statusText, LEAVE_BLUE, OVERTIME_PURPLE, type HrModel, type HrReportId } from "@/lib/hr-daily-types";
import { weekDay } from "@/lib/ready-reports-types";
import { raster, sheetWriter } from "./export";
import { attendanceTitle, DAILY_HEAD, OVER_HEAD, OVER_RED, SAW_HEAD, slashDate, TABLE_COLOR, TOTAL_PINK } from "./hr-papers";

// رقم لو رقم (الإجماليات تتجمع في الإكسيل) - a number when numeric, so Excel can sum it
const value = (v: string) => (v !== "" && !Number.isNaN(Number(v)) ? Number(v) : v || null);
// يوم أو أكتر: شيت لكل تقرير في كل يوم. draw = ورق اليوم ده يترسم في holder (رسمة الإضافي) - one or more days: a sheet per report per day;
// draw = render that day's papers in the holder (the overtime chart)
export async function hrExcel(days: { day: string; m: HrModel }[], ids: HrReportId[], holder: HTMLElement, logo: string, draw: (i: number) => Promise<void>): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "EL SAFWA";
  const F = { font: "Calibri", bold: false };
  for (const [i, { day, m }] of Array.from(days.entries())) for (const id of ids) {
    if (id === "h4") await draw(i);
    const def = HR_REPORTS.find((r) => r.id === id)!;
    const ws: Worksheet = wb.addWorksheet(`${def.title}${days.length > 1 ? ` ${day.slice(8, 10)}-${day.slice(5, 7)}` : ""}`.slice(0, 31), {
      views: [{ rightToLeft: true, showGridLines: false }],
      pageSetup: { paperSize: 9, orientation: def.landscape ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 1, horizontalCentered: true },
    });
    const put = sheetWriter(ws);
    const widths = (...w: number[]) => w.forEach((x, i) => (ws.getColumn(i + 1).width = x));
    let r = 1;
    if (id === "h1" || id === "h2") {
      widths(5, 32, 16, 15, 11, 11, 13);
      put(r, 1, attendanceTitle(id, day), F, [r, 3]);
      put(r, 4, slashDate(day), { ...F, bold: true }, [r, 7]);
      m[id].sections.forEach((s, i) => {
        put(++r, 1, s.def.band || null, { ...F, bg: s.def.color, color: s.def.text }, [r, 7]);
        if (i === 0) {
          r++;
          ["م", "الاسم", "المسمى الوظيفي", "حضور / غياب", "حضور", "انصراف", "اضافي"].forEach((h, k) => put(r, k + 1, h, { ...F, bold: true }));
        }
        for (const x of s.rows) {
          r++;
          [x.no, x.name || null, x.title || null, statusText(x) || null, x.in || null, x.out || null, x.hours ? `${x.hours} ساعه` : null].forEach((v, k) =>
            put(r, k + 1, v, { ...F, bg: k === 3 && x.status === "leave" ? LEAVE_BLUE : k === 6 && x.hours ? OVERTIME_PURPLE : undefined })
          );
          if (x.mark) ws.getCell(r, 4).note = `✎ متعدل — البصمة ${x.mark.was.in ?? "—"} / ${x.mark.was.out ?? "—"} (${x.mark.reason}) — ${x.mark.by}`;
        }
      });
    } else if (id === "h3") {
      widths(5, 32, 15, 16, 20, 18);
      put(r, 1, `يومية عمال اليوميه ${weekDay(day)} ${slashDate(day)}`, { ...F, bold: true, size: 16 }, [r, 6]);
      for (const t of m.h3.tables) {
        put(++r, 1, HR_PLACES[t.id].title, { ...F, bold: true, size: 15, bg: TABLE_COLOR[t.id] }, [r, 6]);
        if (t.id !== "packing") {
          r++;
          (t.id === "saw" ? SAW_HEAD : DAILY_HEAD).forEach((h, k) => put(r, k + 1, h, { ...F, bold: true, bg: t.id === "saw" ? TABLE_COLOR.saw : undefined }));
        }
        for (const x of t.rows) {
          r++;
          [x.no, x.name || null, ...(t.id === "saw" ? [x.work || x.place, x.amount, x.status, x.notes] : [x.place, x.amount, x.work, x.notes]).map(value)].forEach((v, k) => put(r, k + 1, v, F));
        }
        put(++r, 1, "الاجمالي", { ...F, bold: true, size: 15, bg: TOTAL_PINK }, [r, 3]);
        put(r, 4, t.total, { ...F, bold: true, size: 15 }, [r, 6]);
        if (t.id !== "saw") r++;
      }
      put(++r, 1, "اجمالي اليوميات للمصنعين + المنشار", { ...F, bold: true, size: 15, bg: TOTAL_PINK }, [r, 3]);
      put(r, 4, m.h3.total, { ...F, bold: true, size: 18 }, [r, 6]);
    } else {
      widths(6, 30, 17, 13, 13, 14, 38);
      const B = { ...F, bold: true };
      ["مصنع الصفوه", "ادارة الانتاج والتشغيل", "قسم الموارد البشرية", "مصنع الانتاج - مصنع التعبئه"].forEach((line, i) => put(i + 1, 1, line, { ...B, bg: "#D9D9D9" }, [i + 1, 2]));
      put(5, 1, `اليوم: ${weekDay(day)}`, B, [5, 2]);
      put(6, 1, `الموافق: ${slashDate(day)}`, B, [6, 2]);
      put(3, 4, "اضافى العمال", { ...B, size: 20, color: OVER_RED, under: true }, [4, 5]);
      if (logo.startsWith("data:")) ws.addImage(wb.addImage({ base64: logo, extension: "png" }), { tl: { col: 6.3, row: 0.1 }, ext: { width: 110, height: 110 } });
      r = 7;
      OVER_HEAD.forEach((h, k) => put(r, k + 1, h, { ...B, bg: OVER_RED }));
      for (let i = 0; i < Math.max(12, m.h4.rows.length); i++) {
        const x = m.h4.rows[i];
        r++;
        put(r, 1, i + 1, B);
        put(r, 2, x?.name ?? null, { ...B, under: true });
        put(r, 3, x?.title ?? null, { ...B, color: "#C00000" });
        put(r, 4, x?.hours ?? null, B);
        put(r, 5, x?.rate ?? null, { ...B, color: "#C00000" });
        put(r, 6, x?.total ?? null, B);
        put(r, 7, x?.tasks || null, { ...B, color: "#C00000" });
      }
      const svg = holder.querySelector<SVGSVGElement>('[data-chart="h4-pie"]');
      if (svg) {
        const [w, h] = [svg.width.baseVal.value, svg.height.baseVal.value];
        const src = await raster(new XMLSerializer().serializeToString(svg), w, h, 2, "image/png", true);
        ws.addImage(wb.addImage({ base64: src, extension: "png" }), { tl: { col: 1.5, row: r + 0.5 }, ext: { width: w, height: h } });
      }
      r += 14;
      put(r, 1, "القليوبية - مركز الخانكة - منطقة الصفا الصناعية", F, [r, 4]);
      put(r, 5, "الصفوة لانتاج الفحم النباتى", F, [r, 7]);
      put(++r, 1, "Alqalyubiat - markaz alkhanikat - mintaqat alsafa alsinaeia", B, [r, 4]);
      put(r, 5, "alsafwa for producing charcoal", B, [r, 7]);
    }
  }
  return new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
