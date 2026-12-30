// ➕ المناديب اللي اتضافوا من «المستخدمين». الملف ده فاضي هنا دايمًا: scripts/extra-reps.cjs بيملاه وقت الـ build على Vercel من قاعدة
// بياناتنا، فالمندوب الجديد بيظهر في كل حتة مع نفس الـ Redeploy اللي رقمه السري محتاجه
// Reps added from the users tab. Always empty here: scripts/extra-reps.cjs fills it during the Vercel build from our database, so a new
// rep shows everywhere with the same redeploy his PIN needs
export type ExtraRep = { id: string; name: string; van: string; warehouse: string; employee?: string; modeOfPayment?: string; line: number; color: string };
export const EXTRA_REPS: ExtraRep[] = [];
