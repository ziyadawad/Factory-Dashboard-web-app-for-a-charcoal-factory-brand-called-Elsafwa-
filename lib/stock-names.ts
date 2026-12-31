// 🛍️ ترتيب الشكاير واسمها في أرصدة المخازن والأسعار - the sacks' order and name on the stock board and the prices
import { sackShort } from "./sack-text";

// النوع وبعدين الدرجة - the type, then the grade
const TYPES = [/برتقال/, /مانج/, /جازوارينا/, /جواف/, /زا?يتون/, /فواكه/, /درس|ضرس/];
const GRADES = [/ناعم/, /خشن/, /مكمورة$/, /مكمورة مصنع/, /تصدير/];
export const sackRank = (name: string) => {
  const at = (list: RegExp[]) => (list.findIndex((re) => re.test(name)) + list.length + 1) % (list.length + 1);
  return at(TYPES) * 10 + at(GRADES);
};
export const sackTitle = (code: string) => (code === "شيكارة درس" ? "درس (القديم)" : sackShort(code).replace(/مانجة/, "مانجو"));
