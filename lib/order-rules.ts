// حدود وفحص طلب /prices: نفس القواعد في الفورم وعلى السيرفر - the /prices order limits and checks: same rules in the form and on the server
export const ORDER_LIMITS = { qty: 999, lines: 40, name: 80, address: 250, area: 60, notes: 500, trap: "ref_code2" } as const;

const latinDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
export const digitsOnly = (s: string) => latinDigits(s).replace(/\D/g, "");
// "٠١٠ ١٢٣٤ ٥٦٧٨" / "+20 10…" ← "010…" - Arabic digits, spaces and the +20 prefix
export const cleanPhone = (s: string) => digitsOnly(s).replace(/^(?:00)?20(?=1\d{9}$)/, "0");
export const PHONE_RE = /^01[0125]\d{8}$/;
