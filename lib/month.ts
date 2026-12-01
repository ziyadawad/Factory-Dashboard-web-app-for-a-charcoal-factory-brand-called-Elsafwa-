// شهور بـ YYYY-MM: حدود الشهر، الشهر اللي فات، آخر يوم - month (YYYY-MM) helpers: bounds, previous month, last day

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export const pad2 = (n: number) => String(n).padStart(2, "0");

export function isMonth(value: string | null | undefined): value is string {
  return !!value && MONTH_RE.test(value);
}

// الشهر الحالي (UTC زي باقي التطبيق) - the current month
export const currentMonth = () => new Date().toISOString().slice(0, 7);

// آخر يوم في الشهر - the month's last day (28/29/30/31, leap years ok)
export function lastDayOf(month: string): string {
  const [year, m] = month.split("-").map(Number);
  return `${month}-${pad2(new Date(Date.UTC(year, m, 0)).getUTCDate())}`;
}

// الشهر اللي قبل شهر معين - the month before a given month (يناير → ديسمبر السنة اللي فاتت)
export function prevMonthOf(month: string): string {
  const [year, m] = month.split("-").map(Number);
  return m === 1 ? `${year - 1}-12` : `${year}-${pad2(m - 1)}`;
}

// حدود شهر معين: أوله، آخره (أو النهارده لو هو الحالي أو بعده)، والشهر اللي فات - a month's bounds
export function monthBoundsOf(month: string, today: string) {
  const current = today.slice(0, 7);
  const end = month >= current ? today : lastDayOf(month);
  const prev = prevMonthOf(month);
  return {
    month,
    monthStart: `${month}-01`,
    monthEnd: end < `${month}-01` ? `${month}-01` : end,
    prevMonth: prev,
    prevMonthStart: `${prev}-01`,
  };
}
