"use client";

// قايمة عملاء كارت مؤشر في صفحة الخط: جدول نضيف (الاسم، المنطقة، الموبايل، آخر شرا، باكت الشهر، المديونية) ببحث وترتيب.
// الضغط على صف بيفتح العميل
// A KPI card's customers on a route page: a clean table (name, area, mobile, last purchase, month packets, debt) with search
// and sort. Clicking a row opens the customer
import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { normalizeArabic } from "@/lib/arabic";
import type { CustomerRow } from "@/lib/customer-types";
import { useShareScope } from "@/lib/share-context";
import { fmtDate, Money, N } from "./common";
import type { ListPrintMeta } from "./list-print";

export type ListSort = "name" | "area" | "last" | "packets" | "debt";
const SORT_LABEL: Record<ListSort, string> = { packets: "باكت الشهر", debt: "المديونية", last: "آخر شرا", name: "الاسم", area: "المنطقة" };
// الاتجاه الطبيعي لكل عمود - each column's natural direction
const DEFAULT_DESC: Record<ListSort, boolean> = { packets: true, debt: true, last: true, name: false, area: false };

const STATUS_DOT: Record<CustomerRow["activity"], { cls: string; title: string }> = {
  active: { cls: "bg-statusGreen", title: "نشط" },
  notActive: { cls: "bg-statusAmber", title: "مش نشط" },
  stopped: { cls: "bg-statusRed", title: "متوقف" },
};

export default function KpiList({ title, color, rows, defaultSort, onOpen, onClose, print }: {
  title: string;
  print?: Omit<ListPrintMeta, "extra"> & { extra?: string }; // 🖨️ طباعة القايمة - printing the list
  color: string; // لون رقم الكارت (كلاس) - the KPI color (class)
  rows: CustomerRow[];
  defaultSort: { key: ListSort; desc: boolean };
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState(defaultSort);
  const shown = useMemo(() => {
    const q = normalizeArabic(query);
    const digits = query.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, "");
    const out = rows.filter((r) => {
      if (!q) return true;
      if (normalizeArabic(r.name).includes(q) || normalizeArabic(r.area ?? "").includes(q)) return true;
      return digits.length >= 3 && (r.mobile ?? "").replace(/\D/g, "").includes(digits);
    });
    const val = (r: CustomerRow): string | number =>
      sort.key === "name" ? r.name : sort.key === "area" ? r.area ?? "" : sort.key === "packets" ? r.month.packets : sort.key === "debt" ? r.debt : r.lastDate ?? "";
    return out.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      // اللي مشتراش دايما في الآخر لما الترتيب بآخر شرا - never bought always last when sorting by last purchase
      if (sort.key === "last" && (x === "" || y === "")) return x === y ? 0 : x === "" ? 1 : -1;
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ar");
      return (sort.desc ? -c : c) || a.name.localeCompare(b.name, "ar");
    });
  }, [rows, query, sort]);
  // 🖨️ طباعة: PDF / Excel من الداتا اللي متحملة (اللي ظاهر بالبحث والترتيب) - print what is shown, from the loaded data
  const share = useShareScope(); // لينك المشاركة: من غير تنزيل - a share link: no downloads
  const [printOpen, setPrintOpen] = useState(false);
  const [printing, setPrinting] = useState<"pdf" | "xlsx" | null>(null);
  const doPrint = async (kind: "pdf" | "xlsx") => {
    if (!print || printing) return;
    setPrintOpen(false);
    setPrinting(kind);
    try {
      const meta: ListPrintMeta = { ...print, extra: [print.extra, query.trim() ? `بحث: ${query.trim()}` : ""].filter(Boolean).join(" · ") || undefined };
      const mod = await import("./list-print");
      await (kind === "pdf" ? mod.downloadListPdf(shown, meta) : mod.downloadListExcel(shown, meta));
    } catch (e) {
      alert(`مقدرناش نجهز الملف: ${e instanceof Error ? e.message : e}`);
    } finally {
      setPrinting(null);
    }
  };
  const pick = (key: ListSort) => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: DEFAULT_DESC[key] }));
  const th = (key: ListSort, label: string, cls = "") => (
    <th className={`px-3 py-2 font-bold text-gray-400 whitespace-nowrap border-b border-cardBorder ${cls}`}>
      <button type="button" onClick={() => pick(key)} className={`inline-flex items-center gap-1 hover:text-white ${sort.key === key ? "text-white" : ""}`}>
        {label}
        <span className="text-[10px] text-brandOrange w-2">{sort.key === key ? (sort.desc ? "▼" : "▲") : ""}</span>
      </button>
    </th>
  );
  const td = "px-3 border-b border-cardBorder/50 whitespace-nowrap";

  return (
    <div className="flex-1 min-h-[340px] flex flex-col rounded-2xl border border-cardBorder bg-card/90 overflow-hidden">
      {/* العنوان + البحث + الترتيب - title, search, sort */}
      <div className="shrink-0 flex flex-wrap items-center gap-3 px-4 py-2.5 border-b border-cardBorder">
        <h2 className={`text-[18px] font-extrabold ${color}`}>{title}</h2>
        <span className="text-gray-400 text-[14px]">
          <N value={shown.length} className="text-white font-bold" />
          {shown.length !== rows.length && (
            <>
              {" "}من <N value={rows.length} />
            </>
          )}{" "}
          عميل
        </span>
        <div className="relative w-[260px] max-[1599px]:w-[210px]">
          <Search size={15} className="absolute top-1/2 -translate-y-1/2 start-2.5 text-gray-500 pointer-events-none" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث بالاسم / المنطقة / الموبايل"
            className="w-full rounded-xl border border-cardBorder bg-background/80 ps-8 pe-7 py-1.5 text-[14px] text-white placeholder:text-gray-500 outline-none focus:border-brandOrange"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} className="absolute top-1/2 -translate-y-1/2 end-2 text-gray-500 hover:text-white" aria-label="امسح">
              <X size={14} />
            </button>
          )}
        </div>
        <label className="flex items-center gap-1.5 text-[13px] text-gray-400">
          ترتيب
          <select
            value={sort.key}
            onChange={(e) => pick(e.target.value as ListSort)}
            className="rounded-lg border border-cardBorder bg-background px-2 py-1 text-[14px] font-bold text-gray-200 outline-none focus:border-brandOrange"
          >
            {(Object.keys(SORT_LABEL) as ListSort[]).map((k) => (
              <option key={k} value={k}>
                {SORT_LABEL[k]}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => setSort((s) => ({ ...s, desc: !s.desc }))} className="rounded-lg border border-cardBorder px-1.5 py-0.5 text-gray-300 hover:text-white" title="اعكس الترتيب">
            {sort.desc ? "▼" : "▲"}
          </button>
        </label>
        {print && !share && (
          <div className="relative ms-auto">
            <button
              type="button"
              disabled={!!printing}
              onClick={() => setPrintOpen((o) => !o)}
              className="flex items-center gap-1 px-3 py-1 rounded-xl border border-cardBorder text-gray-300 hover:text-white hover:bg-white/5 text-[14px] font-bold disabled:opacity-50"
              title="اطبع / نزّل القايمة زي ما هي ظاهرة"
            >
              {printing ? "⏳ جاري التجهيز..." : "🖨️ طباعة"}
            </button>
            {printOpen && (
              <>
                <div className="fixed inset-0 z-[5]" onClick={() => setPrintOpen(false)} />
                <div className="absolute top-full mt-1 end-0 z-[6] min-w-[170px] rounded-xl border border-cardBorder bg-card shadow-xl p-1 flex flex-col">
                  <button type="button" onClick={() => void doPrint("pdf")} className="text-start px-3 py-2 rounded-lg text-[14px] font-bold text-gray-200 hover:bg-white/5">
                    📄 PDF للطباعة
                  </button>
                  <button type="button" onClick={() => void doPrint("xlsx")} className="text-start px-3 py-2 rounded-lg text-[14px] font-bold text-gray-200 hover:bg-white/5">
                    📊 Excel
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={onClose}
          className={`${print && !share ? "" : "ms-auto "}flex items-center gap-1 px-3 py-1 rounded-xl border border-cardBorder text-gray-300 hover:text-white hover:bg-white/5 text-[14px] font-bold`}
          title="رجوع للعجلة"
        >
          <X size={15} /> اقفل القايمة
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        <table className="w-full border-separate border-spacing-0 text-[15px] max-[1599px]:text-[14px] leading-[2.4]">
          <thead className="sticky top-0 z-[1] bg-card text-start">
            <tr>
              <th className="px-3 py-2 w-10 font-bold text-gray-500 border-b border-cardBorder">#</th>
              {th("name", "العميل", "text-start")}
              {th("area", "المنطقة", "text-start")}
              <th className="px-3 py-2 font-bold text-gray-400 whitespace-nowrap border-b border-cardBorder text-start">الموبايل</th>
              {th("last", "آخر شرا", "text-start")}
              {th("packets", "باكت الشهر", "text-center")}
              {th("debt", "المديونية", "text-center")}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => {
              const dot = STATUS_DOT[r.activity];
              return (
                <tr key={r.id} onClick={() => onOpen(r.id)} className="cursor-pointer hover:bg-white/[0.04]">
                  <td className={`${td} text-center text-gray-500 font-numbers text-[13px]`}>{i + 1}</td>
                  <td className={`${td} max-w-[320px]`}>
                    <span className="flex items-center gap-2 min-w-0">
                      <span className={`shrink-0 w-2.5 h-2.5 rounded-full ${dot.cls}`} title={dot.title} />
                      <span className="truncate font-bold text-white">{r.name}</span>
                      {r.isNew && <span className="shrink-0 text-[11px] font-bold text-sky-300 border border-sky-400/40 bg-sky-400/10 rounded-full px-1.5 leading-[1.6]">جديد</span>}
                    </span>
                  </td>
                  <td className={`${td} text-gray-300 max-w-[220px] truncate`}>{r.area ?? "—"}</td>
                  <td className={`${td} text-gray-300 font-numbers`} dir="ltr" style={{ textAlign: "right" }}>
                    {r.mobile ?? "—"}
                  </td>
                  <td className={td}>
                    {r.lastDate ? (
                      <span className="text-gray-200">
                        {fmtDate(r.lastDate)} <span className={`text-[12px] ${r.activity === "stopped" ? "text-statusRed" : r.activity === "notActive" ? "text-statusAmber" : "text-gray-500"}`}>({r.daysSince} يوم)</span>
                      </span>
                    ) : (
                      <span className="text-statusRed">مشتراش</span>
                    )}
                  </td>
                  <td className={`${td} text-center`}>
                    <N value={r.month.packets} className={r.month.packets ? "text-brandYellow font-bold" : "text-gray-600"} />
                  </td>
                  <td className={`${td} text-center`}>
                    {r.debt > 0.5 ? <Money value={r.debt} className="text-brandOrange font-bold" /> : <span className="text-gray-600">—</span>}
                  </td>
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-gray-400">
                  مفيش عملاء{query ? " بالبحث ده" : ""}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
