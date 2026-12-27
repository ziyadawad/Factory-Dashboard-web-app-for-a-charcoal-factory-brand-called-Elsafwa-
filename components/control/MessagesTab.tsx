"use client";

// 💬 الرسايل: الأدمن بيبعت لواحد / كذا واحد / الكل ومعاها لينك لو حب، ويشوف مين قرا وإمتى والردود. الباقي: رسايلهم بس
// Messages: the admin writes to one / several / everyone with an optional link, and sees who read it, when, and the
// replies. Everyone else: their own messages only
import { useEffect, useState } from "react";
import { dashboardConfig } from "@/config/dashboard.config";
import type { ControlPayload, MessageLink } from "@/lib/control-types";
import { useMessages, useOpenLink } from "./MessageBell";
import Threads from "./Threads";
import { btnMain, btnPlain, card, errorText, field, getJson, postJson } from "./ui";

const PAGES = [...dashboardConfig.home.tiles.map((t) => ({ id: t.id as string, title: t.title as string })), { id: "whatsapp", title: "الواتساب" }];

export default function MessagesTab({ admin, users, to }: { admin: boolean; users: ControlPayload["users"]; to: string | null }) {
  const m = useMessages();
  const link = useOpenLink();
  return (
    <div className={`grid gap-4 ${admin ? "lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]" : ""}`}>
      {admin && <Composer users={users} to={to} onSent={() => m.mutate()} />}
      <section className="flex min-w-0 flex-col gap-2">
        <h2 className="text-[18px] font-extrabold text-white">{admin ? "المحادثات" : "رسايلي"}</h2>
        {m.error && !m.data ? <p className="py-6 text-center text-statusRed">{errorText(m.error)}</p> : <Threads data={m.data} onReply={m.reply} onRead={m.read} onOpen={link.open} />}
      </section>
      {link.dialog}
    </div>
  );
}

type Found = { id: string; name: string; area?: string | null };
function Composer({ users, to, onSent }: { users: ControlPayload["users"]; to: string | null; onSent: () => void }) {
  const people = users.filter((u) => u.kind !== "admin");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(to ? [to] : []));
  useEffect(() => {
    if (to) setPicked(new Set([to]));
  }, [to]);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"" | MessageLink["type"]>("");
  const [page, setPage] = useState(PAGES[0].id);
  const [invoice, setInvoice] = useState("");
  const [customer, setCustomer] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const groups = [
    { title: "الكل", ids: people.map((u) => u.id) },
    { title: "كل المستخدمين", ids: people.filter((u) => u.kind === "user").map((u) => u.id) },
    { title: "كل المناديب", ids: people.filter((u) => u.kind === "rep").map((u) => u.id) },
  ];
  const full = (ids: string[]) => ids.length > 0 && ids.every((i) => picked.has(i));
  const flip = (ids: string[]) =>
    setPicked((s) => {
      const n = new Set(s);
      const off = ids.every((i) => n.has(i));
      ids.forEach((i) => (off ? n.delete(i) : n.add(i)));
      return n;
    });
  const inv = invoice.trim().toUpperCase();
  const link: MessageLink | null =
    kind === "page" ? { type: "page", id: page, label: PAGES.find((p) => p.id === page)!.title }
      : kind === "invoice" && inv ? { type: "invoice", id: inv, label: `فاتورة ${inv}` }
        : kind === "customer" && customer ? { type: "customer", id: customer.id, label: customer.name } : null;
  const missingLink = kind !== "" && !link;
  const send = async () => {
    setBusy(true);
    setNote(null);
    try {
      await postJson("/api/control/messages", { action: "send", to: Array.from(picked), body: text, link });
      setNote({ ok: true, text: `✅ اتبعتت لـ ${picked.size}` });
      setText("");
      setKind("");
      setInvoice("");
      setCustomer(null);
      onSent();
    } catch (e) {
      setNote({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const chip = (on: boolean) => `${btnPlain} !px-2.5 !py-1 !text-[14px] ${on ? "!border-brandOrange !bg-brandOrange/15 !text-white" : ""}`;
  return (
    <section className={`${card} flex flex-col gap-3 self-start p-4`}>
      <h2 className="text-[18px] font-extrabold text-white">✍️ رسالة جديدة</h2>
      <div className="flex flex-wrap gap-1.5">
        {groups.map((g) => (
          <button key={g.title} type="button" aria-pressed={full(g.ids)} onClick={() => flip(g.ids)} className={chip(full(g.ids))}>
            👥 {g.title}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5 border-t border-cardBorder pt-3">
        {people.map((u) => (
          <button key={u.id} type="button" aria-pressed={picked.has(u.id)} onClick={() => flip([u.id])} className={chip(picked.has(u.id))}>
            {picked.has(u.id) ? "✓ " : ""}{u.kind === "rep" ? "📱 " : ""}{u.name}
          </button>
        ))}
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={2000} placeholder="اكتب الرسالة…" aria-label="الرسالة" className={`${field} resize-y`} />
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[14px] font-bold text-gray-300">🔗 لينك:</span>
        {([["", "من غير"], ["page", "📂 صفحة"], ["customer", "👤 عميل"], ["invoice", "🧾 فاتورة"]] as const).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={chip(kind === k)}>
            {label}
          </button>
        ))}
      </div>
      {kind === "page" && (
        <select value={page} onChange={(e) => setPage(e.target.value)} className={field} aria-label="الصفحة">
          {PAGES.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
      )}
      {kind === "invoice" && <input value={invoice} onChange={(e) => setInvoice(e.target.value)} dir="ltr" placeholder="ACC-SINV-2026-00000" aria-label="رقم الفاتورة" className={`${field} font-numbers`} />}
      {kind === "customer" && <CustomerPick value={customer} onPick={setCustomer} />}
      <button type="button" onClick={send} disabled={busy || !picked.size || !text.trim() || missingLink} className={`${btnMain} min-h-[48px] !text-[17px]`}>
        {busy ? "بتتبعت…" : picked.size ? `📨 ابعت لـ ${picked.size}` : "اختار مين هتوصله"}
      </button>
      {note && <p role="status" className={`text-center text-[15px] font-bold ${note.ok ? "text-statusGreen" : "text-statusRed"}`}>{note.text}</p>}
    </section>
  );
}

function CustomerPick({ value, onPick }: { value: Found | null; onPick: (c: Found | null) => void }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<Found[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) return setList(null);
    let live = true;
    const t = setTimeout(() => {
      getJson<{ customers: Found[] }>(`/api/customers/search?limit=12&q=${encodeURIComponent(q.trim())}`)
        .then((d) => live && (setList(d.customers), setError(null)))
        .catch((e) => live && setError(errorText(e)));
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);
  if (value)
    return (
      <div className="flex items-center gap-2 rounded-xl border border-sky-400/60 bg-sky-400/10 px-3 py-2 text-[16px] font-bold text-white">
        <span className="min-w-0 flex-1 truncate">👤 {value.name}</span>
        <button type="button" onClick={() => onPick(null)} className={btnPlain}>غيّر</button>
      </div>
    );
  return (
    <div className="flex flex-col gap-1">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="اسم العميل أو موبايله…" aria-label="بحث عميل" className={field} />
      {error && <p className="text-[14px] text-statusRed">{error}</p>}
      {list && (
        <div className="max-h-56 overflow-y-auto rounded-xl border border-cardBorder">
          {list.map((c) => (
            <button key={c.id} type="button" onClick={() => onPick(c)} className="flex min-h-[44px] w-full items-center gap-2 border-b border-cardBorder/50 px-3 text-start text-[15px] text-gray-100 last:border-0 hover:bg-cardBorder">
              <span className="min-w-0 flex-1 truncate font-bold">{c.name}</span>
              <span className="shrink-0 text-[13px] text-gray-400">{c.area}</span>
            </button>
          ))}
          {!list.length && <p className="px-3 py-2 text-[15px] text-gray-400">مفيش عميل بالاسم ده</p>}
        </div>
      )}
    </div>
  );
}
