"use client";

// تفاصيل طرحة + تعديلها (شاشة الأوبريتر): الفرن، النوع، الغرفة، التاريخ والوقت، عدد الترولات، ووزن كل ترول (تعديل / إضافة
// / شيل بتأكيد). المجموع بيتحسب على طول. "💾 حفظ" بيكتب على نفس سجلات Kiln Exit في ERPNext (الترول اللي اتشال مش بيتمسح:
// وزنه 0 ومتعلّم متشال) وكل تغيير بيتسجل في Neon (مين وامتى ومن إيه لإيه)
// A batch's details + editing (operator screen): kiln, type, room, date and time, trolley count, and each trolley's
// weight (edit / add / remove with a confirm). Totals recalculate live. "💾 حفظ" writes onto the same Kiln Exit records in
// ERPNext (a removed trolley is never deleted: weight 0, marked removed) and every change is logged in Neon

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { Loader2, Plus, Trash2, Undo2, X } from "lucide-react";
import { DateButton } from "../DatePick";
import { dashboardConfig } from "@/config/dashboard.config";
import { formatTime12 } from "@/lib/format";
import { Batch, BatchMember, kilnNumber, progressText } from "@/lib/batches";
import { OperatorBatchEditLog, OperatorExit, OperatorOptions } from "@/lib/types";
import { TypeBadge } from "../TypeBadge";
import { kgText } from "./BatchCard";

const MAX = dashboardConfig.production.maxTrolleysPerBatch;
export const OPERATOR_BY_KEY = "elsafwa:operator:by";

type Row = { key: string; id: string | null; trolley: string; gross: string; tare: string; net: string; removed: boolean };

const numOrNull = (s: string) => {
  const n = Number(s.replace(",", ".").trim());
  return s.trim() === "" || !Number.isFinite(n) ? null : n;
};
const round1 = (n: number) => Math.round(n * 10) / 10;
// الصافي: ممتلئ - فاضي لو الاتنين موجودين، وإلا اللي اتكتب - net: gross - tare when both, else the typed value
const netOf = (r: Row) => {
  const g = numOrNull(r.gross);
  const t = numOrNull(r.tare);
  return g !== null && t !== null ? round1(g - t) : numOrNull(r.net);
};
const str = (n: number | null) => (n === null ? "" : String(n));

const FIELD_LABEL: Record<string, string> = {
  kiln: "الفرن",
  exit_time: "الوقت",
  charcoal_type: "النوع",
  room: "الغرفة",
  trolley: "رقم الترول",
  weight_kg: "الصافي",
  gross_kg: "الممتلئ",
  "وزن_الترول_الفاضي_كجم": "الفاضي",
  batch_id: "الطرحة",
  batch_size: "عدد الترولات",
  manual_entry: "يدوي",
};
const ACTION_LABEL: Record<OperatorBatchEditLog["action"], string> = { update: "تعديل", add: "ترول جديد", remove: "ترول اتشال" };
const showValue = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));
const historyFetcher = (url: string) => fetch(url, { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));

export default function BatchEditSheet({
  batch,
  exits,
  options,
  onClose,
  onSaved,
}: {
  batch: Batch<BatchMember>;
  exits: OperatorExit[]; // ترولات الطرحة (الأقدم الأول) - the batch's trolleys, oldest first
  options: OperatorOptions;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [kiln, setKiln] = useState(batch.kiln);
  const [room, setRoom] = useState(batch.room);
  const [type, setType] = useState(batch.type);
  const [date, setDate] = useState(batch.date);
  const [time, setTime] = useState(batch.time);
  const [size, setSize] = useState(batch.size ?? batch.count);
  const [rows, setRows] = useState<Row[]>([]);
  const [by, setBy] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  const ids = exits.map((e) => e.name);
  const historyKey = `/api/operator/batch-edit?batchId=${encodeURIComponent(batch.batchId)}&ids=${encodeURIComponent(ids.join(","))}`;
  const history = useSWR<{ history: OperatorBatchEditLog[]; logAvailable: boolean }>(historyKey, historyFetcher);

  const reset = () => {
    setKiln(batch.kiln);
    setRoom(batch.room);
    setType(batch.type);
    setDate(batch.date);
    setTime(batch.time);
    setSize(batch.size ?? batch.count);
    setRows(
      exits.map((e) => ({ key: e.name, id: e.name, trolley: e.trolley, gross: str(e.grossKg), tare: str(e.tareKg), net: str(e.netKg), removed: false }))
    );
    setConfirmRemove(null);
    setError(null);
  };
  useEffect(() => {
    reset();
    try {
      setBy(localStorage.getItem(OPERATOR_BY_KEY) ?? "");
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch.key]);

  const active = rows.filter((r) => !r.removed);
  const totalKg = useMemo(() => round1(active.reduce((s, r) => s + (netOf(r) ?? 0), 0)), [active]);
  const minSize = Math.max(1, active.length);
  useEffect(() => {
    if (size < minSize) setSize(minSize);
  }, [minSize, size]);

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const known = (no: string) => options.trolleys.find((t) => String(t.no) === no.trim());

  const update = (key: string, patch: Partial<Row>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const setTrolley = (key: string, value: string) => {
    const digits = value.replace(/[^\d]/g, "").slice(0, 5);
    const k = known(digits);
    // ترول متسجل: وزنه الفاضي من ERPNext - a registered trolley: its empty weight from ERPNext
    update(key, k ? { trolley: digits, tare: String(k.emptyKg) } : { trolley: digits });
  };
  const remove = (key: string) => {
    setConfirmRemove(null);
    const row = rows.find((r) => r.key === key);
    if (!row) return;
    if (!row.id) setRows((list) => list.filter((r) => r.key !== key));
    else update(key, { removed: true });
  };
  const addRow = () => setRows((list) => [...list, { key: `new-${Date.now()}`, id: null, trolley: "", gross: "", tare: "", net: "", removed: false }]);

  const save = async () => {
    setError(null);
    if (by.trim().length < 2) {
      setError("اكتب اسمك (عشان سجل التعديلات)");
      return;
    }
    const bad = active.find((r) => {
      const n = netOf(r);
      return n === null || n <= 0;
    });
    if (bad) {
      setError(`راجع وزن ترول ${bad.trolley || active.indexOf(bad) + 1} — الصافي لازم يبقى أكبر من صفر`);
      return;
    }
    setBusy(true);
    try {
      localStorage.setItem(OPERATOR_BY_KEY, by.trim());
    } catch {}
    try {
      const res = await fetch("/api/operator/batch-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids,
          batchId: batch.batchId,
          kiln,
          room,
          type,
          date,
          time,
          size,
          by: by.trim(),
          trolleys: rows.map((r) => ({
            id: r.id,
            trolley: r.trolley.trim(),
            grossKg: numOrNull(r.gross),
            tareKg: numOrNull(r.tare),
            netKg: netOf(r),
            removed: r.removed,
          })),
        }),
      });
      if (res.status === 401) {
        window.location.reload();
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; stale?: boolean };
      if (res.ok && body.ok) {
        onSaved();
        onClose();
        return;
      }
      setStale(!!body.stale);
      setError(body.error ?? "الحفظ فشل — جرب تاني");
    } catch {
      setError("مفيش اتصال — جرب تاني");
    } finally {
      setBusy(false);
    }
  };

  const chip = (on: boolean) =>
    `h-[52px] rounded-2xl border-2 text-[18px] font-extrabold transition-colors ${on ? "border-brandOrange bg-brandOrange/15 text-white" : "border-cardBorder bg-card text-gray-300"}`;
  const input =
    "h-[52px] w-full rounded-2xl border border-cardBorder bg-background/70 px-3 text-center font-numbers text-[20px] font-bold text-white outline-none focus:border-brandOrange";

  return (
    <div className="fixed inset-0 z-40 overflow-y-auto overscroll-contain bg-background" role="dialog" aria-modal="true" aria-label="تفاصيل الطرحة">
      <div aria-hidden className="pointer-events-none fixed -top-40 left-1/2 -translate-x-1/2 h-[380px] w-[480px] rounded-full bg-brandOrange/15 blur-[120px]" />
      <div className="relative mx-auto flex min-h-full w-full max-w-[560px] flex-col gap-5 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]">
        {/* الهيدر - header */}
        <div className="flex items-center justify-between gap-3">
          <div className="h-12 w-12" />
          <div className="flex flex-col items-center">
            <p className="font-numbers text-[13px] text-gray-400">
              {batch.date} · {formatTime12(batch.time)}
            </p>
            <h2 className="text-[22px] font-extrabold text-white">
              {editing ? "تعديل " : ""}طرحة فرن {kilnNumber(batch.kiln)}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="flex h-12 w-12 items-center justify-center rounded-2xl border border-cardBorder bg-card text-gray-200" aria-label="إغلاق">
            <X size={24} />
          </button>
        </div>

        {!editing ? (
          <>
            {/* التفاصيل - the details */}
            <section className="flex flex-col gap-3 rounded-3xl border border-cardBorder bg-card/90 px-5 py-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[17px] font-bold text-white">
                {batch.kiln}
                {batch.room && <span className="text-[15px] text-gray-400">غرفة {batch.room}</span>}
                <TypeBadge label={batch.type} iconSize={20} className="font-bold" />
              </div>
              <p className="text-[15px] text-gray-300">
                {batch.complete ? `${batch.count} ترول` : `${progressText(batch)} ترول`} ·{" "}
                <b className="font-numbers text-statusGreen">{kgText(batch.weighed > 0 ? batch.kg : null)}</b> كجم صافي
              </p>
              <div className="flex flex-col gap-2">
                {exits.map((e, i) => (
                  <div key={e.name} className="grid grid-cols-4 items-center gap-2 rounded-2xl bg-white/[0.05] px-3 py-2.5 text-center">
                    <span className="text-start text-[15px] font-bold text-gray-200">ترول {e.trolley || i + 1}</span>
                    <span className="text-[13px] text-gray-400">
                      ممتلئ
                      <b className="block font-numbers text-[16px] text-gray-100">{kgText(e.grossKg)}</b>
                    </span>
                    <span className="text-[13px] text-gray-400">
                      فاضي
                      <b className="block font-numbers text-[16px] text-gray-100">{kgText(e.tareKg)}</b>
                    </span>
                    <span className="text-[13px] text-gray-400">
                      صافي
                      <b className="block font-numbers text-[18px] text-statusGreen">{kgText(e.netKg)}</b>
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <button
              type="button"
              onClick={() => {
                reset();
                setEditing(true);
              }}
              className="h-[60px] rounded-2xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-[20px] font-extrabold text-white shadow-[0_8px_30px_rgba(255,122,0,0.3)]"
            >
              ✏️ تعديل
            </button>

            {/* سجل التعديلات - the edit history */}
            <section className="flex flex-col gap-2">
              <h3 className="text-[17px] font-extrabold text-white">سجل التعديلات</h3>
              {!history.data && !history.error && <Loader2 size={20} className="animate-spin text-gray-500" />}
              {history.data && history.data.history.length === 0 && <p className="text-[14px] text-gray-500">مفيش تعديلات على الطرحة دي</p>}
              {history.data?.history.map((h) => (
                <div key={h.id} className="rounded-2xl border border-cardBorder bg-card/60 px-4 py-2.5 text-[14px] text-gray-300">
                  <p className="font-bold text-gray-100">
                    {ACTION_LABEL[h.action]} · {h.by} ·{" "}
                    <span className="font-numbers text-gray-400">
                      {new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date(h.at))} {formatTime12(h.at)}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[13px] text-gray-400">
                    {Object.entries(h.changes)
                      .map(([f, c]) => (h.action === "update" ? `${FIELD_LABEL[f] ?? f}: ${showValue(c.from)} ← ${showValue(c.to)}` : `${FIELD_LABEL[f] ?? f}: ${showValue(h.action === "add" ? c.to : c.from)}`))
                      .join(" · ")}
                  </p>
                </div>
              ))}
            </section>
          </>
        ) : (
          <>
            {/* اسمك - your name */}
            <label className="flex flex-col gap-1.5">
              <span className="text-[15px] font-bold text-gray-300">اسمك (للسجل)</span>
              <input value={by} onChange={(e) => setBy(e.target.value)} maxLength={40} className={`${input} text-[18px]`} placeholder="مثلا: محمد" />
            </label>

            {/* الفرن - kiln */}
            <div className="flex flex-col gap-2">
              <span className="text-[15px] font-bold text-gray-300">الفرن</span>
              <div className="grid grid-cols-3 gap-2">
                {options.kilns.map((k) => (
                  <button key={k} type="button" onClick={() => setKiln(k)} className={chip(kiln === k)}>
                    {k}
                  </button>
                ))}
              </div>
            </div>

            {/* الغرفة - room */}
            {options.rooms.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-[15px] font-bold text-gray-300">الغرفة</span>
                <div className="grid grid-cols-4 gap-2">
                  {options.rooms.map((r) => (
                    <button key={r} type="button" onClick={() => setRoom(r)} className={chip(room === r)}>
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* النوع (نوع الخشب) - type */}
            <div className="flex flex-col gap-2">
              <span className="text-[15px] font-bold text-gray-300">النوع</span>
              <div className="grid grid-cols-2 gap-2">
                {options.types.map((t) => (
                  <button key={t.label} type="button" onClick={() => setType(t.label)} className={`${chip(type === t.label)} flex items-center justify-center`}>
                    <TypeBadge label={t.label} iconSize={20} className="font-extrabold" />
                  </button>
                ))}
              </div>
            </div>

            {/* التاريخ والوقت (أول ترول؛ الباقيين بيتحركوا بنفس الفرق) - date and time (first trolley; the rest move by the same offset) */}
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-[15px] font-bold text-gray-300">التاريخ</span>
                <DateButton value={date} max={today} size="lg" title="التاريخ" onChange={(d) => d && setDate(d)} className="w-full !text-[15px] !px-1" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[15px] font-bold text-gray-300">الوقت</span>
                <input type="time" value={time} onChange={(e) => e.target.value && setTime(e.target.value.slice(0, 5))} className={`${input} text-[17px]`} />
              </label>
            </div>

            {/* عدد ترولات الطرحة - the batch's trolley count */}
            <div className="flex flex-col gap-2">
              <span className="text-[15px] font-bold text-gray-300">الطرحة كام ترول</span>
              <div className="grid grid-cols-3 gap-2">
                {Array.from({ length: MAX }, (_, i) => i + 1)
                  .filter((n) => n >= 2 || minSize === 1)
                  .map((n) => (
                    <button key={n} type="button" disabled={n < minSize} onClick={() => setSize(n)} className={`${chip(size === n)} font-numbers disabled:opacity-30`}>
                      {n}
                    </button>
                  ))}
              </div>
            </div>

            {/* الترولات - the trolleys */}
            <div className="flex flex-col gap-3">
              <span className="text-[15px] font-bold text-gray-300">الترولات</span>
              {rows.map((r, i) =>
                r.removed ? (
                  <div key={r.key} className="flex items-center justify-between gap-3 rounded-2xl border border-statusRed/40 bg-statusRed/10 px-4 py-3">
                    <p className="text-[16px] font-bold text-statusRed line-through">
                      ترول {r.trolley || i + 1} — {kgText(netOf(r))} كجم
                    </p>
                    <button type="button" onClick={() => update(r.key, { removed: false })} className="flex h-11 items-center gap-1.5 rounded-xl border border-cardBorder bg-card px-3 text-[15px] font-bold text-gray-200">
                      <Undo2 size={18} /> رجّعه
                    </button>
                  </div>
                ) : (
                  <div key={r.key} className="flex flex-col gap-3 rounded-2xl border border-cardBorder bg-card/90 px-4 py-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[17px] font-extrabold text-white">
                        ترول {i + 1}
                        {!r.id && <span className="ms-2 rounded-full bg-statusGreen/15 px-2 text-[13px] text-statusGreen">جديد</span>}
                      </p>
                      <p className="font-numbers text-[22px] font-extrabold text-statusGreen">
                        {kgText(netOf(r))} <span className="text-[13px] font-bold text-gray-400">كجم صافي</span>
                      </p>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <label className="flex flex-col gap-1 text-center text-[13px] text-gray-400">
                        رقم الترول
                        <input inputMode="numeric" value={r.trolley} onChange={(e) => setTrolley(r.key, e.target.value)} className={input} placeholder="—" />
                      </label>
                      <label className="flex flex-col gap-1 text-center text-[13px] text-gray-400">
                        ممتلئ
                        <input inputMode="decimal" value={r.gross} onChange={(e) => update(r.key, { gross: e.target.value })} className={input} placeholder="—" />
                      </label>
                      <label className="flex flex-col gap-1 text-center text-[13px] text-gray-400">
                        فاضي
                        <input inputMode="decimal" value={r.tare} onChange={(e) => update(r.key, { tare: e.target.value })} className={input} placeholder="—" />
                      </label>
                    </div>
                    {r.trolley && !known(r.trolley) && <p className="text-[13px] text-statusAmber">الترول {r.trolley} مش متسجل — سيب الرقم فاضي أو سجله من فورم الطرحة</p>}
                    {/* من غير ممتلئ وفاضي: الصافي بيتكتب على طول - without gross and tare the net is typed directly */}
                    {(numOrNull(r.gross) === null || numOrNull(r.tare) === null) && (
                      <label className="flex items-center gap-3 text-[14px] text-gray-400">
                        الصافي
                        <input inputMode="decimal" value={r.net} onChange={(e) => update(r.key, { net: e.target.value })} className={`${input} flex-1`} placeholder="—" />
                      </label>
                    )}
                    {confirmRemove === r.key ? (
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" onClick={() => remove(r.key)} className="h-[52px] rounded-2xl bg-statusRed/90 text-[17px] font-extrabold text-white">
                          أيوه، شيل الترول
                        </button>
                        <button type="button" onClick={() => setConfirmRemove(null)} className="h-[52px] rounded-2xl border border-cardBorder bg-background/60 text-[17px] font-bold text-gray-200">
                          رجوع
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={active.length <= 1}
                        onClick={() => setConfirmRemove(r.key)}
                        className="flex h-11 items-center justify-center gap-2 rounded-xl border border-statusRed/40 text-[15px] font-bold text-statusRed disabled:opacity-30"
                      >
                        <Trash2 size={18} /> شيل الترول ده
                      </button>
                    )}
                  </div>
                )
              )}
              <button
                type="button"
                disabled={active.length >= MAX}
                onClick={addRow}
                className="flex h-[56px] items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brandOrange/60 bg-brandOrange/5 text-[18px] font-extrabold text-brandOrange disabled:opacity-40"
              >
                <Plus size={22} /> ضيف ترول
              </button>
            </div>

            {/* المجموع على طول - live totals */}
            <div className="sticky bottom-0 -mx-4 flex flex-col gap-3 border-t border-cardBorder bg-background/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
              <p className="text-center text-[16px] text-gray-300">
                <b className="font-numbers text-white">{active.length}</b> ترول (من <b className="font-numbers text-white">{size}</b>) ·{" "}
                <b className="font-numbers text-[20px] text-statusGreen">{kgText(totalKg)}</b> كجم صافي
              </p>
              {error && (
                <p className="text-center text-[15px] font-bold text-statusRed">
                  {error}
                  {stale && (
                    <button type="button" onClick={() => { onSaved(); onClose(); }} className="ms-2 underline">
                      حدّث
                    </button>
                  )}
                </p>
              )}
              <div className="grid grid-cols-[2fr_1fr] gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={save}
                  className="flex h-[60px] items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-brandOrange to-brandDeepOrange text-[20px] font-extrabold text-white disabled:opacity-60"
                >
                  {busy ? <Loader2 size={22} className="animate-spin" /> : "💾 حفظ"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    reset();
                    setEditing(false);
                  }}
                  className="h-[60px] rounded-2xl border border-cardBorder bg-card text-[18px] font-bold text-gray-200"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
