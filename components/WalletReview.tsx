"use client";

// 🔍 مراجعة المحفظة مع الإكسل: الزرار (وعليه آخر نتيجة) والشاشة: ارفع الملف ← اختار الشيتات والفترة ← الأرقام والقوايم. مفيش أي
// تسجيل تلقائي: «سجّلها» بتفتح ERPNext متعبّي وإنت اللي بتحفظ
// Reviewing a wallet against its Excel: the button (carrying the last result) and the screen: upload → sheets and period → totals and
// lists. Nothing is posted automatically: "record it" opens a filled ERPNext form and you save it
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { FileSpreadsheet, X } from "lucide-react";
import { formatNumber, toEnglishDigits } from "@/lib/format";
import { useCan } from "@/lib/share-context";
import type { ExcelLine, MatchRow, ReviewResult, ReviewState, SheetInfo, SystemLine } from "@/lib/wallet-review-types";
import { cairoToday, DaysButton } from "./DatePick";

const API = "/api/wallets/review";
const money = (n: number) => formatNumber(Math.round(n * 100) / 100);
const dm = (d: string) => `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;
const Money = ({ n, className = "" }: { n: number; className?: string }) => <bdi dir="ltr" className={`font-numbers tabular-nums ${className}`}>{money(n)}</bdi>;
const monthEnd = (day: string) => {
  const d = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0));
  return d.toISOString().slice(0, 10);
};
function ago(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (min < 1) return "دلوقتي";
  if (min < 60) return `من ${min} دقيقة`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? "من ساعة" : `من ${h} ساعة`;
  const d = Math.round(h / 24);
  return d === 1 ? "من يوم" : `من ${d} يوم`;
}
async function send(body: FormData | Record<string, unknown>) {
  const form = body instanceof FormData;
  const res = await fetch(API, { method: "POST", ...(form ? { body } : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? (res.status === 413 ? "الملف كبير قوي" : `HTTP ${res.status}`));
  return data;
}
const getState = async (url: string): Promise<ReviewState> => {
  const res = await fetch(url, { cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
};

export default function WalletReviewButton({ wallet, title }: { wallet: string; title: string }) {
  const allowed = useCan("wallet_review");
  const [open, setOpen] = useState(false);
  const { data, error, mutate } = useSWR<ReviewState>(allowed ? `${API}?wallet=${encodeURIComponent(wallet)}` : null, getState, { revalidateOnFocus: false });
  if (!allowed) return null;
  const last = data?.result;
  return (
    <>
      <button
        type="button"
        data-wallet-review
        onClick={() => setOpen(true)}
        className={`min-h-[44px] rounded-xl border px-3 text-start font-bold leading-tight whitespace-nowrap ${last && last.diff !== 0 ? "border-statusAmber/70 bg-statusAmber/10 text-statusAmber" : last ? "border-statusGreen/60 bg-statusGreen/10 text-statusGreen" : "border-cardBorder bg-background/70 text-gray-200 hover:border-gray-500"}`}
      >
        <span className="block text-[15px]">🔍 مراجعة مع الإكسل</span>
        {last && (
          <span className="block text-[13px] font-semibold">
            {last.diff === 0 ? "✅ مظبوط" : <>فرق <Money n={Math.abs(last.diff)} /></>} · {ago(last.at)}
          </span>
        )}
      </button>
      {open && <ReviewSheet wallet={wallet} title={title} state={data ?? null} loadError={error instanceof Error ? error.message : null} onState={(s) => void mutate(s, { revalidate: false })} onClose={() => setOpen(false)} />}
    </>
  );
}

function ReviewSheet({ wallet, title, state, loadError, onState, onClose }: { wallet: string; title: string; state: ReviewState | null; loadError: string | null; onState: (s: ReviewState) => void; onClose: () => void }) {
  const today = cairoToday();
  const [file, setFile] = useState<File | null>(null);
  const [sheets, setSheets] = useState<SheetInfo[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(monthEnd(today));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const result = state?.result ?? null;

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation(); // الشاشة دي بس اللي بتقفل، مش تفاصيل المحفظة - closes this screen only, not the wallet details
      onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);

  const run = async (label: string, job: () => Promise<void>) => {
    if (busy) return;
    setBusy(label);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصلت مشكلة");
    } finally {
      setBusy(null);
    }
  };
  const choose = (f: File | undefined) =>
    f &&
    run("بقرا الملف…", async () => {
      const form = new FormData();
      form.set("action", "sheets");
      form.set("file", f);
      const { sheets: found } = (await send(form)) as { sheets: SheetInfo[] };
      setFile(f);
      setSheets(found);
      // آخر اختيار للمحفظة دي - this wallet's last choice
      setPicked((state?.sheets ?? []).filter((n) => found.some((s) => s.name === n)));
    });
  const review = () =>
    file &&
    run("بطابق السطور مع ERPNext…", async () => {
      const form = new FormData();
      form.set("action", "run");
      form.set("file", file);
      form.set("wallet", wallet);
      form.set("sheets", JSON.stringify(picked));
      form.set("from", from);
      form.set("to", to);
      onState(await send(form));
      setSheets(null);
      setFile(null);
    });
  const ignore = (key: string, on: boolean) => run("ثانية…", async () => onState(await send({ action: on ? "ignore" : "restore", wallet, key })));

  return (
    <div className="fixed inset-0 below-hdr z-[60] flex items-center justify-center bg-black/75 p-4 max-[639px]:p-2" onClick={(e) => { e.stopPropagation(); onClose(); }} role="dialog" aria-modal="true" aria-label={`مراجعة ${title} مع الإكسل`}>
      <div data-review-sheet className="flex max-h-full w-full max-w-[1200px] flex-col overflow-hidden rounded-2xl border border-cardBorder bg-card text-[15px]" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center gap-3 border-b border-cardBorder px-4 py-3">
          <h2 className="min-w-0 flex-1 truncate text-[20px] font-extrabold text-white">🔍 مراجعة {toEnglishDigits(title)} مع الإكسل</h2>
          <input ref={input} type="file" accept=".xlsx" className="hidden" data-review-file onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" disabled={!!busy} onClick={() => input.current?.click()} className="flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border border-brandOrange bg-brandOrange/15 px-4 font-bold text-brandOrange disabled:opacity-50">
            <FileSpreadsheet size={20} /> {result || sheets ? "ملف جديد" : "ارفع الإكسل"}
          </button>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="shrink-0 rounded-xl border border-cardBorder bg-background/70 p-2.5 text-gray-300 hover:text-white">
            <X size={22} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 max-[639px]:p-3">
          {busy && <p role="status" className="mb-3 rounded-xl border border-cardBorder bg-background/60 px-4 py-2 font-bold text-gray-200">⏳ {busy}</p>}
          {(error || loadError) && <p role="alert" className="mb-3 rounded-xl border border-statusRed/60 bg-statusRed/10 px-4 py-2 font-bold text-statusRed">{error ?? loadError}</p>}
          {sheets ? (
            <section data-review-setup className="flex flex-col gap-4">
              <div>
                <h3 className="mb-2 text-[17px] font-bold text-white">1) الشيتات بتاعت المحفظة دي</h3>
                <div className="grid grid-cols-1 gap-2 min-[560px]:grid-cols-2 min-[900px]:grid-cols-3">
                  {sheets.map((s) => {
                    const on = picked.includes(s.name);
                    return (
                      <button key={s.name} type="button" aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== s.name) : [...picked, s.name])} className={`rounded-xl border px-3 py-2 text-start ${on ? "border-brandOrange bg-brandOrange/15" : "border-cardBorder bg-background/60 hover:border-gray-500"}`}>
                        <span className={`block text-[17px] font-bold ${on ? "text-brandOrange" : "text-gray-100"}`}>{on ? "☑" : "☐"} {s.name}</span>
                        <span className="block text-gray-400">
                          {s.lines} سطر{s.from && s.to ? <> · من {dm(s.from)} لـ {dm(s.to)}</> : ""} · الرصيد <Money n={s.closing} className="text-gray-200" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-[17px] font-bold text-white">2) الفترة</h3>
                <DaysButton from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} className="min-h-[44px] px-4" />
              </div>
              <div className="flex flex-wrap gap-3">
                <button type="button" disabled={!!busy || !picked.length} onClick={() => void review()} className="min-h-[48px] rounded-xl bg-brandOrange px-6 text-[17px] font-extrabold text-black disabled:opacity-40">راجع ({picked.length} شيت)</button>
                <button type="button" disabled={!!busy} onClick={() => { setSheets(null); setFile(null); }} className="min-h-[48px] rounded-xl border border-cardBorder px-5 font-bold text-gray-300">إلغاء</button>
              </div>
              <p className="text-gray-500">الملف بيتقري وبيتقفل على طول، مش بيتخزن. اللي بيتحفظ النتيجة بس.</p>
            </section>
          ) : result ? (
            <Result result={result} ignored={state?.ignored ?? {}} busy={!!busy} onIgnore={ignore} />
          ) : (
            !busy && !loadError && <p className="py-12 text-center text-[17px] text-gray-400">{state ? "ارفع ملف الإكسل، وهقولك إيه اللي ناقص هنا أو هناك." : "جاري التحميل…"}</p>
          )}
        </div>
      </div>
    </div>
  );
}

type Tab = "excel" | "system" | "matched";
function Result({ result: r, ignored, busy, onIgnore }: { result: ReviewResult; ignored: ReviewState["ignored"]; busy: boolean; onIgnore: (key: string, on: boolean) => void }) {
  const open = <T extends { key: string }>(list: T[]) => list.filter((l) => !ignored[l.key]);
  const x = open(r.excelOnly);
  const s = open(r.systemOnly);
  const [tab, setTab] = useState<Tab>(x.length || !s.length ? "excel" : "system");
  const list = tab === "excel" ? r.excelOnly : r.systemOnly;
  const rows: [string, number, number][] = [["رصيد أول", r.excel.opening, r.system.opening], ["وارد", r.excel.in, r.system.in], ["منصرف", r.excel.out, r.system.out], ["الرصيد", r.excel.closing, r.system.closing]];
  const edges = r.matched.filter((m) => m.edge).length;
  const total = (lines: { dir: string; amount: number }[], dir: string) => lines.filter((l) => l.dir === dir).reduce((t, l) => t + l.amount, 0);
  const chip = (id: Tab, label: string, on: string) => (
    <button key={id} type="button" data-tab={id} aria-pressed={tab === id} onClick={() => setTab(id)} className={`min-h-[44px] rounded-xl border px-4 font-bold ${tab === id ? on : "border-cardBorder bg-background/60 text-gray-300"}`}>{label}</button>
  );
  return (
    <div data-review-result className="flex flex-col gap-3">
      <p className="text-gray-400">
        {r.file} · {r.sheets.map((a) => `«${a.name}»`).join(" + ")} · من {dm(r.from)} لـ {dm(r.to)} · راجعها <b className="text-gray-200">{r.by}</b> {ago(r.at)}
      </p>
      <table className="w-full table-fixed border-separate border-spacing-0 overflow-hidden rounded-xl border border-cardBorder text-center">
        <thead><tr className="bg-background/70 text-gray-400"><th className="py-2 text-start ps-3">ج.م</th><th>الإكسل</th><th>السيستم</th><th>الفرق</th></tr></thead>
        <tbody>
          {rows.map(([label, a, b], i) => {
            const d = Math.round((a - b) * 100) / 100;
            const last = i === rows.length - 1;
            return (
              <tr key={label} className={last ? "text-[19px] font-extrabold max-[639px]:text-[17px]" : "text-[17px] font-bold max-[639px]:text-[15px]"}>
                <th scope="row" className="border-t border-cardBorder py-2 ps-3 text-start text-gray-300">{label}</th>
                <td className="border-t border-cardBorder text-white"><Money n={a} /></td>
                <td className="border-t border-cardBorder text-white"><Money n={b} /></td>
                <td className={`border-t border-cardBorder ${d === 0 ? "text-statusGreen" : "text-statusAmber"}`}>{d === 0 ? "✅ 0" : <Money n={d} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {(r.warnings.length > 0 || edges > 0 || r.pending.count > 0 || !!r.holding?.extra) && (
        <ul className="flex flex-col gap-1 rounded-xl border border-cardBorder bg-background/50 px-4 py-2 text-gray-300">
          {!!r.holding?.extra && <li className="text-statusAmber">⚠️ «تحت التأكيد» رصيده فيه <Money n={r.holding.extra} /> مالهاش دفعة مستنية: غالبًا تأكيد زيادة أو ناقص</li>}
          {r.pending.count > 0 && <li>📥 السيستم داخل فيه {r.pending.count} لسه مستني التأكيد (<Money n={r.pending.amount} />)</li>}
          {edges > 0 && <li>📅 {edges} متطابق بس تاريخه على حدود الفترة (يوم في الإكسل ويوم تاني في السيستم)، فرصيد أول والوارد / المنصرف ممكن يفرقوا بيه</li>}
          {r.warnings.map((w) => <li key={w}>⚠️ {w}</li>)}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {chip("excel", `🟠 في الإكسل بس (${x.length})`, "border-orange-400 bg-orange-400/15 text-orange-300")}
        {chip("system", `🔵 في السيستم بس (${s.length})`, "border-sky-400 bg-sky-400/15 text-sky-300")}
        {chip("matched", `✅ متطابق (${r.matched.length})`, "border-statusGreen bg-statusGreen/15 text-statusGreen")}
      </div>
      {tab === "matched" ? (
        <div className="flex flex-col gap-2">{r.matched.map((m, i) => <Matched key={i} m={m} />)}</div>
      ) : (
        <>
          {list.length > 0 && <p className="text-gray-400">وارد <Money n={total(list, "in")} className="text-statusGreen" /> · منصرف <Money n={total(list, "out")} className="text-statusRed" /></p>}
          {!list.length && <p className="py-6 text-center text-[17px] font-bold text-statusGreen">✅ مفيش</p>}
          {[...open<ExcelLine | SystemLine>(list), ...list.filter((l) => ignored[l.key])].map((l) => (
            <Line key={l.key} line={l} r={r} busy={busy} ignored={ignored[l.key] ?? null} onIgnore={onIgnore} />
          ))}
        </>
      )}
    </div>
  );
}

const Amount = ({ l }: { l: { dir: string; amount: number } }) => <span className={`shrink-0 text-[17px] font-extrabold ${l.dir === "in" ? "text-statusGreen" : "text-statusRed"}`}>{l.dir === "in" ? "وارد" : "منصرف"} <Money n={l.amount} /></span>;
const DocLink = ({ l }: { l: SystemLine }) => <a href={l.url} target="_blank" rel="noreferrer" dir="ltr" className="font-numbers text-sky-300 underline underline-offset-4">{l.voucher}</a>;

// فورم ERPNext متعبّي: وارد = استلام في المحفظة، منصرف = دفع منها - a filled ERPNext form: in = received into the wallet, out = paid from it
function newEntryUrl(r: ReviewResult, l: ExcelLine): string {
  const q = new URLSearchParams({ payment_type: l.dir === "in" ? "Receive" : "Pay", posting_date: l.date, paid_amount: String(l.amount), received_amount: String(l.amount), [l.dir === "in" ? "paid_to" : "paid_from"]: r.account, reference_no: `إكسل ${l.sheet} صف ${l.row}`, reference_date: l.date });
  return `${r.erp}/app/payment-entry/new?${q}`;
}
function Line({ line: l, r, busy, ignored, onIgnore }: { line: ExcelLine | SystemLine; r: ReviewResult; busy: boolean; ignored: { by: string } | null; onIgnore: (key: string, on: boolean) => void }) {
  const [copied, setCopied] = useState(false);
  const btn = "flex min-h-[44px] items-center rounded-xl border px-3 font-bold disabled:opacity-50";
  const system = "voucher" in l ? l : null;
  // سطر جاهز للصق في الإكسل: وارد | منصرف | بيان - a row ready to paste into the sheet: in | out | note
  const copy = () => navigator.clipboard.writeText([l.dir === "in" ? l.amount : "", l.dir === "out" ? l.amount : "", l.text].join("\t")).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => undefined);
  return (
    <div data-line className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-4 py-2.5 ${ignored ? "border-cardBorder/60 opacity-60" : "border-cardBorder bg-background/60"}`}>
      <div className="min-w-[220px] flex-1">
        <p className="flex flex-wrap items-baseline gap-x-3"><b className="font-numbers text-gray-300">{dm(l.date)}</b><Amount l={l} /><span className="font-bold text-white">{l.text}</span></p>
        <p className="text-gray-400">{system ? <><DocLink l={system} />{system.rep && <> · {system.rep}</>}{system.pending && " · 📥 مستني التأكيد"}</> : <>شيت «{(l as ExcelLine).sheet}» صف {(l as ExcelLine).row}</>}</p>
        {l.hint && <p className="font-semibold text-statusAmber">⚠️ {l.hint}</p>}
        {ignored && <p className="text-gray-500">متجاهل — {ignored.by}</p>}
      </div>
      <div className="flex gap-2">
        {!ignored && (system ? <button type="button" onClick={() => void copy()} className={`${btn} border-brandOrange/70 text-brandOrange`}>{copied ? "✅ اتنسخت" : "✏️ سجّلها في الإكسل (نسخ)"}</button> : <a href={newEntryUrl(r, l as ExcelLine)} target="_blank" rel="noreferrer" className={`${btn} border-brandOrange/70 text-brandOrange`}>✏️ سجّلها</a>)}
        <button type="button" disabled={busy} onClick={() => onIgnore(l.key, !ignored)} className={`${btn} border-cardBorder text-gray-300`}>{ignored ? "↩️ رجّعها" : "تجاهل"}</button>
      </div>
    </div>
  );
}
function Matched({ m }: { m: MatchRow }) {
  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-1 rounded-xl border border-cardBorder bg-background/50 px-4 py-2 min-[760px]:grid-cols-2">
      <div>{m.excel.map((l) => <p key={l.key}><b className="font-numbers text-gray-400">{dm(l.date)}</b> <Amount l={l} /> <span className="text-gray-200">{l.text}</span></p>)}
        {m.edge && <p className="text-[13px] text-gray-500">📅 على حدود الفترة</p>}{m.rep && <p className="text-[13px] text-statusAmber">⚠️ المندوب مختلف — راجعها</p>}</div>
      <div>{m.system.map((l) => <p key={l.key}><b className="font-numbers text-gray-400">{dm(l.date)}</b> <Money n={l.amount} className="font-bold text-gray-100" /> <span className="text-gray-300">{l.text}</span> <DocLink l={l} /></p>)}</div>
    </div>
  );
}
