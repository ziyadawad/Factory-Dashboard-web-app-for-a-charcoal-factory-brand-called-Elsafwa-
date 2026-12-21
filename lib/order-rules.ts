// حدود وفحص طلب /prices: نفس القواعد في الفورم وعلى السيرفر - the /prices order limits and checks: same rules in the form and on the server
export const ORDER_LIMITS = { qty: 999, lines: 40, name: 80, address: 250, area: 60, notes: 500, trap: "ref_code2" } as const;

const latinDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
export const digitsOnly = (s: string) => latinDigits(s).replace(/\D/g, "");
// "٠١٠ ١٢٣٤ ٥٦٧٨" / "+20 10…" ← "010…" - Arabic digits, spaces and the +20 prefix
export const cleanPhone = (s: string) => digitsOnly(s).replace(/^(?:00)?20(?=1\d{9}$)/, "0");
export const PHONE_RE = /^01[0125]\d{8}$/;

// رقم الطلب العام: SF- + 5 حروف/أرقام عشوائية (من غير 0 O 1 I L عشان محدش يتلخبط). الرقم الداخلي (id) مش بيظهر للعميل
// The public order number: SF- + 5 random characters (no 0 O 1 I L to avoid mix-ups). The internal id is never shown to customers
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE_RE = /^SF-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/;
// "sf 7k3q9" / "٧K٣Q٩" / "SF-7K3Q9" ← "SF-7K3Q9"، وأي حاجة تانية = "" - anything else = ""
export function cleanCode(s: string): string {
  const raw = latinDigits(s).toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^SF/, "");
  const code = `SF-${raw}`;
  return CODE_RE.test(code) ? code : "";
}
