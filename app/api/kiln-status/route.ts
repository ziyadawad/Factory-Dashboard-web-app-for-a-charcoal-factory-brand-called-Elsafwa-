import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { clientIp } from "@/lib/operator-auth";
import { ErpWriteBlocked } from "@/lib/erp";
import {
  changeKilnStatus,
  kilnHistory,
  kilnPin,
  kilnPinFailed,
  kilnPinLocked,
  kilnPinMatches,
  kilnSessionValid,
  KilnStatusError,
  setKilnCookie,
} from "@/lib/kiln-status";
import { invalidateProduction } from "@/lib/production";
import { invalidateActivity } from "@/lib/activity";
import { KilnStatus } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const STATUSES: KilnStatus[] = ["working", "maintenance", "stopped"];
// الصلاحية الناقصة في ERPNext - the missing ERPNext permission
const ROLE_HINT =
  "يوزر الـ API (FACTORY_API_KEY) معندوش صلاحية Write على Workstation — ضيفله رول «Manufacturing User» (أو Manufacturing Manager) من ERPNext → User";

// GET ?kiln=فرن 2 → سجل الفرن + هل الرقم السري متسجل على الجهاز ده
// GET ?kiln=فرن 2 → the kiln's history + whether this device already entered the PIN
export async function GET(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  const kiln = request.nextUrl.searchParams.get("kiln")?.trim() ?? "";
  const authed = kilnSessionValid(request);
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
export async function POST(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  if (!kilnPin())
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
  if (!kilnSessionValid(request)) {
    if (typeof body.pin !== "string" || !body.pin.trim())
      return NextResponse.json({ error: "pin required", needPin: true }, { status: 401, headers: NO_STORE });
    if (await kilnPinLocked(ip)) return NextResponse.json({ error: "محاولات كتير غلط — استنى 15 دقيقة", needPin: true }, { status: 429, headers: NO_STORE });
    if (!kilnPinMatches(body.pin)) {
      const left = await kilnPinFailed(ip);
      return NextResponse.json(
        {
          error: left > 0 ? `الرقم السري غلط (فاضل ${left} محاولات)` : "محاولات كتير غلط — استنى 15 دقيقة",
          needPin: true,
        },
        { status: 401, headers: NO_STORE },
      );
    }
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
      by: typeof body.by === "string" ? body.by : "",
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
