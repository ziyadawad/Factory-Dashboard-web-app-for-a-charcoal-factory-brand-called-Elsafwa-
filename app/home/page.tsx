import { redirect } from "next/navigation";
import { HOME_URL } from "@/lib/home-launch";

// صفحة البداية بقت الصفحة 1 في الداشبورد؛ /home بيفتحها (عشان أي اختصار قديم يفضل شغال)
// The launcher is now dashboard page 1; /home opens it (so old shortcuts keep working)
export default function Page() {
  redirect(HOME_URL);
}
