"use client";

// 🔔 تغييرات العملاء (للأدمن): فوق طلبات الشيل اللي عليها مديونية (موافقة / رفض)، وتحت كل تعديل / لوكيشن / شيل بالقديم والجديد
// ومين وإمتى. فتح الصفحة بيعلّم الجديد «اتشاف» في الجرس - customer changes (admins): removal requests with a debt on top
// (approve / reject), then every edit / location / removal with old, new, who and when. Opening the page marks them as seen
import { useEffect, useMemo, useRef, useState } from "react";
import { dashboardConfig } from "@/config/dashboard.config";
import { cairoDateOf, cairoTimeOf } from "@/lib/cairo-day";
import { reasonText, type CustomerChange, type CustomerChangesPayload } from "@/lib/customer-changes-types";
import { usePolling } from "@/lib/usePolling";
import { CHANGES_API } from "../NewCustomerBell";
import { dmy, num, repColor, selectCls } from "./NewCustomersView";

async function call<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, body ? { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" }).catch(() => null);
  if (!res) throw new Error("مفيش اتصال — جرب تاني");
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "حصلت مشكلة — جرب تاني");
  return data;
}
const REPS = dashboardConfig.sales.reps;
const repName = (id: string | null) => REPS.find((r) => r.id === id)?.name ?? null;
const STATUS: Record<CustomerChange["status"], { text: string; cls: string }> = {
  done: { text: "✓ اتعمل", cls: "text-statusGreen" },
  pending: { text: "⏳ مستني موافقتك", cls: "text-statusAmber" },
  approved: { text: "✅ اتوافق عليه", cls: "text-statusGreen" },
  rejected: { text: "❌ اترفض", cls: "text-statusRed" },
  cancelled: { text: "↶ اتسحب", cls: "text-gray-400" },
  undone: { text: "↶ رجع لخطه", cls: "text-gray-400" },
};
const KIND: Record<CustomerChange["kind"], string> = { edit: "✏️ تعديل بيانات", location: "📍 لوكيشن", remove: "🚫 شيل من الخط ← عملاء المصنع" };
const when = (iso: string) => `${dmy(cairoDateOf(iso))} ${cairoTimeOf(iso)}`;

export default function CustomerChangesView({ onOpen, known, onDecided }: { onOpen: (id: string) => void; known: { has(id: string): boolean }; onDecided: () => void }) {
  const { data, error, mutate } = usePolling<CustomerChangesPayload>(CHANGES_API, (u) => call(u), 60_000, true);
  const [kind, setKind] = useState<CustomerChange["kind"] | "">("");
  const [rep, setRep] = useState("");
  const [toast, setToast] = useState<{ text: string; bad: boolean } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  // «جديد» بيفضل ظاهر طول ما الصفحة مفتوحة حتى بعد ما يتعلّم اتشاف - "new" stays visible while the page is open, even once marked seen
  const fresh = useRef(new Set<number>());
  const top = useMemo(() => Math.max(0, ...(data?.rows ?? []).map((r) => r.id)), [data]);
  data?.rows.forEach((r) => r.unseen && fresh.current.add(r.id));
  useEffect(() => {
    if (top && data?.unseen) void call(CHANGES_API, "PATCH", { seen: top }).catch(() => {});
  }, [top, data?.unseen]);

  const decide = async (c: CustomerChange, action: "approve" | "reject", note: string): Promise<boolean> => {
    try {
      const r = await call<{ warning: string | null }>(CHANGES_API, "POST", { id: c.id, action, note });
      setToast(r.warning ? { text: `⚠️ «${c.name}» اتنقل عندنا، بس ERPNext رفض: ${r.warning}`, bad: true } : { text: action === "approve" ? `✅ «${c.name}» اتنقل لعملاء المصنع` : `❌ الطلب اترفض — «${c.name}» فاضل على خطه`, bad: false });
      if (action === "approve") onDecided();
      return true;
    } catch (e) {
      setToast({ text: `⚠️ ${e instanceof Error ? e.message : "حصلت مشكلة"}`, bad: true });
      return false;
    } finally {
      void mutate();
    }
  };
  if (!data) return <p className="py-10 text-center text-[17px] text-gray-400">{error ? `⚠️ ${error instanceof Error ? error.message : "حصلت مشكلة"}` : "جاري التحميل…"}</p>;
  const pending = data.rows.filter((r) => r.status === "pending");
  const rest = data.rows.filter((r) => r.status !== "pending" && (!kind || r.kind === kind) && (!rep || r.repId === rep));
  const open = (c: CustomerChange) => (known.has(c.customerId) ? () => onOpen(c.customerId) : undefined);
  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto pb-4">
      <section className="flex flex-col gap-2">
        <h2 className="text-[19px] font-extrabold text-white">⏳ طلبات شيل عليها مديونية <span className="font-numbers text-statusAmber">({pending.length})</span></h2>
        {pending.length === 0 ? (
          <p className="text-[15px] text-gray-400">✓ مفيش طلبات مستنية</p>
        ) : (
          <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-3">{pending.map((c) => <Request key={c.id} c={c} onDecide={decide} onOpen={open(c)} />)}</div>
        )}
      </section>
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="me-auto text-[19px] font-extrabold text-white">🔔 كل التغييرات</h2>
          <select aria-label="النوع" value={kind} onChange={(e) => setKind(e.target.value as CustomerChange["kind"] | "")} className={selectCls}>
            <option value="">كل الأنواع</option>
            <option value="edit">✏️ تعديل</option>
            <option value="location">📍 لوكيشن</option>
            <option value="remove">🚫 شيل من الخط</option>
          </select>
          <select aria-label="المندوب" value={rep} onChange={(e) => setRep(e.target.value)} className={selectCls}>
            <option value="">كل الخطوط</option>
            {REPS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        {rest.length === 0 && <p className="py-6 text-center text-[16px] text-gray-400">لسه مفيش تغييرات</p>}
        {rest.map((c) => (
          <article key={c.id} className={`flex flex-col gap-1 rounded-2xl border bg-card px-4 py-3 ${fresh.current.has(c.id) ? "border-brandOrange/60" : "border-cardBorder"}`}>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <Name c={c} onOpen={open(c)} />
              <span className="text-[15px] font-bold text-gray-200">{KIND[c.kind]}</span>
              {c.kind === "remove" && <span className={`text-[14px] font-extrabold ${STATUS[c.status].cls}`}>{STATUS[c.status].text}</span>}
              {fresh.current.has(c.id) && <span className="rounded-full bg-brandOrange px-2 text-[12px] font-extrabold text-white">جديد</span>}
              <span className="ms-auto text-[14px] text-gray-400"><b className="text-gray-200">{c.by}</b> · <span className="font-numbers">{when(c.at)}</span></span>
            </div>
            {c.changes.map((f) => (
              <p key={f.field} className="break-words text-[15px] text-gray-300">
                <b className="text-gray-400">{f.field}:</b> <bdi className="text-gray-400 line-through">{f.from || "—"}</bdi> ← <bdi className="font-bold text-white">{f.to || "—"}</bdi>
              </p>
            ))}
            {c.kind === "remove" && (
              <p className="text-[15px] text-gray-300">
                {repName(c.repId) && <>من خط <b style={{ color: repColor(c.repId!) }}>{repName(c.repId)}</b> · </>}السبب: {reasonText(c.reason, c.note)}
                {c.debt > 0.5 && <> · عليه <b className="font-numbers text-brandOrange">{num(c.debt)}</b> ج.م</>}
                {c.decidedBy && c.decidedAt && c.status !== "undone" && <span className="block text-[14px] text-gray-400">{c.decidedBy} · <span className="font-numbers">{when(c.decidedAt)}</span>{c.decisionNote && ` · ${c.decisionNote}`}</span>}
              </p>
            )}
          </article>
        ))}
      </section>
      {toast && <div role="status" className={`fixed bottom-24 left-1/2 z-[120] w-max max-w-[92vw] -translate-x-1/2 rounded-2xl border bg-card px-4 py-3 text-[16px] font-bold shadow-2xl lg:bottom-8 ${toast.bad ? "border-statusRed text-statusRed" : "border-statusGreen text-statusGreen"}`}>{toast.text}</div>}
    </div>
  );
}

function Name({ c, onOpen }: { c: CustomerChange; onOpen?: () => void }) {
  return onOpen ? <button type="button" onClick={onOpen} className="text-start text-[18px] font-extrabold text-white hover:underline max-[1023px]:min-h-[44px]">{c.name}</button> : <span className="text-[18px] font-extrabold text-white">{c.name}</span>;
}

function Request({ c, onDecide, onOpen }: { c: CustomerChange; onDecide: (c: CustomerChange, a: "approve" | "reject", note: string) => Promise<boolean>; onOpen?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const run = async (a: "approve" | "reject") => {
    setBusy(true);
    if (!(await onDecide(c, a, a === "reject" ? note.trim() : ""))) setBusy(false);
  };
  return (
    <article className="flex flex-col gap-2 rounded-2xl border border-statusAmber/60 bg-card p-3.5">
      <Name c={c} onOpen={onOpen} />
      <p className="text-[15px] text-gray-300">
        عليه <b className="font-numbers text-[22px] text-brandOrange">{num(c.debt)}</b> ج.م
        <span className="block">من خط <b style={{ color: repColor(c.repId ?? "") }}>{repName(c.repId) ?? "—"}</b> · السبب: <b className="text-white">{reasonText(c.reason, c.note)}</b></span>
        <span className="block text-[14px] text-gray-400">طلبه {c.by} · <span className="font-numbers">{when(c.at)}</span></span>
      </p>
      {rejecting ? (
        <>
          <input autoFocus value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="سبب الرفض" aria-label="سبب الرفض" className="h-12 rounded-xl border border-cardBorder bg-background px-3 text-[16px] text-white outline-none focus:border-brandOrange" />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy || !note.trim()} onClick={() => run("reject")} className="h-12 rounded-xl bg-statusRed text-[16px] font-extrabold text-white disabled:opacity-45">❌ ارفض</button>
            <button type="button" disabled={busy} onClick={() => setRejecting(false)} className="h-12 rounded-xl border border-cardBorder text-[16px] font-bold text-gray-300">رجوع</button>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={busy} onClick={() => run("approve")} className="h-12 rounded-xl bg-statusGreen text-[16px] font-extrabold text-black disabled:opacity-45">{busy ? "لحظة…" : "✅ وافق وانقله"}</button>
          <button type="button" disabled={busy} onClick={() => setRejecting(true)} className="h-12 rounded-xl border border-statusRed bg-statusRed/10 text-[16px] font-extrabold text-statusRed">❌ ارفض</button>
        </div>
      )}
    </article>
  );
}
