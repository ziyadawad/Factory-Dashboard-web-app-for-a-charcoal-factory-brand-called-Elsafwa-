// سجل كتابات لينكات المشاركة (Neon): أي طلب كتابة (POST / PUT / DELETE) جه من /link/<اللينك> بيتسجل قبل ما يتنفذ،
// بالمصدر "share:<النطاق>" والوقت والمسار وملخص الطلب. لو التسجيل فشل الكتابة مبتتنفذش
// The share-link write log (Neon): every write (POST / PUT / DELETE) arriving through /link/<link> is logged BEFORE it
// runs, with source "share:<scope>", the time, the path and a request summary. If logging fails the write does not run
import { NextRequest, NextResponse } from "next/server";
import { neon, NeonQueryFunction } from "@neondatabase/serverless";
import { basketDatabaseUrl } from "./customer-store";
import { shareScopeOf } from "./share";
import { SHARE_PATH } from "./share-scopes";

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS share_audit_log (
     id bigserial PRIMARY KEY,
     at timestamptz NOT NULL DEFAULT now(),
     source text NOT NULL,
     method text NOT NULL,
     path text NOT NULL,
     summary text)`,
  `CREATE INDEX IF NOT EXISTS share_audit_log_at ON share_audit_log (at DESC)`,
];
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;
async function db(): Promise<NeonQueryFunction<false, false> | null> {
  const url = basketDatabaseUrl();
  if (!url) return null;
  if (!client) client = neon(url);
  if (!ready) {
    const sql = client;
    ready = (async () => {
      for (const statement of SCHEMA) await sql.query(statement);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  await ready;
  return client;
}

// المصدر: "share:<النطاق>" لو الطلب من لينك مشاركة، وإلا null - the source: "share:<scope>" for a share-link request, else null
export function shareSource(request: NextRequest): string | null {
  const scope = shareScopeOf(request);
  return scope ? `share:${scope}` : null;
}

// ملخص الطلب من غير صور ولا بيانات كبيرة - a request summary without photos or large data
async function summary(request: NextRequest): Promise<string> {
  try {
    const text = await request.clone().text();
    if (!text) return "";
    try {
      const json = JSON.parse(text);
      return JSON.stringify(json, (_k, v) => (typeof v === "string" && v.length > 200 ? `${v.slice(0, 40)}…(${v.length})` : v)).slice(0, 2000);
    } catch {
      return `(${text.length} bytes)`;
    }
  } catch {
    return "";
  }
}

// null = اتسجل (أو مش لينك مشاركة) فكمّل، غير كده = الرد اللي يترجع - null = logged (or not a share link), go on
export async function auditShareWrite(request: NextRequest): Promise<NextResponse | null> {
  const source = shareSource(request);
  if (!source || request.method === "GET" || request.method === "HEAD") return null;
  let path = request.nextUrl.pathname;
  if (path.startsWith(SHARE_PATH)) path = path.slice(SHARE_PATH.length).replace(/^[^/]*/, ""); // من غير اللينك نفسه - without the link itself
  try {
    const sql = await db();
    if (!sql) throw new Error("no database");
    await sql.query(`INSERT INTO share_audit_log (source, method, path, summary) VALUES ($1, $2, $3, $4)`, [source, request.method, `${path}${request.nextUrl.search}`, await summary(request)]);
    return null;
  } catch (error) {
    console.error("[share-audit] failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "مش قادر يسجل العملية دي — جرب تاني" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}
