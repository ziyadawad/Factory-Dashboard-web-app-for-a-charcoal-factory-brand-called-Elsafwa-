// ✏️ يوزر اتغير اسمه (users.renamed في config): الاسم القديم = نفس الحساب. اللي متسجل بالاسم القديم (السجل، الرسايل، الصورة، ملاحظات
// ERPNext) بيفضل زي ما هو وبيتقري بالاسم الجديد. من غير أي import من السيرفر
// A renamed user (users.renamed in config): the old name is the same account. Whatever was stored under the old name (the log,
// messages, photo, ERPNext remarks) stays as it is and is read under the new one. No server imports
import { dashboardConfig } from "@/config/dashboard.config";

const RENAMED = new Map(Object.entries(dashboardConfig.users.renamed));
export const currentName = (name: string): string => RENAMED.get(name) ?? name;
export const oldNamesOf = (name: string): string[] => Array.from(RENAMED).flatMap(([old, now]) => (now === name ? [old] : []));
// نص فيه الاسم (ملخص في السجل): الكلمة كلها بس - a text naming the user (a log summary): whole words only
const WORDS = RENAMED.size ? new RegExp(`(^|[^A-Za-z0-9_.@-])(${Array.from(RENAMED.keys()).join("|")})(?![A-Za-z0-9_@-])`, "g") : null;
export const currentNames = (text: string): string => (WORDS ? text.replace(WORDS, (_, before: string, name: string) => before + currentName(name)) : text);
