"use client";

import { useSection } from "@/lib/share-context";
import { ArrowDownLeft, ArrowUpRight, Clock, Wallet } from "lucide-react";
import { WalletCard, Wallets } from "@/lib/types";
import { formatDayName, formatNumber, toEnglishDigits } from "@/lib/format";
import { dashboardConfig } from "@/config/dashboard.config";
import { OfflineBadge } from "./OfflineBadge";
import { Num, SummaryStrip, useCompactRows } from "./SalesCommon";
import { usePendingWallets, WalletInboxSheet } from "./WalletInbox";
import { useState } from "react";
import { useViewportFit } from "@/lib/useViewportFit";
import { useCairoDay } from "@/lib/useCairoDay";
import { lockOn } from "@/lib/wallet-lock";
import { OpeningButton, WalletPhone } from "./WalletOpening";

type Sizes = Omit<typeof dashboardConfig.sizes.wallets, "compact">;

// الرقم بيصغر بالنسبة لو أطول من 10 حروف عشان مايخرجش برّه الكارت - longer numbers shrink to stay inside the card
const BASE_LENGTH = 10;
const fit = (maxPx: number, scale: number, text: string) =>
  `min(${maxPx}px, ${(scale * BASE_LENGTH) / Math.max(BASE_LENGTH, text.length)}cqi)`;

// رسمة محفظة فيها فلوس (أخضر) - a wallet with banknotes (green money tones)
export function CashWalletArt({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
      <rect x="10" y="8" width="40" height="22" rx="3" fill="#15803D" transform="rotate(-10 30 19)" />
      <rect x="14" y="12" width="40" height="22" rx="3" fill="#22C55E" transform="rotate(-4 34 23)" />
      <circle cx="34" cy="22" r="5" fill="#BBF7D0" opacity="0.9" transform="rotate(-4 34 23)" />
      <rect x="6" y="24" width="52" height="34" rx="7" fill="#14532D" />
      <rect x="6" y="24" width="52" height="34" rx="7" fill="none" stroke="#4ADE80" strokeOpacity="0.55" strokeWidth="1.5" />
      <path d="M40 34h18v14H40a7 7 0 0 1 0-14z" fill="#166534" stroke="#4ADE80" strokeOpacity="0.7" strokeWidth="1.5" />
      <circle cx="42" cy="41" r="3" fill="#FACC15" />
    </svg>
  );
}

// رسمة ماكينة دفع وكارت (من غير لوجو حقيقي) - a payment terminal with a card (no real logo)
export function TerminalArt({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
      <rect x="22" y="3" width="30" height="20" rx="3" fill="#38BDF8" transform="rotate(12 37 13)" />
      <rect x="23" y="8" width="28" height="4" fill="#0C4A6E" transform="rotate(12 37 13)" />
      <rect x="12" y="14" width="36" height="46" rx="7" fill="#1E293B" stroke="#FBBF24" strokeOpacity="0.8" strokeWidth="1.5" />
      <rect x="17" y="19" width="26" height="14" rx="2.5" fill="#FBBF24" />
      <path d="M21 27l4-4 4 3 5-5" fill="none" stroke="#78350F" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      {[0, 1, 2].flatMap((row) =>
        [0, 1, 2].map((col) => (
          <rect key={`${row}-${col}`} x={18 + col * 9} y={38 + row * 6.5} width="6" height="4" rx="1.2" fill={row === 2 && col === 2 ? "#22C55E" : "#475569"} />
        ))
      )}
    </svg>
  );
}

// رسمة موبايل بأسهم تحويل (حساب بنك / InstaPay، من غير لوجو حقيقي) - a phone with transfer arrows (bank / InstaPay, no real logo)
export function BankTransferArt({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
      <rect x="18" y="4" width="28" height="56" rx="6" fill="#2E1065" stroke="#A78BFA" strokeOpacity="0.8" strokeWidth="1.5" />
      <rect x="22" y="11" width="20" height="38" rx="2.5" fill="#4C1D95" />
      <rect x="28" y="7" width="8" height="1.8" rx="0.9" fill="#A78BFA" opacity="0.7" />
      <circle cx="32" cy="54.5" r="2" fill="#A78BFA" opacity="0.8" />
      {/* أسهم التحويل - the transfer arrows */}
      <path d="M25 22h12" stroke="#C4B5FD" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M34 18.5l3.5 3.5-3.5 3.5" fill="none" stroke="#C4B5FD" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M39 33H27" stroke="#22C55E" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M30 29.5L26.5 33l3.5 3.5" fill="none" stroke="#22C55E" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="25" y="40" width="14" height="4" rx="2" fill="#7C3AED" />
      {/* كارت بنك صغير ورا الموبايل - a small bank card behind the phone */}
      <rect x="40" y="30" width="20" height="13" rx="2.5" fill="#7C3AED" transform="rotate(-12 50 36)" />
      <rect x="41" y="33" width="18" height="2.5" fill="#2E1065" transform="rotate(-12 50 36)" />
    </svg>
  );
}

// سطر وارد/منصرف اليوم - one "today in / out" row
function FlowRow({ label, value, kind, sizes }: { label: string; value: number; kind: "in" | "out"; sizes: Sizes }) {
  const isIn = kind === "in";
  const Icon = isIn ? ArrowDownLeft : ArrowUpRight;
  const text = formatNumber(value);
  return (
    <div
      className={`flex items-center gap-2 rounded-xl border px-3 py-1 min-w-0 ${
        isIn ? "border-statusGreen/40 bg-statusGreen/10" : "border-statusRed/40 bg-statusRed/10"
      }`}
    >
      <Icon size={sizes.flowLabelFontSize + 2} className={`shrink-0 ${isIn ? "text-statusGreen" : "text-statusRed"}`} />
      <span className="text-gray-300 font-semibold whitespace-nowrap leading-[1.75]" style={{ fontSize: sizes.flowLabelFontSize }}>
        {label}
      </span>
      <span className="ms-auto whitespace-nowrap" style={{ lineHeight: 1.3 }}>
        <span
          dir="ltr"
          className={`font-numbers tabular-nums font-extrabold ${isIn ? "text-statusGreen" : "text-statusRed"}`}
          style={{ fontSize: fit(sizes.flowMaxSize, sizes.flowScale, text) }}
        >
          {text}
        </span>{" "}
        <span className="text-gray-400 font-semibold" style={{ fontSize: sizes.flowLabelFontSize - 2 }}>
          ج.م
        </span>
      </span>
    </div>
  );
}

// كارت محفظة - one wallet card (container-type على الكارت نفسه عشان cqi = عرضه) - cqi = this card's width
function WalletCardView({ card, sizes, onOpen, pending, onInbox, today }: { card: WalletCard; sizes: Sizes; onOpen?: () => void; pending?: number; onInbox?: () => void; today: string }) {
  const locked = lockOn(card.opensOn, today); // 🔒 لسه ما بدأتش: رمادي - not started yet: greyed
  const fawry = card.kind === "fawry";
  const bank = card.kind === "bank";
  const n = card.numbers;
  const balanceText = n ? formatNumber(n.balance) : "";
  const negative = !!n && n.balance < 0;

  return (
    <div
      onClick={onOpen}
      className={`bg-card border rounded-2xl p-4 h-full min-h-0 min-w-0 flex flex-col overflow-hidden ${
        locked ? "border-gray-600" : bank ? "border-violet-400/50" : fawry ? "border-amber-400/30" : "border-statusGreen/25"
      } ${onOpen ? "cursor-pointer" : ""}`}
      style={{
        containerType: "inline-size",
        gap: sizes.cardGap,
        // حساب البنك: لمعة بنفسجي خفيفة عشان يبان إنه مش كاش - the bank card: a soft violet glow so it reads as "not cash"
        ...(bank ? { backgroundImage: "linear-gradient(160deg, rgba(139,92,246,0.18), rgba(139,92,246,0) 55%)" } : {}),
      }}
    >
      {/* الاسم والرسمة - name and picture */}
      <div className={`shrink-0 flex items-center gap-3 min-w-0 ${locked ? "opacity-60 grayscale" : ""}`}>
        {bank ? <BankTransferArt size={sizes.iconSize} /> : fawry ? <TerminalArt size={sizes.iconSize} /> : <CashWalletArt size={sizes.iconSize} />}
        <div className="min-w-0 flex flex-col">
          <h3
            className={`font-extrabold text-white leading-[1.35] ${bank ? "line-clamp-2" : "truncate leading-[1.75]"}`}
            style={{ fontSize: `min(${sizes.nameMaxSize}px, ${bank ? sizes.nameScale * 0.82 : sizes.nameScale}cqi)` }}
            title={card.name}
          >
            {toEnglishDigits(card.name)}
          </h3>
          {bank && card.bankChip && (
            <span
              className="mt-1 self-start rounded-full border border-violet-400/50 bg-violet-500/15 px-2 font-bold text-violet-200 whitespace-nowrap leading-[1.6]"
              style={{ fontSize: `min(${sizes.flowLabelFontSize - 2}px, 3.6cqi)` }}
            >
              {card.bankChip}
            </span>
          )}
        </div>
        {card.offline && (
          <div className="ms-auto">
            <OfflineBadge />
          </div>
        )}
      </div>

      {(locked || card.phones) && (
        <div className="shrink-0 flex flex-wrap items-center gap-1.5">
          {locked && <span data-wallet-lock className="rounded-full border border-gray-500 bg-gray-500/20 px-2.5 font-extrabold leading-[1.7] text-gray-100 whitespace-nowrap" style={{ fontSize: `min(${sizes.flowLabelFontSize + 1}px, 5.4cqi)` }}>{locked}</span>}
          {card.phones && <WalletPhone wallet={card.accountNumber} name={card.name} phones={card.phones} fontSize={`min(${sizes.flowLabelFontSize}px, 4.8cqi)`} />}
        </div>
      )}

      {!card.linked ? (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-statusAmber/50 text-center px-3">
          <p className="text-statusAmber font-bold leading-[1.75]" style={{ fontSize: sizes.flowLabelFontSize + 2 }}>
            مش مربوط بحساب في ERPNext
          </p>
          <p className="text-gray-500" style={{ fontSize: sizes.flowLabelFontSize - 3 }}>
            اكتب رقم الحساب في wallets.accounts في الكونفج
          </p>
        </div>
      ) : !n ? (
        <div className="flex-1 min-h-0 flex items-center justify-center">
          <OfflineBadge />
        </div>
      ) : (
        <div className={`flex-1 min-h-0 flex flex-col justify-evenly ${locked ? "opacity-60 grayscale" : ""}`} style={{ gap: sizes.cardGap }}>
          {/* الرصيد - balance */}
          <div className="min-w-0">
            {/* «الرصيد» وجنبه 📥 فلوس المناديب اللي مستنية تأكيد (في المساحة الفاضية، من غير ما الاسم يتقص)
                «الرصيد» with the reps' money waiting for confirmation beside it (in the free space, the name stays whole) */}
            <div className="flex items-center gap-2 min-w-0">
              <p className="text-gray-400 font-semibold leading-[1.5]" style={{ fontSize: sizes.balanceLabelFontSize }}>
                الرصيد
              </p>
              {onInbox && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onInbox();
                  }}
                  title="📥 دخول من المناديب (مستني تأكيد)"
                  className={`ms-auto min-w-0 truncate rounded-full border px-2 font-bold whitespace-nowrap leading-[1.7] ${pending ? "border-statusAmber/70 bg-statusAmber/15 text-statusAmber" : "border-cardBorder text-gray-400 hover:text-white"}`}
                  style={{ fontSize: `min(${sizes.flowLabelFontSize - 1}px, 4.2cqi)` }}
                >
                  📥 دخول من المناديب ({formatNumber(pending ?? 0)})
                </button>
              )}
            </div>
            <p className="whitespace-nowrap" style={{ lineHeight: 1.15 }}>
              <span
                dir="ltr"
                className={`font-numbers tabular-nums font-extrabold ${negative ? "text-statusRed" : "text-white"}`}
                style={{
                  fontSize: fit(sizes.balanceMaxSize, sizes.balanceScale, balanceText),
                  textShadow: negative ? "0 0 18px rgba(239,68,68,0.35)" : "0 0 18px rgba(34,197,94,0.25)",
                }}
              >
                {balanceText}
              </span>{" "}
              <span className="text-gray-400 font-semibold" style={{ fontSize: sizes.balanceLabelFontSize + 2 }}>
                ج.م
              </span>
            </p>
          </div>

          {/* وارد اليوم فوق ومنصرف اليوم تحته - today's in above today's out */}
          <div className="flex flex-col gap-1.5">
            <FlowRow label="وارد اليوم" value={n.incomingToday} kind="in" sizes={sizes} />
            <FlowRow label="منصرف اليوم" value={n.outgoingToday} kind="out" sizes={sizes} />
          </div>

          {/* آخر حركة - last movement */}
          <p
            className="flex items-center gap-1.5 whitespace-nowrap text-gray-400 leading-[1.6] min-w-0 overflow-hidden"
            style={{ fontSize: `min(${sizes.lastMoveMaxSize}px, ${sizes.lastMoveScale}cqi)` }}
          >
            <Clock className="shrink-0" style={{ width: "1em", height: "1em" }} />
            <span className="font-semibold">آخر حركة:</span>
            {n.lastMove ? (
              <>
                <span className="text-gray-200">{formatDayName(n.lastMove.date)}</span>
                <span className="text-gray-600">·</span>
                <span className={`font-bold ${n.lastMove.direction === "in" ? "text-statusGreen" : "text-statusRed"}`}>
                  {n.lastMove.direction === "in" ? "وارد" : "منصرف"} <Num value={n.lastMove.amount} /> ج.م
                </span>
              </>
            ) : (
              <span>—</span>
            )}
          </p>
        </div>
      )}
      {card.linked && <OpeningButton target={{ kind: "wallet", id: card.accountNumber }} label={card.name} className="shrink-0 w-full" />}
    </div>
  );
}

// onOpenWallet: الضغط على كارت مربوط يفتح تفاصيله - clicking a linked card opens its details
const HOLDING = (dashboardConfig.sales.repApp as { walletHolding?: Record<string, string> }).walletHolding ?? {};
export default function WalletsSection({ data, onOpenWallet }: { data: Wallets | null; onOpenWallet?: (card: WalletCard) => void }) {
  const { compact, ...normal } = dashboardConfig.sizes.wallets;
  const fitted = useCompactRows<Sizes>(normal, compact, normal.compactBelowCardHeight);
  const mobile = useViewportFit().mobile;
  const ref = fitted.ref;
  const sizes = mobile ? ({ ...normal, ...compact } as Sizes) : fitted.sizes;
  const showInbox = useSection("wallets.inbox");
  const today = useCairoDay(); // 🔒 المحفظة المقفولة بتفتح لوحدها بعد نص الليل - a locked wallet opens by itself after midnight
  const pending = usePendingWallets(showInbox);
  const [inbox, setInbox] = useState<{ wallet: string; label: string } | null>(null);

  if (!data) {
    return (
      <div className="h-full bg-card border border-cardBorder rounded-2xl flex flex-col items-center justify-center gap-4">
        <Wallet size={56} className="text-statusGreen/60" />
        <OfflineBadge />
      </div>
    );
  }

  const linked = data.list.filter((card) => card.linked);
  const withNumbers = linked.flatMap((card) => (card.numbers ? [card.numbers] : []));
  const total = withNumbers.reduce((sum, n) => sum + n.balance, 0);
  const totalIn = withNumbers.reduce((sum, n) => sum + n.incomingToday, 0);
  const totalOut = withNumbers.reduce((sum, n) => sum + n.outgoingToday, 0);
  const offline = linked.some((card) => card.offline);

  return (
    <div className="h-full min-h-0 flex flex-col gap-4">
      <SummaryStrip height={sizes.summaryHeight}>
        <div className="p-2 rounded-xl bg-statusGreen/15 text-statusGreen">
          <Wallet size={28} />
        </div>
        <p className="text-gray-300 font-semibold text-xl whitespace-nowrap">إجمالي الخزن والمحافظ</p>
        <p className="whitespace-nowrap" style={{ lineHeight: 1.1 }}>
          <Num
            value={Math.round(total * 100) / 100}
            className={`font-extrabold ${total < 0 ? "text-statusRed" : "text-statusGreen"}`}
            style={{ fontSize: sizes.summaryNumberFontSize }}
          />
          <span className="text-gray-400 text-lg font-semibold"> ج.م</span>
        </p>
        {linked.length < data.list.length && (
          <span className="text-gray-500 text-sm whitespace-nowrap">
            ({formatNumber(linked.length)} من {formatNumber(data.list.length)} حسابات مربوطة)
          </span>
        )}
        <div className="ms-auto flex items-center gap-5 whitespace-nowrap" style={{ fontSize: sizes.summaryFlowFontSize }}>
          <span className="flex items-center gap-1.5">
            <ArrowDownLeft size={sizes.summaryFlowFontSize} className="text-statusGreen" />
            <span className="text-gray-400 text-lg font-semibold">وارد اليوم</span>
            <Num value={Math.round(totalIn * 100) / 100} className="font-bold text-statusGreen" />
          </span>
          <span className="flex items-center gap-1.5">
            <ArrowUpRight size={sizes.summaryFlowFontSize} className="text-statusRed" />
            <span className="text-gray-400 text-lg font-semibold">منصرف اليوم</span>
            <Num value={Math.round(totalOut * 100) / 100} className="font-bold text-statusRed" />
          </span>
          {offline && <OfflineBadge />}
        </div>
      </SummaryStrip>

      {/* 10 كروت 5×2 - ten equal cards, 5 per row */}
      {/* الصف عمره ما يصغر عن محتواه (مفيش سطر يتقص)، ولو الشباك قصير قوي الكروت بتسكرول شوية - a row never shrinks below its content (nothing cut); in a very short window the cards scroll a little */}
      <div
        ref={ref}
        className={mobile ? "m-wallet-grid grid grid-cols-1 min-[560px]:grid-cols-2 gap-3" : "flex-1 min-h-0 grid grid-cols-5 gap-3 overflow-y-auto overflow-x-hidden"}
        style={mobile ? undefined : { gridTemplateRows: "repeat(2, minmax(min-content, 1fr))" }}
      >
        {data.list.map((card) => (
          <WalletCardView
            key={card.name}
            card={card}
            sizes={sizes}
            today={today}
            onOpen={card.linked && onOpenWallet ? () => onOpenWallet(card) : undefined}
            pending={pending?.[card.accountNumber]?.count}
            onInbox={showInbox && HOLDING[card.accountNumber] ? () => setInbox({ wallet: card.accountNumber, label: card.name }) : undefined}
          />
        ))}
      </div>
      {inbox && <WalletInboxSheet wallet={inbox.wallet} label={inbox.label} onClose={() => setInbox(null)} />}
    </div>
  );
}
