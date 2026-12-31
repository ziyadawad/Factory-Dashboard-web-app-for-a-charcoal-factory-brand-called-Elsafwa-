import { NextRequest } from "next/server";
import { repAuth } from "@/lib/rep-auth";
import { repJson } from "@/lib/rep-http";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";

// 🚫 «تحويل آجل» اتلغى من تطبيق المناديب. نسخة قديمة لسه مفتوحة: القايمة فاضية، والتسجيل بيترفض، والتحويلات القديمة بتفضل زي ما هي
// Later transfers are gone from the reps' app. For an older version still open: an empty list, submitting is refused, and the old
// transfers stay as they are
export async function GET(request: NextRequest) {
  const { rep, error } = repAuth(request);
  return rep ? repJson({ transfers: [] }) : error;
}

async function postHandler(request: NextRequest) {
  const { rep, error } = repAuth(request);
  return rep ? repJson({ error: "«تحويل آجل» اتلغى — سجّل اللي وصل من 💵 تحصيل بتاريخ النهارده" }, 410) : error;
}
// 🛡️ المحاولات بتتسجل في سجل العمليات - attempts are recorded in the operations log
export const POST = logged(postHandler);
