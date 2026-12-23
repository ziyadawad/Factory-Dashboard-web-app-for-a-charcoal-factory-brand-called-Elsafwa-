import { actorName } from "@/lib/viewer";
import { NextRequest, NextResponse } from "next/server";
import { auditShareWrite } from "@/lib/share-audit";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { clientIp, LOCKED_MESSAGE, startAttempt } from "@/lib/login-limit";
import { OPERATOR_COOKIE, operatorSessionValid } from "@/lib/operator-auth";
import { loadKilns } from "@/lib/data-source";
import { ErpWriteBlocked } from "@/lib/erp";
import {
  changeKilnStatus,
  kilnHistory,
  kilnLatestChanges,
  kilnPin,
  kilnPinMatches,
  kilnSessionValid,
  KilnStatusError,
  setKilnCookie,
} from "@/lib/kiln-status";
import { invalidateProduction } from "@/lib/production";
import { invalidateActivity } from "@/lib/activity";
import { KilnStatus } from "@/lib/types";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const STATUSES: KilnStatus[] = ["working", "maintenance", "stopped"];
// الصلاحية الناقصة في ERPNext - the missing ERPNext permission
const ROLE_HINT =
  "يوزر الـ API (FACTORY_API_KEY) معندوش صلاحية Write على Workstation — ضيفله رول «Manufacturing User» (أو Manufacturing Manager) من ERPNext → User";

// شاشة الأوبريتر داخلة برقمها (OPERATOR_PIN): مش محتاجة باسورد الداشبورد ولا KILN_PIN
// The operator screen signs in with its own PIN (OPERATOR_PIN): no dashboard password or KILN_PIN needed
const isOperator = (request: NextRequest) => operatorSessionValid(request.cookies.get(OPERATOR_COOKIE)?.value);

// GET ?live=1 → حالة كل الأفران دلوقتي من ERPNext (من غير كاش) + آخر تعديل لكل فرن (الأوبريتر وصفحة الإنتاج)
// GET ?live=1 → every kiln's status now from ERPNext (no cache) + each kiln's latest change (operator + production page)
// GET ?kiln=فرن 2 → سجل الفرن + هل الرقم السري متسجل على الجهاز ده
// GET ?kiln=فرن 2 → the kiln's history + whether this device already entered the PIN
export async function GET(request: NextRequest) {
  const operator = isOperator(request);
  const denied = operator ? null : dashboardAuthError(request);
  if (denied) return denied;
  if (request.nextUrl.searchParams.get("live")) {
    try {
      const [kilns, latest] = await Promise.all([
        loadKilns(),
        kilnLatestChanges().catch((error) => {
          console.error("[kiln] latest failed:", error instanceof Error ? error.message : error);
          return null;
        }),
      ]);
      return NextResponse.json({ kilns: kilns.map((k) => ({ name: k.name, status: k.status })), latest: latest ?? {}, at: new Date().toISOString() }, { headers: NO_STORE });
    } catch (error) {
      console.error("[kiln] live status failed:", error instanceof Error ? error.message : error);
      return NextResponse.json({ error: "ERPNext مش بيرد" }, { status: 502, headers: NO_STORE });
    }
  }
  const kiln = request.nextUrl.searchParams.get("kiln")?.trim() ?? "";
  const authed = operator || kilnSessionValid(request);
  const pinSet = !!kilnPin();
  if (!kiln) return NextResponse.json({ authed, pinSet }, { headers: NO_STORE });
  try {
    const history = await kilnHistory(kiln);
    return NextResponse.json(
      {
        authed,
        pinSet,
        history: history ?? [],
        logAvailable: history !== null,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error("[kiln] history failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ authed, pinSet, history: [], logAvailable: false }, { headers: NO_STORE });
  }
}

// POST { pin? , kiln, status, note, by } - الرقم السري (لو الكوكي مش موجود) وبعدين التغيير
// POST { pin?, kiln, status, note, by } - the PIN (when the cookie is missing), then the change
async function postHandler(request: NextRequest) {
  const operator = isOperator(request);
  const denied = operator ? null : dashboardAuthError(request);
  if (denied) return denied;
  // لينك مشاركة: الكتابة بتتسجل الأول (share:<النطاق>) - a share link: the write is logged first
  const unlogged = await auditShareWrite(request);
  if (unlogged) return unlogged;
  if (!operator && !kilnPin())
    return NextResponse.json(
      {
        error: "KILN_PIN مش متظبط على السيرفر (Vercel → Environment Variables)",
      },
      { status: 503, headers: NO_STORE },
    );
  let body: {
    pin?: unknown;
    kiln?: unknown;
    status?: unknown;
    note?: unknown;
    by?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  }

  const ip = clientIp(request);
  let newSession = false;
  if (!operator && !kilnSessionValid(request)) {
    if (typeof body.pin !== "string" || !body.pin.trim())
      return NextResponse.json({ error: "pin required", needPin: true }, { status: 401, headers: NO_STORE });
    const attempt = await startAttempt("kiln", ip);
    if (attempt.locked) return NextResponse.json({ error: LOCKED_MESSAGE, needPin: true }, { status: 429, headers: NO_STORE });
    if (!kilnPinMatches(body.pin)) return NextResponse.json({ error: "الرقم السري غلط — جرب تاني", needPin: true }, { status: 401, headers: NO_STORE });
    await attempt.succeeded();
    newSession = true;
  }

  const kiln = typeof body.kiln === "string" ? body.kiln.trim() : "";
  const status = body.status as KilnStatus;
  if (!kiln || !STATUSES.includes(status)) return NextResponse.json({ error: "bad request" }, { status: 400, headers: NO_STORE });

  try {
    const result = await changeKilnStatus({
      kiln,
      to: status,
      note: typeof body.note === "string" ? body.note : "",
      // من شاشة الأوبريتر: الاسم اللي اتكتب + "(أوبريتر)" - from the operator screen: the typed name + "(أوبريتر)"
      by: operator
        ? `${typeof body.by === "string" && body.by.trim() ? body.by.trim().slice(0, 45) + " " : ""}(أوبريتر)`
        : actorName(request),
      ip,
    });
    invalidateProduction();
    invalidateActivity();
    const response = NextResponse.json({ ok: true, ...result, field: "Workstation.status" }, { headers: NO_STORE });
    if (newSession) setKilnCookie(response);
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const response = (json: object, code: number) => {
      const r = NextResponse.json(json, { status: code, headers: NO_STORE });
      if (newSession) setKilnCookie(r); // الرقم كان صح - the PIN was right
      return r;
    };
    if (error instanceof KilnStatusError) return response({ error: message }, error.status);
    if (error instanceof ErpWriteBlocked) return response({ error: message }, 403);
    console.error("[kiln] status change failed:", message);
    if (/HTTP 403|PermissionError|Not permitted|Insufficient Permission/i.test(message)) return response({ error: ROLE_HINT, role: "Manufacturing User" }, 403);
    if (/HTTP 404|DoesNotExist/i.test(message)) return response({ error: `مفيش Workstation اسمه «${kiln}» في ERPNext` }, 404);
    return response({ error: "ERPNext مردش — جرّب تاني" }, 502);
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
