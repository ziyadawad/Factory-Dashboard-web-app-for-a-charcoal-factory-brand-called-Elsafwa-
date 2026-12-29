import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { IT_SECRET_ENV_NAME, itAgentSecret, secretMatches } from "@/lib/it-store";
import { applySheetImport, customerStore, type SheetFill, type SheetItem } from "@/lib/customer-store";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_BYTES = 4 * 1024 * 1024; // حد Vercel 4.5MB - Vercel's limit is 4.5 MB
const KINDS = new Set(["fill", "conflict", "missing"]);
const FIELDS = new Set(["mobile", "area", "address", "segment", "governorate", "rep"]);

// npm run customers:import-sheets من غير DATABASE_URL محلي: السكريبت بيبعت النتيجة هنا والسيرفر بيكتبها في Postgres
// GET = تثبيتات المندوب (للمطابقة)، POST {items, fills, by} = الكتابة. الهيدر x-it-secret = IT_AGENT_SECRET
// npm run customers:import-sheets without a local DATABASE_URL: the script sends its result here and the server writes
// it to Postgres. GET = the rep pins (for matching), POST {items, fills, by} = the write. Header x-it-secret = IT_AGENT_SECRET
function denied(request: NextRequest): NextResponse | null {
  if (!itAgentSecret()) return NextResponse.json({ error: `${IT_SECRET_ENV_NAME} is not set on the server` }, { status: 503, headers: NO_STORE });
  if (!secretMatches(request.headers.get("x-it-secret"))) return NextResponse.json({ error: "bad or missing x-it-secret" }, { status: 401, headers: NO_STORE });
  return null;
}

const str = (v: unknown, max = 2000) => (typeof v === "string" ? v.slice(0, max) : "");

function parseItems(raw: unknown): Omit<SheetItem, "status" | "by" | "at">[] | null {
  if (!Array.isArray(raw)) return null;
  const out: Omit<SheetItem, "status" | "by" | "at">[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") return null;
    const it = x as Record<string, unknown>;
    if (!str(it.key) || !KINDS.has(str(it.kind))) return null;
    out.push({
      key: str(it.key),
      kind: str(it.kind) as SheetItem["kind"],
      route: str(it.route, 100),
      customerId: typeof it.customerId === "string" ? it.customerId : null,
      field: typeof it.field === "string" ? it.field : null,
      sheetValue: str(it.sheetValue),
      erpValue: str(it.erpValue),
      data: it.data && typeof it.data === "object" && !Array.isArray(it.data) ? (it.data as Record<string, unknown>) : {},
    });
  }
  return out;
}

function parseFills(raw: unknown): SheetFill[] | null {
  if (!Array.isArray(raw)) return null;
  const out: SheetFill[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") return null;
    const f = x as Record<string, unknown>;
    if (!str(f.id) || !f.fields || typeof f.fields !== "object") return null;
    const fields = Object.fromEntries(Object.entries(f.fields as Record<string, unknown>).filter(([k, v]) => FIELDS.has(k) && typeof v === "string" && v));
    out.push({ id: str(f.id), fields });
  }
  return out;
}

export async function GET(request: NextRequest) {
  await syncWrites();
  const no = denied(request);
  if (no) return no;
  const store = customerStore();
  if (!store) return NextResponse.json({ error: "DATABASE_URL مش متظبط" }, { status: 503, headers: NO_STORE });
  try {
    return NextResponse.json({ pins: Array.from((await store.pins()).entries()) }, { headers: NO_STORE });
  } catch (error) {
    console.error("[import-drafts] pins failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "pins failed" }, { status: 502, headers: NO_STORE });
  }
}

export async function POST(request: NextRequest) {
  const no = denied(request);
  if (no) return no;
  const store = customerStore();
  if (!store) return NextResponse.json({ error: "DATABASE_URL مش متظبط" }, { status: 503, headers: NO_STORE });
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BYTES) return NextResponse.json({ error: `payload larger than ${MAX_BYTES} bytes` }, { status: 413, headers: NO_STORE });
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400, headers: NO_STORE });
  }
  const items = parseItems(body.items);
  const fills = parseFills(body.fills);
  if (!items || !fills) return NextResponse.json({ error: "expected {items: SheetItem[], fills: {id, fields}[]}" }, { status: 400, headers: NO_STORE });
  try {
    const written = await applySheetImport(store, items, fills, str(body.by, 100) || "من الشيت");
    return NextResponse.json({ ok: true, items: items.length, written }, { headers: NO_STORE });
  } catch (error) {
    console.error("[import-drafts] write failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "write failed" }, { status: 502, headers: NO_STORE });
  }
}
