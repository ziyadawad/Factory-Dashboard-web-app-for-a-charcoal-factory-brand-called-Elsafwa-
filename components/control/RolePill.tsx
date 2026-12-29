import { roleTitle, type RoleId } from "@/lib/roles";

// 🎭 شارة الدور: نفس الكلام والألوان في «المستخدمين والصلاحيات» والهيدر - the role badge: the same words and colors on the users page and in the header
export type RoleTag = { id: RoleId | "primary"; all: boolean };
export default function RolePill({ role, className = "text-[12px]" }: { role: RoleTag; className?: string }) {
  const text = role.id === "primary" ? "👑 الأدمن الأساسي" : role.id === "default" ? (role.all ? "صلاحيات كاملة" : "صفحات محددة") : roleTitle(role.id);
  const tone = role.id === "primary" || role.id === "admin" ? "bg-amber-400/15 text-amber-300" : role.id === "default" ? "bg-white/10 text-gray-200" : "bg-sky-400/15 text-sky-300";
  return <span data-role={role.id} dir="rtl" className={`shrink-0 whitespace-nowrap rounded-full px-2 font-bold ${tone} ${className}`}>{text}</span>;
}
