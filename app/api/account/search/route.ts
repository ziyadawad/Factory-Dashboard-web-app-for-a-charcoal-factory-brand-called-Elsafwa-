import { NextRequest, NextResponse } from "next/server";
import { viewerAuthError } from "@/lib/share";
import { xlsxResponse } from "@/lib/api-auth";
import { UnknownAccountError } from "@/lib/account-details";
import { analyze, BadSearchError, suggest, warmSearch } from "@/lib/treasury-search";
import { searchReport } from "@/lib/treasury-search-report";
import { reportWorkbook } from "@/lib/hr-reports";
import type { SearchKind, SearchScope } from "@/lib/treasury-search-types";
import { syncWrites } from "@/lib/last-write";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// بحث لوحة الخزنة / المحافظ (قراية بس من ERPNext). صاحب الداشبورد أو لينك "الفلوس"
// The treasury / wallet panel search (read-only from ERPNext). The dashboard owner or a "money" share link
// GET /api/account/search?warm=1                                   -> يجهز الفهرس (لما خانة البحث تتفتح) - warms the index
// GET /api/account/search?q=محروقات                                 -> اقتراحات - suggestions
// GET /api/account/search?account=1110&kind=type&value=…&from=YYYY-MM-DD&to=YYYY-MM-DD&scope=all|this[&month=YYYY-MM][&format=xlsx]
//                                                                    -> التحليل (أو Excel) - the analysis (or Excel)
// كاش المتصفح بس (مش CDN): الرد محتاج الدخول - browser cache only (not the CDN): the answer needs the login
const PRIVATE = { "Cache-Control": "private, max-age=60" };
const NO_STORE = { "Cache-Control": "no-store" };
const KINDS = new Set<SearchKind>(["party", "type", "account", "text"]);
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export async function GET(request: NextRequest) {
  await syncWrites();
  const denied = viewerAuthError(request);
  if (denied) return denied;
  const params = request.nextUrl.searchParams;
  try {
    if (params.get("warm") === "1") {
      await warmSearch();
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    }
    const q = params.get("q");
    if (q !== null) {
      if (q.length > 80) return NextResponse.json({ error: "query too long" }, { status: 400, headers: NO_STORE });
      return NextResponse.json(await suggest(q), { headers: PRIVATE });
    }
    const account = params.get("account") ?? "";
    const kind = params.get("kind") as SearchKind;
    const value = (params.get("value") ?? "").trim();
    const from = params.get("from") ?? "";
    const to = params.get("to") ?? "";
    const scope: SearchScope = params.get("scope") === "this" ? "this" : "all";
    const month = params.get("month");
    if (
      !/^\d{1,10}$/.test(account) ||
      !KINDS.has(kind) ||
      !value ||
      value.length > 140 ||
      !DATE.test(from) ||
      !DATE.test(to) ||
      (month !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    ) {
      return NextResponse.json({ error: "bad search" }, { status: 400, headers: NO_STORE });
    }
    const data = await analyze({ kind, value, from, to, scope, accountNumber: account });
    if (params.get("format") === "xlsx") {
      const { buffer, fileName } = await reportWorkbook(searchReport(data, month));
      return xlsxResponse(buffer, fileName);
    }
    return NextResponse.json(data, { headers: PRIVATE });
  } catch (error) {
    if (error instanceof UnknownAccountError) return NextResponse.json({ error: error.message }, { status: 404, headers: NO_STORE });
    if (error instanceof BadSearchError) return NextResponse.json({ error: error.message }, { status: 400, headers: NO_STORE });
    console.error("[erp] treasury search failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "ERPNext failed" }, { status: 502, headers: NO_STORE });
  }
}
