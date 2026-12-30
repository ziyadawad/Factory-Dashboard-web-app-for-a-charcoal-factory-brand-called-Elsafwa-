"use client";

import { ReactNode, RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { PackagingItem, StockGroup, StockVariant, WoodType } from "@/lib/types";
import type { StockPanelTarget } from "./StockDetailsPanel";
import { AlertTriangle, Box, Cylinder, Disc3, Layers, LucideIcon, Package, ShoppingBag, Store, TreePine, Trees, Truck } from "lucide-react";
import { useCountUp } from "@/lib/useCountUp";
import { useFitFontSize } from "@/lib/useFitFontSize";
import { formatNumber, toEnglishDigits } from "@/lib/format";
import { useItemPhotos } from "@/lib/item-photos";
import { dashboardConfig } from "@/config/dashboard.config";
import { usePolling } from "@/lib/usePolling";
import { STOCK_BOARD_API, type BoardCard, type BoardSection, type BoardVan, type StockBoard } from "@/lib/stock-board-types";
import ItemArt from "./ItemArt";
import { useFitLevel } from "./SalesCommon";

// useLayoutEffect بيطلع تحذير على السيرفر - useLayoutEffect warns during SSR
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

// ارتفاع سطر الكلام العريض (bold) - خط Cairo العريض محتاج سطر أطول عشان ميتقصش من فوق أو تحت
// Line height for bold text - bold Cairo needs a taller line so it isn't clipped at the top/bottom
const BOLD_LINE_HEIGHT = 1.75;

// اسم الكارت في سطرين: السطرين مع بعض قد ارتفاع الصورة - a two-line card name: both lines fit the image's height
const WRAPPED_NAME_LINE_HEIGHT = 1.3;

// ارتفاع سطر الأرقام - الأرقام بتستخدم font-numbers (نفس خط Cairo بس مقاساته الرأسية مظبوطة على 1.1)
// Line height for quantities - they use font-numbers (same Cairo font, vertical metrics tuned for 1.1)
const NUMBER_LINE_HEIGHT = 1.1;

// أصغر حجم لاسم الكارت لو مش واخد المساحة - smallest card name font size when it doesn't fit
const MIN_NAME_FONT_SIZE = 12;

// لون "#RRGGBB" بشفافية (0 لـ 1) - "#RRGGBB" color with an opacity (0 to 1)
function withAlpha(hex: string, alpha: number) {
  const value = Math.round(alpha * 255).toString(16).padStart(2, "0");
  return `${hex}${value}`;
}

interface StockSectionProps {
  className?: string;
  active: boolean; // الصفحة على الشاشة؟ - on screen?
  fit?: boolean; // بتصغر سنّة عشان تاخد الشاشة (الصفحة)، ولا طولها الطبيعي (جوه إدارة المصنع) - step down to fit the screen (the page), or natural height (inside the control page)
  // الضغط على كارت يفتح حركاته - clicking a card opens its movements
  onOpenItem: (target: StockPanelTarget) => void;
}

// الرقم ناقص لما يكون أقل من الحد الأدنى بتاعه (config/stock-min.ts) - بالحد 0 بس الرصيد السالب
// A number is low when it is LESS than its minimum (config/stock-min.ts); with 0 only negative stock
function isBelow(quantity: number, minimum: number) {
  return quantity < minimum;
}

function isLow(variant: StockVariant) {
  return isBelow(variant.quantity, variant.minimumThreshold);
}

function sumQuantities(variants: StockVariant[]) {
  return variants.reduce((sum, variant) => sum + variant.quantity, 0);
}

// أنواع الخشب كأنواع جوه الكارت - wood type as card variants (one quantity, or its sub-types)
function woodVariants(type: WoodType): StockVariant[] {
  if (type.subTypes) {
    return type.subTypes.map((sub) => ({
      label: sub.name,
      quantity: sub.quantity,
      minimumThreshold: sub.minimumThreshold,
    }));
  }
  return [{ label: "الرصيد", quantity: type.quantity ?? 0, minimumThreshold: type.minimumThreshold ?? 0 }];
}

// أيقونة كل مادة تعبئة حسب الـ icon في الكونفج - packaging icon by its config "icon" value
const PACKAGING_ICONS: Record<string, LucideIcon> = {
  plastic: Layers, // أكياس تعبئة
  roll: Cylinder, // رولات
  bag: ShoppingBag, // أكياس
  tape: Disc3, // بكر لاصق
};

// مادة التعبئة كنوع واحد من غير اسم (الاسم فوق في الكارت) - packaging item as one unnamed type
function packagingVariants(item: PackagingItem): StockVariant[] {
  return [{ label: "", quantity: item.quantity, minimumThreshold: item.minimumThreshold }];
}

// رقم كمية: سطره ثابت (1.1) ومش بيتقص أبداً - بيصغر في العرض بس - a quantity: fixed 1.1 line height, never clipped; only its width is fitted
function QuantityNumber({
  value,
  unit,
  fontSize,
  low,
  numberRef,
  fitColumn = false,
  scale = 1,
  cap,
}: {
  value: number;
  unit?: string;
  fontSize: number;
  low: boolean;
  numberRef: RefObject<HTMLDivElement>;
  // جوه عمود: الحجم من الكونفج (variantNumberMaxSize / variantNumberScale) وبيصغر مع عرض العمود
  // Inside a column: size comes from config (variantNumberMaxSize / variantNumberScale) and shrinks with the column width
  fitColumn?: boolean;
  scale?: number; // تعويض تضييق الكارت (packagedNumberBoost / sackNumberBoost) - narrower-card boost
  cap?: number; // أكبر حجم بعد ما الرقم ماخدش مكانه - the size cap after the number overflowed
}) {
  const sizes = dashboardConfig.sizes.stockPage;
  const { variantNumberMaxSize, variantNumberScale } = dashboardConfig.sizes.page2;
  const maxSize = Math.min(variantNumberMaxSize, cap ?? variantNumberMaxSize);
  const { count } = useCountUp(value, 500);

  return (
    <div
      ref={numberRef}
      className={`font-numbers font-bold tabular-nums whitespace-nowrap shrink-0 ${low ? "text-statusRed" : "text-white"}`}
      style={{ fontSize: fitColumn ? `min(${maxSize}px, ${Math.round(variantNumberScale * scale * 10) / 10}cqi)` : `${fontSize}px`, lineHeight: NUMBER_LINE_HEIGHT }}
    >
      {formatNumber(count)}
      {unit && (
        <span className="font-normal text-gray-400" style={{ fontSize: `${sizes.unitFontSize}px`, lineHeight: 1.6 }}>
          {" "}
          {unit}
        </span>
      )}
    </div>
  );
}

// شريط التقدم: مليان زي ما هو، ولو الرقم ناقص بيقلب أحمر وطوله = الكمية ÷ الحد الأدنى
// الحد الأدنى نفسه عمره ما بيظهر - the minimum itself is never shown
// Progress bar: full as before; when low it turns red and its length = quantity / minimum
function ProgressBar({ variant }: { variant: StockVariant }) {
  const low = isLow(variant);
  const progressPercentage = !low
    ? 100
    : variant.minimumThreshold > 0
      ? Math.max(0, Math.min((variant.quantity / variant.minimumThreshold) * 100, 100))
      : 0;

  return (
    <div>
      <div className="relative h-1.5 bg-cardBorder rounded-full overflow-hidden">
        <div
          className={`absolute top-0 right-0 h-full rounded-full transition-all duration-500 ${
            low ? "bg-statusRed" : "bg-gradient-to-r from-brandYellow to-brandOrange"
          }`}
          style={{ width: `${progressPercentage}%` }}
        />
      </div>
    </div>
  );
}

// عمود نوع واحد (صغير، ربع، ناعم، جازوارينا...): اسم / رقم / شريط - one type column: label / number / bar
function VariantColumn({
  variant,
  numberFontSize,
  onOverflow,
  onOpen,
  numberScale = 1,
}: {
  numberScale?: number;
  variant: StockVariant;
  numberFontSize: number;
  onOverflow: (fontSize: number) => void;
  onOpen?: () => void; // الضغط على النوع ده بس - clicking this variant only
}) {
  const sizes = dashboardConfig.sizes.stockPage;
  const low = isLow(variant);
  const numberRef = useRef<HTMLDivElement>(null);
  const [labelRef, labelFontSize] = useFitFontSize<HTMLSpanElement>(
    sizes.variantLabelFontSize,
    sizes.minVariantLabelFontSize,
    variant.title ?? variant.label
  );

  // لو الرقم أعرض من مكانه بيصغر 1px لحد ما يدخل (ولما الرقم يتغير نبدأ من الأول)
  // A number wider than its column steps down 1px until it fits (and starts over when the value changes)
  const [cap, setCap] = useState<number | undefined>(undefined);
  useIsomorphicLayoutEffect(() => setCap(undefined), [variant.quantity]);

  // لو الرقم أعرض من مكانه نبلغ الكارت يصغر الخط (العرض بس) - width-only: report overflow so the card shrinks the shared font
  useIsomorphicLayoutEffect(() => {
    const el = numberRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const current = parseFloat(getComputedStyle(el).fontSize);
    if (current > sizes.minNumberFontSize) setCap(Math.max(sizes.minNumberFontSize, Math.floor(current) - 1));
    if (numberFontSize > sizes.minNumberFontSize) onOverflow(numberFontSize);
  });

  return (
    <div
      className={`min-w-0 overflow-hidden grid gap-1 px-1 first:pr-0 last:pl-0 ${onOpen ? "cursor-pointer rounded-md hover:bg-white/5" : ""}`}
      style={{ gridTemplateRows: "auto auto auto", containerType: "inline-size" }}
      onClick={
        onOpen
          ? (e) => {
              e.stopPropagation();
              onOpen();
            }
          : undefined
      }
    >
      <div className="flex items-center justify-between gap-1 min-w-0">
        <span
          ref={labelRef}
          className="text-gray-400 flex-1 min-w-0 whitespace-nowrap"
          style={{ fontSize: `${labelFontSize}px` }}
        >
          {toEnglishDigits(variant.title ?? variant.label)}
        </span>
      </div>
      <QuantityNumber
        value={variant.quantity}
        fontSize={numberFontSize}
        low={low}
        numberRef={numberRef}
        fitColumn
        scale={numberScale}
        cap={cap}
      />
      <ProgressBar variant={variant} />
    </div>
  );
}

// صورة المنتج أو أيقونة مكانها - product image, or a placeholder / icon in the same box
function CardIcon({ image: original, icon, name, emojiSize }: { image?: string; icon?: ReactNode; name: string; emojiSize?: number }) {
  const sizes = dashboardConfig.sizes.stockPage;
  const image = useItemPhotos().swap(original);
  const [imageFailed, setImageFailed] = useState(false);
  const box = { width: `${sizes.imageWidth}px`, height: `${sizes.imageHeight}px` };

  if (image && !imageFailed) {
    return (
      <img
        src={image}
        alt={name}
        style={box}
        className="object-contain shrink-0"
        onError={() => setImageFailed(true)}
      />
    );
  }
  if (image) {
    return (
      <div style={box} className="flex items-center justify-center shrink-0 text-gray-500">
        <Package className="w-3/5 h-3/5" />
      </div>
    );
  }
  // الإيموجي محتاج سطر أطول عشان ميتقصش - emoji needs a taller line so it isn't clipped
  return (
    <span className="text-3xl shrink-0" style={{ lineHeight: 2, ...(emojiSize ? { fontSize: emojiSize } : {}) }}>
      {icon}
    </span>
  );
}

// الكارت: صفوف ثابتة (العنوان / الأرقام / الإجمالي) وكل صف واخد ارتفاعه الطبيعي
// The card: explicit rows (header / numbers / total) and every row keeps its natural height
// نوع واحد من غير إجمالي = رقم كبير والوحدة جنبه (مواد التعبئة والخشب العادي)
// One type without a total = one big number with its unit next to it (packaging, single wood types)
function VariantsCard({
  name,
  unit,
  variants,
  image,
  icon,
  accent,
  numberFontSize: maxNumberFontSize,
  showTotal = true,
  showTotalUnit = false,
  totalMinimum = 0,
  onOpen,
  numberScale = 1,
  tight = false,
  wrapName = false,
}: {
  wrapName?: boolean; // الاسم ينزل سطرين لو الكارت ضيق (بدل ما يصغر أوي) - the name takes two lines on a narrow card
  numberScale?: number; // تعويض أرقام الأنواع عن تضييق الكارت - variant-number boost for a narrower card
  tight?: boolean; // كروت الصف اللي فوق: مسافات أقل (topCardPaddingX / topCardTotalGap) - top-row cards: less spacing
  onOpen?: (variant: string | null) => void; // null = الكارت كله - null = the whole card
  name: string;
  unit: string;
  variants: StockVariant[];
  image?: string;
  icon?: ReactNode;
  accent: string;
  numberFontSize?: number;
  showTotal?: boolean;
  showTotalUnit?: boolean;
  // الحد الأدنى للإجمالي - minimum for the card total
  totalMinimum?: number;
}) {
  const sizes = dashboardConfig.sizes.stockPage;
  const totalSizes = dashboardConfig.sizes.page2;
  const single = variants.length === 1 && !showTotal;
  const baseNumberFontSize = maxNumberFontSize ?? (single ? sizes.singleNumberFontSize : sizes.numberFontSize);
  const total = sumQuantities(variants);
  // الإجمالي ناقص (بس لو الكارت فيه إجمالي) - the total is low (only on cards that show a total)
  const totalLow = showTotal && isBelow(total, totalMinimum);
  const anyLow = variants.some(isLow) || totalLow;
  const { count: totalCount } = useCountUp(total, 500);
  // رقم الإجمالي بيصغر لو مش واخد مكانه (العرض بس) - the total number shrinks to fit (width only)
  const [totalRef, totalFontSize] = useFitFontSize<HTMLParagraphElement>(
    totalSizes.totalFontSize,
    totalSizes.minTotalFontSize,
    `${total}|${unit}`
  );
  const [nameRef, nameFontSize] = useFitFontSize<HTMLHeadingElement>(
    sizes.nameFontSize,
    MIN_NAME_FONT_SIZE,
    name
  );

  // نفس حجم الرقم لكل الأنواع (الأصغر فيهم) - every type shares one number size (the smallest fit)
  const variantsRef = useRef<HTMLDivElement>(null);
  const singleNumberRef = useRef<HTMLDivElement>(null);
  const [numberFontSize, setNumberFontSize] = useState(baseNumberFontSize);
  const shrinkNumber = useCallback(
    (fontSize: number) =>
      setNumberFontSize((current) => Math.min(current, Math.max(fontSize - 1, sizes.minNumberFontSize))),
    [sizes.minNumberFontSize]
  );

  // لما الكمية تتغير نرجع الحجم الأصلي ونقيس تاني - on quantity change, reset and re-measure
  const quantitiesKey = variants.map((variant) => variant.quantity).join("|");
  const prevQuantitiesKey = useRef(quantitiesKey);
  useIsomorphicLayoutEffect(() => {
    if (prevQuantitiesKey.current === quantitiesKey) return;
    prevQuantitiesKey.current = quantitiesKey;
    setNumberFontSize(baseNumberFontSize);
  }, [quantitiesKey, baseNumberFontSize]);

  // لما الكارت يتغير عرضه نرجع الحجم الأصلي ونقيس تاني - on width change, reset and re-measure
  useEffect(() => {
    const el = variantsRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      setNumberFontSize(baseNumberFontSize);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [baseNumberFontSize]);

  // الرقم الكبير الواحد بيصغر لو أعرض من مكانه (العرض بس) - the single big number shrinks when too wide (width only)
  useIsomorphicLayoutEffect(() => {
    const el = singleNumberRef.current;
    if (!single || !el || el.scrollWidth <= el.clientWidth) return;
    if (numberFontSize > sizes.minNumberFontSize) shrinkNumber(numberFontSize);
  });

  return (
    // ناقص: إطار أحمر ولمعة حمرا خفيفة بتنبض بهدوء - low: red border with a soft, slowly pulsing red glow
    <div
      onClick={onOpen ? () => onOpen(null) : undefined}
      className={`relative bg-background border-2 rounded-2xl p-2.5 min-w-0 grid gap-1.5 ${anyLow ? "border-statusRed animate-low-stock" : ""} ${
        onOpen ? "cursor-pointer transition-colors hover:bg-white/[0.03]" : ""
      }`}
      style={{
        gridTemplateRows: showTotal ? "auto 1fr auto" : "auto 1fr",
        ...(anyLow ? {} : { borderColor: withAlpha(accent, 0.3) }),
        ...(tight ? { paddingLeft: sizes.topCardPaddingX, paddingRight: sizes.topCardPaddingX } : {}),
      }}
    >
      {/* "⚠ محتاج نزوّد" متعلّقة على الإطار اللي فوق، فمش بتاخد مكان ولا بتغطي الاسم
          The badge hangs on the top border, so it takes no space and never covers the name */}
      {anyLow && (
        <span className="absolute -top-2.5 left-2 z-10 flex items-center gap-1 whitespace-nowrap rounded-full border border-statusRed bg-background px-2 text-[11px] leading-[18px] font-bold text-statusRed">
          <AlertTriangle className="w-3 h-3 shrink-0" />
          محتاج نزوّد
        </span>
      )}

      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className={`flex items-center gap-2 min-w-0 ${wrapName ? "flex-1" : ""}`}>
          <CardIcon image={image} icon={icon} name={name} />
          <h3
            ref={nameRef}
            className={`font-bold text-white min-w-0 ${wrapName ? "flex-1" : "whitespace-nowrap"}`}
            style={{ fontSize: `${nameFontSize}px`, lineHeight: wrapName ? WRAPPED_NAME_LINE_HEIGHT : BOLD_LINE_HEIGHT }}
          >
            {toEnglishDigits(name)}
          </h3>
        </div>
      </div>

      <div ref={variantsRef} className="min-w-0 flex items-center">
        {single ? (
          <div className="w-full min-w-0 grid gap-1.5" style={{ gridTemplateRows: "auto auto" }}>
            <QuantityNumber
              value={variants[0].quantity}
              unit={unit}
              fontSize={numberFontSize}
              low={isLow(variants[0])}
              numberRef={singleNumberRef}
            />
            <ProgressBar variant={variants[0]} />
          </div>
        ) : (
          <div
            className="w-full min-w-0 grid divide-x divide-x-reverse divide-cardBorder"
            style={{ gridTemplateColumns: `repeat(${variants.length}, minmax(0, 1fr))` }}
          >
            {variants.map((variant, index) => (
              <VariantColumn
                key={index}
                variant={variant}
                numberFontSize={numberFontSize}
                onOverflow={shrinkNumber}
                onOpen={onOpen ? () => onOpen(variant.label) : undefined}
                numberScale={numberScale}
              />
            ))}
          </div>
        )}
      </div>

      {showTotal && (
        <div
          className="flex items-center justify-between gap-2 border-t border-cardBorder pt-1 min-w-0"
          style={tight ? { columnGap: sizes.topCardTotalGap } : undefined}
        >
          <span className="flex items-center gap-1.5 shrink-0 min-w-0">
            <span
              className="font-semibold text-gray-300 shrink-0 whitespace-nowrap"
              style={{ fontSize: `${totalSizes.totalLabelFontSize}px` }}
            >
              الإجمالي
            </span>
          </span>
          <p ref={totalRef} className="min-w-0 whitespace-nowrap text-left">
            <span
              className="font-numbers font-extrabold tabular-nums"
              style={{ fontSize: `${totalFontSize}px`, lineHeight: NUMBER_LINE_HEIGHT, color: totalLow ? "#EF4444" : accent }}
            >
              {formatNumber(totalCount)}
            </span>
            {showTotalUnit && (
              <span className="text-gray-400" style={{ fontSize: `${totalSizes.totalUnitFontSize}px` }}>
                {" "}
                {unit}
              </span>
            )}
          </p>
        </div>
      )}
    </div>
  );
}

// كروت جنب بعض في صف واحد - cards side by side in one row
// widths = عرض كل كارت بالنسبة لبعض (من غيرها كلهم زي بعض) - widths = each card's relative width (default: equal)
function CardsGrid({ columns, widths, children }: { columns: number; widths?: number[]; children: ReactNode }) {
  const template =
    widths && widths.length >= columns
      ? widths.slice(0, columns).map((w) => `minmax(0, ${w}fr)`).join(" ")
      : `repeat(${Math.max(columns, 1)}, minmax(0, 1fr))`;
  return (
    <div data-m-wrap className="flex-1 grid gap-2.5" style={{ gridTemplateColumns: template }}>
      {children}
    </div>
  );
}

// قسم كبير بعنوان وكروت جنب بعض - big titled section with cards side by side
// كل قسم ليه لون: خط على اليمين وأيقونة وخلفية خفيفة - each section has an accent: right bar, icon, faint tint
// من غير columns المحتوى بيترص فوق بعض (زي المواد الخام) - without columns, children are stacked (raw materials)
// مفيش overflow-hidden عشان مفيش رقم يتقص - no overflow-hidden, so no number can ever be clipped
function SectionCard({
  title,
  icon: Icon,
  accent,
  extra,
  columns,
  widths,
  children,
}: {
  title: string;
  icon: LucideIcon;
  accent: string;
  extra?: ReactNode;
  columns?: number;
  widths?: number[];
  children: ReactNode;
}) {
  const sizes = dashboardConfig.sizes.stockPage;
  const titleSize = sizes.sectionTitleFontSize;

  return (
    <div
      className="relative bg-card border border-cardBorder rounded-2xl px-3 py-2 flex flex-col min-w-0"
      style={{ backgroundImage: `linear-gradient(to left, ${withAlpha(accent, 0.06)}, transparent 60%)` }}
    >
      <div
        className="absolute top-0 bottom-0 right-0 w-1"
        style={{ backgroundColor: accent, borderTopRightRadius: 15, borderBottomRightRadius: 15 }}
      />
      <div
        className="flex items-center justify-between gap-2 mb-1.5 min-w-0"
        style={{ minHeight: sizes.sectionTitleFontSize * BOLD_LINE_HEIGHT }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Icon className="shrink-0" style={{ color: accent }} size={Math.round(titleSize) + 2} />
          <h2
            className="font-bold text-white whitespace-nowrap min-w-0"
            style={{ fontSize: `${titleSize}px`, lineHeight: BOLD_LINE_HEIGHT }}
          >
            {title}
          </h2>
        </div>
        {extra}
      </div>
      {columns === undefined ? (
        <div className="flex-1 flex flex-col">{children}</div>
      ) : (
        <CardsGrid columns={columns} widths={widths}>{children}</CardsGrid>
      )}
    </div>
  );
}

// مجموعة فرعية جوه قسم (الأخشاب، مواد التعبئة) - sub-group inside a section (wood, packaging)
function SubGroup({
  title,
  accent,
  extra,
  columns,
  grow,
  children,
}: {
  title: string;
  accent: string;
  extra?: ReactNode;
  columns: number;
  grow: number;
  children: ReactNode;
}) {
  const sizes = dashboardConfig.sizes.stockPage;

  return (
    // flex-basis auto: المجموعة عمرها ما تصغر عن محتواها - the group never shrinks below its content
    <div className="flex flex-col" style={{ flex: `${grow} 1 auto` }}>
      <div className="flex items-center justify-between gap-2 mb-1">
        <h3
          className="font-bold whitespace-nowrap"
          style={{ fontSize: `${sizes.subGroupTitleFontSize}px`, color: accent, lineHeight: BOLD_LINE_HEIGHT }}
        >
          {title}
        </h3>
        {extra}
      </div>
      <CardsGrid columns={columns}>{children}</CardsGrid>
    </div>
  );
}

// بيانات اللوحة من الكارت: الأنواع وحالة النقص (نفس قواعد الكارت) - panel target from a card: variants and low state
function panelTarget(
  group: StockGroup,
  name: string,
  unit: string,
  variants: StockVariant[],
  named: boolean,
  totalLow: boolean,
  extra: { image?: string; icon?: string; title?: string } = {}
): Omit<StockPanelTarget, "variant"> {
  const variantLows = Object.fromEntries(variants.map((v) => [v.label, isLow(v)]));
  return {
    group,
    name,
    unit,
    variants: named ? variants.map((v) => v.label) : [],
    variantTitles: Object.fromEntries(variants.flatMap((v) => (v.title ? [[v.label, v.title]] : []))),
    // الكارت كله ناقص زي شارة "محتاج نزوّد" - the whole card is low like its badge
    low: { total: totalLow || variants.some(isLow), variants: variantLows },
    ...extra,
  };
}

const FIT_ZOOM = [1, 0.95, 0.9, 0.85, 0.8];
const SKY = "#38BDF8";
const BLUE = "#5B9BF3";
const qtyText = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 3 });
const load = async (url: string): Promise<StockBoard> => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

// كارت صنف: صورته ورقمه في مخزن القسم، وتحته لو موجود في مخازن تانية (كل رقم باسم مخزنه)
// An item card: its picture and its number in the section's warehouse, then other warehouses holding it, each number named
function ItemCard({ card, accent, onOpen }: { card: BoardCard; accent: string; onOpen: () => void }) {
  const empty = card.qty === 0 && !card.others.length;
  return (
    <button
      type="button"
      data-stock-card={card.code}
      onClick={onOpen}
      className={`flex min-w-0 flex-col gap-1 rounded-2xl border-2 bg-background p-2 text-start transition-colors hover:bg-white/[0.04] ${card.low ? "border-statusRed" : ""} ${empty ? "opacity-60" : ""}`}
      style={card.low ? undefined : { borderColor: withAlpha(accent, 0.3) }}
    >
      <span className="flex w-full min-w-0 items-center gap-2">
        <span className="block h-[58px] w-[52px] shrink-0"><ItemArt code={card.code} name={card.code} /></span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[16px] font-bold leading-[1.3] text-white">{toEnglishDigits(card.name)}</span>
          <span className="flex flex-wrap items-baseline gap-x-1 leading-[1.15]">
            <b className={`font-numbers text-[31px] max-[639px]:text-[24px] font-extrabold tabular-nums ${card.qty < 0 || card.low ? "text-statusRed" : card.qty === 0 ? "text-gray-500" : "text-white"}`}>{qtyText(card.qty)}</b>
            <span className="text-[13px] text-gray-400">{card.unit}</span>
          </span>
        </span>
      </span>
      {card.others.map((o) => (
        <span key={o.warehouse} className="flex w-full min-w-0 gap-1 rounded-md bg-white/[0.05] px-1.5 text-[13px] leading-[1.7] text-gray-300" title={o.title}>
          <span className="truncate">{o.title.replace(/^مخزن /, "")}:</span> <b className="shrink-0 font-numbers text-white">{qtyText(o.qty)}</b>
        </span>
      ))}
    </button>
  );
}

// 📦 أرصدة المخازن: نفس المكوّن في الصفحة وفي إدارة المصنع ← عرض المخازن، ومصدر واحد (/api/stock/board)
// The stock board: the same component on the stock page and in the control page's view, from one source
export default function StockSection({ className, active, fit = true, onOpenItem }: StockSectionProps) {
  const { data, error } = usePolling<StockBoard>(STOCK_BOARD_API, load, 60_000, active, { keepPreviousData: true });
  const sizes = dashboardConfig.sizes.stockPage;
  const totalSizes = dashboardConfig.sizes.page2;
  const colors = dashboardConfig.page2.colors;
  // الصفحة أطول من الشاشة: بتصغر سنّة سنّة، وبعد آخر درجة بتتزحلق - taller than the screen: steps down, then scrolls past the last step
  const { ref: fitRef, level } = useFitLevel(FIT_ZOOM.length, data ? `${data.sacks.cards.length}|${data.vans.length}|${data.packaged.cards.length}` : "", (el) => !fit || !window.matchMedia("(min-width: 1024px)").matches || el.scrollHeight <= el.clientHeight + 1);
  if (!data) return <p className={`${className ?? ""} py-16 text-center text-[18px] font-bold ${error ? "text-statusRed" : "text-gray-300"}`}>{error ? "⚠️ ERPNext ما ردش — بيحاول تاني لوحده" : "⏳ بيقرا الأرصدة من ERPNext…"}</p>;

  const { wood, packaging } = data.raw;
  const woodTotal = Math.round(wood.types.reduce((sum, type) => sum + sumQuantities(woodVariants(type)), 0) * 10) / 10;
  const from = (warehouses: string) => <span className="min-w-0 truncate text-[15px] font-semibold text-gray-300 max-[639px]:whitespace-normal max-[639px]:text-end max-[639px]:text-[13px] max-[639px]:leading-tight" title={warehouses}>📍 {warehouses}</span>;
  const cards = (section: BoardSection, accent: string, grid: string) => (
    <div data-m-cols className={`grid flex-1 gap-2 ${grid}`}>
      {section.cards.map((c) => (
        <ItemCard key={c.code} card={c} accent={accent} onOpen={() => onOpenItem({ group: "item", name: c.code, title: c.name, at: section.warehouse, variant: null, variants: [], unit: c.unit, low: { total: c.low, variants: {} } })} />
      ))}
    </div>
  );
  const parts = (v: BoardVan) => [v.packets && `${qtyText(v.packets)} باكت`, v.cartons && `${qtyText(v.cartons)} كرتونة`, v.sacks && `${qtyText(v.sacks)} شيكارة`].filter(Boolean) as string[];
  return (
    <div ref={fitRef} data-stock-board className={`${className ?? ""} ${fit ? "min-[1024px]:overflow-y-auto" : ""}`}>
      <div className="flex min-h-full flex-col gap-2.5" style={{ zoom: fit && level > 0 ? FIT_ZOOM[level] : undefined, lineHeight: 1.6 }}>
        <SectionCard title="المنتجات المعبأة" icon={Package} accent={colors.packaged} extra={from(data.packaged.title)}>
          {cards(data.packaged, colors.packaged, "min-[1024px]:grid-cols-5 min-[1600px]:grid-cols-10")}
        </SectionCard>
        <SectionCard title="الشكاير" icon={ShoppingBag} accent={colors.sacks} extra={from(data.sacks.title)}>
          {cards(data.sacks, colors.sacks, "min-[1024px]:grid-cols-6 min-[1600px]:grid-cols-9")}
        </SectionCard>
        <div className="grid gap-2.5 min-[1024px]:grid-cols-2">
          <SectionCard title="القطاعي" icon={Store} accent={SKY} extra={from(data.retail.title)}>
            {cards(data.retail, SKY, "min-[1024px]:grid-cols-3 min-[1600px]:grid-cols-4")}
          </SectionCard>
          <SectionCard title="العربيات" icon={Truck} accent={BLUE}>
            <div data-m-cols className="grid flex-1 gap-2 min-[1024px]:grid-cols-3">
              {data.vans.map((v) => (
                <button
                  key={v.warehouse}
                  type="button"
                  data-stock-van={v.warehouse}
                  onClick={() => onOpenItem({ group: "retail", name: v.title, title: v.title, at: v.warehouse, variant: null, variants: [], unit: "", low: { total: false, variants: {} } })}
                  className="flex min-w-0 flex-col justify-center rounded-2xl border-2 bg-background px-3 py-2 text-start transition-colors hover:bg-white/[0.04]"
                  style={{ borderColor: withAlpha(v.van ? BLUE : "#94A3B8", 0.35) }}
                >
                  <span className="text-[16px] font-bold leading-[1.4] text-white">{v.van ? "🚚" : "⏳"} {toEnglishDigits(v.title)}</span>
                  {v.person && <span className="text-[13px] leading-[1.4] text-gray-400">{v.person}</span>}
                  {parts(v).length ? (
                    <span className="text-[14px] text-gray-300"><b className="font-numbers text-[22px] font-extrabold text-white">{parts(v)[0].split(" ")[0]}</b> {[parts(v)[0].split(" ")[1], ...parts(v).slice(1)].join(" · ")}</span>
                  ) : (
                    <span className="text-[15px] font-bold text-gray-500">فاضية</span>
                  )}
                </button>
              ))}
            </div>
          </SectionCard>
        </div>
      {/* تحت: المواد الخام كلها في قسم واحد - bottom: all raw materials in one section */}
      <SectionCard
        title="المواد الخام — الأخشاب"
        icon={TreePine}
        accent={colors.rawMaterials}
        extra={
            <p
              className="flex min-w-0 items-baseline gap-2 text-gray-300 font-semibold whitespace-nowrap"
              style={{ fontSize: `${totalSizes.totalLabelFontSize}px` }}
            >
              {from(data.rawAt.wood)} إجمالي الخشب:{" "}
              <span
                className="font-numbers font-extrabold tabular-nums"
                style={{
                  fontSize: `${totalSizes.sectionTotalFontSize}px`,
                  lineHeight: NUMBER_LINE_HEIGHT,
                  color: colors.rawMaterials,
                }}
              >
                {formatNumber(woodTotal)}
              </span>{" "}
              {wood.unit}
            </p>
        }
      >
        <CardsGrid columns={wood.types.length}>
          {/* الخشب العادي رقم واحد كبير، والبلدي أنواعه جنب بعض وتحتهم الإجمالي - single types: one big number; بلدي: sub-types + total */}
          {wood.types.map((type) => (
            <VariantsCard
              key={type.id}
              name={type.name}
              unit={wood.unit}
              icon={<Trees className="w-8 h-8 text-brandOrange" />}
              variants={woodVariants(type)}
              accent={colors.rawMaterials}
              showTotal={!!type.subTypes}
              showTotalUnit
              totalMinimum={type.subTypes ? type.minimumThreshold : undefined}
              numberFontSize={type.subTypes ? sizes.subTypeNumberFontSize : undefined}
              onOpen={
                ((variant) =>
                  onOpenItem({
                    ...panelTarget("wood", type.name, wood.unit, woodVariants(type), !!type.subTypes,
                      !!type.subTypes && isBelow(sumQuantities(woodVariants(type)), type.minimumThreshold ?? 0)),
                    // نوع الخشب العادي ملوش أنواع - a single wood type has no variants
                    variant: type.subTypes ? variant : null,
                  }))
              }
            />
          ))}
        </CardsGrid>

        <div className="h-px bg-cardBorder my-1.5" />

        <SubGroup title="مواد التعبئة" accent={colors.rawMaterials} columns={packaging.length} grow={sizes.rawMaterialsRows.packaging} extra={from(data.rawAt.packaging)}>
          {packaging.map((item) => {
            const Icon = (item.icon && PACKAGING_ICONS[item.icon]) || Box;
            return (
              <VariantsCard
                key={item.id}
                name={item.title ?? item.name}
                unit={item.unit}
                icon={<Icon className="w-7 h-7" style={{ color: colors.rawMaterials }} />}
                variants={packagingVariants(item)}
                accent={colors.rawMaterials}
                showTotal={false}
                onOpen={
                  (() =>
                    onOpenItem({
                      ...panelTarget("packaging", item.name, item.unit, packagingVariants(item), false, false, { icon: item.icon, title: item.title }),
                      variant: null,
                    }))
                }
              />
            );
          })}
        </SubGroup>
      </SectionCard>
    </div>
    </div>
  );
}
