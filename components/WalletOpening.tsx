"use client";

// ➕ رصيد افتتاحي على محفظة / خزنة، و📱 رقم المحفظة: للأدمن بس (السيرفر بيفحص تاني). المبلغ والتاريخ و«من حساب» ← مراجعة القيد ← ERPNext
// An opening balance on a wallet / box, and the wallet's phone number: the admins only (the server checks again). Amount, date and the
// account it comes from → a review of the entry → ERPNext
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import useSWR from "swr";
import { ExternalLink } from "lucide-react";
import { useViewer } from "@/lib/share-context";
import { shortName } from "@/lib/treasury-entry-types";
import { inPreview } from "@/lib/view-as-client";
import type { OpeningOptions, OpeningPreview, OpeningResult, OpeningTarget } from "@/lib/wallet-opening-types";
import { btnGreen, btnMain, btnPlain, errorText, field, getJson, Modal, postJson } from "./control/ui";
import { DateButton } from "./DatePick";
import { digits, PartySearch, Search, type Pick } from "./TreasuryEntry";

const URL_ = "/api/wallets/opening";
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const useAdmin = () => useViewer().admin && !inPreview();
// الكارت كله بيتداس عليه (بيفتح التفاصيل)، فالشباك في portal وبيوقف الضغطة - the whole card is clickable, so the window sits in a portal and keeps its clicks
const Layer = ({ children }: { children: ReactNode }) => createPortal(<div onClick={(e) => e.stopPropagation()}>{children}</div>, document.body);
const Alert = ({ text }: { text: string | null }) => (text ? <p role="alert" className="rounded-xl border border-statusRed/50 bg-statusRed/10 px-3 py-2 text-[15px] font-bold text-statusRed">{text}</p> : null);

export function OpeningButton({ target, label, className = "" }: { target: OpeningTarget; label: string; className?: string }) {
  const admin = useAdmin();
  const [open, setOpen] = useState(false);
  if (!admin) return null;
  return (
    <>
      <button type="button" data-opening={target.id} onClick={(e) => (e.stopPropagation(), setOpen(true))} className={`rounded-xl border border-brandOrange/50 bg-brandOrange/10 px-3 py-0.5 text-[14px] font-bold text-brandOrange hover:bg-brandOrange/20 max-[1023px]:min-h-[44px] ${className}`}>➕ رصيد افتتاحي</button>
      {open && <Layer><Sheet target={target} label={label} onClose={() => setOpen(false)} /></Layer>}
    </>
  );
}

function Sheet({ target, label, onClose }: { target: OpeningTarget; label: string; onClose: () => void }) {
  const { data, error, mutate } = useSWR<OpeningOptions>(`${URL_}?kind=${target.kind}&id=${encodeURIComponent(target.id)}`, getJson, { revalidateOnFocus: false });
  const [key] = useState(() => `tent-open-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`); // نفس المفتاح لحد ما الشباك يتقفل - the same key until closed
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState<string | null>(null);
  const [from, setFrom] = useState("");
  const [party, setParty] = useState<Pick | null>(null);
  const [note, setNote] = useState("");
  const [review, setReview] = useState<OpeningPreview | null>(null);
  const [done, setDone] = useState<OpeningResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const day = date ?? data?.today ?? "";
  const account = data?.accounts.find((a) => a.name === from);
  const ready = !!data && !!day && Number(amount) > 0 && !!account && (!account.party || !!party);
  const body = { target, amount: Number(amount), date: day, from, party: party?.id ?? null, note, key };
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    run(async () => {
      setDone(await postJson<OpeningResult>(URL_, body));
    });
  return (
    <Modal title={done ? "✅ اتسجل في ERPNext" : review ? "🔎 راجع القيد" : `➕ رصيد افتتاحي — ${label}`} onClose={() => !busy && onClose()}>
      {done ? (
        <div className="flex flex-col gap-3" data-opening-done>
          <a href={done.url} target="_blank" rel="noopener noreferrer" className="flex min-h-[48px] items-center gap-2 rounded-xl border border-statusGreen/50 bg-statusGreen/10 px-3 text-[17px] font-bold text-white">
            <span className="flex-1 font-numbers" dir="ltr">{done.name}</span>
            <span className="flex items-center gap-1 text-[14px] text-brandOrange">ERPNext <ExternalLink size={16} /></span>
          </a>
          <p className="text-[14px] text-gray-400">لو فيه غلطة: إلغاء من سجل العمليات مع السبب.</p>
          <button type="button" onClick={onClose} className={`${btnMain} min-h-[48px]`}>تمام</button>
        </div>
      ) : !data ? (
        <div className="grid min-h-[180px] place-items-center text-center text-[17px]">
          {error ? <div><p className="mb-3 font-bold text-statusRed">{errorText(error)}</p><button type="button" onClick={() => void mutate()} className={btnPlain}>🔄 جرب تاني</button></div> : <p className="text-gray-400">بيجيب الحسابات…</p>}
        </div>
      ) : review ? (
        <div className="flex flex-col gap-3" data-opening-review>
          <p className="text-[16px] text-gray-300">📅 <b className="font-numbers text-white">{review.date.split("-").reverse().join("/")}</b></p>
          {([["مدين", "text-sky-300", review.debit, review.target], ["دائن", "text-amber-300", review.credit, review.from]] as const).map(([side, tone, name, b]) => (
            <div key={side} className="rounded-2xl border border-cardBorder bg-background/40 p-3 text-[15px]">
              <div className="flex items-baseline gap-3"><b className={tone}>{side}</b><span className="min-w-0 flex-1 break-words font-bold text-white">{shortName(name)}</span><b className="font-numbers text-[18px] text-white">{fmt(review.amount)}</b></div>
              <p className="mt-1 text-gray-400">الرصيد <span dir="ltr" className="font-numbers text-gray-200">{fmt(b.before)}</span> ← <span dir="ltr" className="font-numbers font-extrabold text-brandOrange">{fmt(b.after)}</span></p>
            </div>
          ))}
          <p className="break-words text-[15px] text-gray-300">{review.party && <>👤 <b className="text-white">{review.party}</b> · </>}{review.note}</p>
          {review.warnings.map((w) => <p key={w} className="rounded-xl border border-statusAmber/50 bg-statusAmber/10 px-3 py-2 text-[15px] font-bold text-statusAmber">⚠️ {w}</p>)}
          <Alert text={problem} />
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => (setReview(null), setProblem(null))} className={`${btnPlain} min-h-[50px]`}>↩️ رجوع</button>
            <button type="button" disabled={busy} onClick={save} className={`${btnMain} min-h-[50px] flex-1 !text-[18px]`}>{busy ? "بيتسجل في ERPNext…" : "✅ سجّل القيد"}</button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => (e.preventDefault(), ready && void run(async () => setReview(await postJson<OpeningPreview>(URL_, { ...body, preview: true }))))} className="flex flex-col gap-3" data-opening-form>
          <p className="text-[15px] text-gray-300">الرصيد دلوقتي: <b dir="ltr" className="font-numbers text-[18px] text-white">{fmt(data.balance)}</b> ج.م</p>
          <input value={amount} onChange={(e) => setAmount(digits(e.target.value))} inputMode="decimal" dir="ltr" placeholder="المبلغ" aria-label="المبلغ" className={`${field} min-h-[50px] w-full text-center font-numbers !text-[22px] font-extrabold`} />
          <div className="flex items-center gap-3 text-[16px] font-bold text-gray-200">التاريخ<DateButton value={day} onChange={setDate} min={data.min ?? undefined} max={data.today} /></div>
          <Search label="من حساب" value={account ? { id: account.name, name: shortName(account.name) } : null} onPick={(p) => (setFrom(p?.id ?? ""), setParty(null))} items={data.accounts.map((a) => ({ id: a.name, name: a.name.replace(/ - AC$/, "") }))} />
          {account?.party && <PartySearch key={account.name} type={account.party} known={account.parties} value={party} onPick={setParty} />}
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="ملاحظة (اختياري)" aria-label="ملاحظة" className={`${field} min-h-[46px] w-full`} />
          <Alert text={problem} />
          <button type="submit" disabled={!ready || busy} className={`${btnGreen} min-h-[50px] !text-[18px]`}>{busy ? "بيراجع…" : "🔎 راجع قبل الحفظ"}</button>
        </form>
      )}
    </Modal>
  );
}

// 📱 رقم المحفظة على الكارت: بيبان لو موجود، والأدمن بيعدّله - the wallet's number on the card: shown when set, edited by the admins
export function WalletPhone({ wallet, name, phones, fontSize }: { wallet: string; name: string; phones: string[]; fontSize: string }) {
  const admin = useAdmin();
  const [saved, setSaved] = useState<string[] | null>(null);
  const [value, setValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const shown = (saved ?? phones).join(" / ");
  const text = shown ? <span dir="ltr" className="font-numbers">{shown}</span> : "ضيف الرقم";
  if (!admin) return shown ? <span className="font-bold text-gray-300" style={{ fontSize }}>📱 {text}</span> : null;
  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const out = await postJson<{ phone: string }>(URL_, { action: "phone", wallet, phone: value });
      setSaved(out.phone ? [out.phone] : []);
      setValue(null);
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" data-wallet-phone={wallet} onClick={(e) => (e.stopPropagation(), setProblem(null), setValue(shown))} title="رقم فودافون كاش" className="rounded-full border border-cardBorder px-2 font-bold leading-[1.7] text-gray-300 whitespace-nowrap hover:text-white max-[1023px]:min-h-[44px]" style={{ fontSize }}>📱 {text} ✏️</button>
      {value !== null && (
        <Layer>
          <Modal title={`📱 رقم ${name}`} onClose={() => !busy && setValue(null)}>
            <form onSubmit={(e) => (e.preventDefault(), void save())} className="flex flex-col gap-3">
              <input value={value} onChange={(e) => setValue(digits(e.target.value).replace(/\D/g, "").slice(0, 11))} inputMode="numeric" dir="ltr" placeholder="01xxxxxxxxx" aria-label="رقم فودافون كاش" autoFocus className={`${field} min-h-[50px] w-full text-center font-numbers !text-[22px] font-extrabold`} />
              <p className="text-[14px] text-gray-400">بيظهر تحت اسم المحفظة في تطبيق المناديب والمصنع وعلى الفاتورة.</p>
              <Alert text={problem} />
              <button type="submit" disabled={busy} className={`${btnMain} min-h-[48px]`}>{busy ? "بيتحفظ…" : "حفظ"}</button>
            </form>
          </Modal>
        </Layer>
      )}
    </>
  );
}
