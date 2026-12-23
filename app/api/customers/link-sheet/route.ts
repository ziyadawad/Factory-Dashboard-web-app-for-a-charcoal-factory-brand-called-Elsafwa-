import { actorName } from "@/lib/viewer";
import { NextRequest, NextResponse } from "next/server";
import { auditShareWrite } from "@/lib/share-audit";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { customerStore } from "@/lib/customer-store";
import { customerRows } from "@/lib/customers";
import { dashboardConfig } from "@/config/dashboard.config";
import { normalizeArabic } from "@/lib/arabic";
import { isGovernorate } from "@/lib/customer-insights";
import { syncCustomers } from "@/lib/customer-sync";
import { logAction } from "@/lib/review-log";
import type { DraftFields } from "@/lib/customer-types";
import { logged } from "@/lib/ops-log";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// ربط عميل من الشيت بعميل موجود في ERPNext — POST /api/customers/link-sheet
// Linking a sheet customer to an existing ERPNext customer
// Body: { sheetKey: string, customerId: string, sheetData: { name, mobiles, area, address, governorate, rep } }
// Returns: { success: boolean, drafts?: { id: string; fields: Record<string, string> }[], linkedCount?: number, sync?: SyncSummary, error?: string }
// «هو ده» = قرارك: الخانات الفاضية عنده بتتملا من الشيت وبتتكتب في ERPNext على طول - your decision: empty fields are filled and written
async function postHandler(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  // لينك مشاركة: الكتابة بتتسجل الأول (share:<النطاق>) - a share link: the write is logged first
  const unlogged = await auditShareWrite(request);
  if (unlogged) return unlogged;

  const store = customerStore();
  if (!store) return NextResponse.json({ error: "DATABASE_URL مش متظبط" }, { status: 500, headers: NO_STORE });

  try {
    const body = await request.json();
    const { sheetKey, customerId, sheetData, linkOthers = false } = body as {
      sheetKey: string;
      customerId: string;
      sheetData: { name: string; mobiles: string[]; area: string; address: string; governorate: string; rep: string };
      linkOthers?: boolean;
    };

    if (!sheetKey || !customerId || !sheetData) {
      return NextResponse.json({ error: "بيانات ناقصة" }, { status: 400, headers: NO_STORE });
    }

    // 1. احفظ الرابط في قاعدة البيانات - save the link in the database
    const signed = actorName(request);
    const by = signed !== "legacy" && signed !== "dev" ? signed : request.headers.get("x-reviewer") || "";
    await store.linkSheetCustomer(sheetKey, customerId, by);

    // 2. احضر العميل من ERPNext - fetch the customer from ERPNext
    const { rows } = await customerRows();
    const customer = rows.find((r) => r.id === customerId);
    if (!customer) {
      return NextResponse.json({ error: "العميل مش موجود في ERPNext" }, { status: 404, headers: NO_STORE });
    }

    // 3. املأ الحقول الفاضية من الشيت كمسودات "من الشيت" - fill empty fields from the sheet as "from the sheet" drafts
    const fields: Record<string, string> = {};
    const mismatch: Record<string, string> = {};

    // الموبايل: لو العميل ملوش موبايل أو موبايله مش في الشيت، خد الأول من الشيت
    // Mobile: if customer has no mobile or his mobile isn't in the sheet, take the first from the sheet
    if (!customer.mobile && sheetData.mobiles.length > 0) {
      fields.mobile = sheetData.mobiles[0];
    } else if (customer.mobile && sheetData.mobiles.length > 0 && !sheetData.mobiles.includes(customer.mobile)) {
      mismatch.mobile = customer.mobile;
    }

    // المنطقة: لو العميل ملوش منطقة (والمحافظة عمرها ما بتبقى منطقة) - area: if none (a governorate is never an area)
    if (!customer.area && sheetData.area && !isGovernorate(sheetData.area)) {
      fields.area = sheetData.area;
    } else if (customer.area && sheetData.area && normalizeArabic(customer.area) !== normalizeArabic(sheetData.area)) {
      mismatch.area = customer.area;
    }

    // العنوان: لو العميل ملوش عنوان - address: if customer has no address
    if (!customer.address && sheetData.address) {
      fields.address = sheetData.address;
    } else if (customer.address && sheetData.address && normalizeArabic(customer.address) !== normalizeArabic(sheetData.address)) {
      mismatch.address = customer.address;
    }

    // المحافظة: لو العميل ملوش محافظة - governorate: if customer has no governorate
    if (!customer.addr?.state && sheetData.governorate) {
      fields.governorate = sheetData.governorate;
    } else if (customer.addr?.state && sheetData.governorate && normalizeArabic(customer.addr.state) !== normalizeArabic(sheetData.governorate)) {
      mismatch.governorate = customer.addr.state;
    }

    // المندوب: لو العميل ملوش مندوب = خط صف الشيت (id المندوب، مش الاسم المكتوب في الشيت)
    // Rep: if he has none = the sheet row's route (the rep id, not the name written in the sheet)
    const item = (await store.sheetItems()).find((i) => i.key === sheetKey);
    if (!customer.repId && item?.route && dashboardConfig.sales.reps.some((r) => r.id === item.route)) {
      fields.rep = item.route;
    }

    // احفظ كتعديلك (قرار) واكتبه في ERPNext على طول - saved as your edit (a decision) and written to ERPNext at once
    const drafts: { id: string; fields: Record<string, string> }[] = [];
    let sync = null;
    if (Object.keys(fields).length > 0) {
      await store.setDraft(customerId, fields as DraftFields, by);
      drafts.push({ id: customerId, fields });
    }
    await logAction(store, [customerId], "🔗 هو ده", `${sheetData.name}${Object.keys(fields).length ? ` · ${Object.keys(fields).join("، ")} من الشيت` : ""}`, by, item?.route);
    if (Object.keys(fields).length > 0) {
      try {
        sync = (await syncCustomers({ ids: [customerId], newKeys: [], by, limit: 1 })).summary;
      } catch (error) {
        sync = { written: 0, matched: 0, failed: 1, pending: 0, basket: 0, errors: [error instanceof Error ? error.message.slice(0, 200) : String(error)] };
      }
    }

    // لو فيه فرق، سجله كـ mismatch - if there are differences, log them as mismatch
    if (Object.keys(mismatch).length > 0) {
      // TODO: store mismatch (not implemented yet, just fields for now)
    }

    // 4. لو فيه sheet rows تانية لنفس العميل (نفس الاسم/الموبايل)، ربطهم تاني
    // If there are other sheet rows for the same customer (same name/mobile), link them too
    let linkedCount = 1;
    if (linkOthers) {
      const allLinks = await store.sheetLinks();
      const allSheetItems = await store.sheetItems();
      const missingItems = allSheetItems.filter((i) => i.kind === "missing" && i.status === "");

      // ابحث عن صفوف شيت تانية لنفس العميل (نفس الاسم أو نفس الموبايل)
      // Find other sheet rows for the same customer (same name or same mobile)
      const others = missingItems.filter((m) => {
        if (m.key === sheetKey) return false;
        const name = m.data.name as string;
        const mobiles = m.data.mobiles as string[];
        const normalizedName = normalizeArabic(name);
        const sheetNameNormalized = normalizeArabic(sheetData.name);
        const hasSameName = normalizedName === sheetNameNormalized;
        const hasSameMobile = mobiles.some((m) => sheetData.mobiles.includes(m));
        return hasSameName || hasSameMobile;
      });

      for (const other of others) {
        if (allLinks.has(other.key)) continue; // linked already
        await store.linkSheetCustomer(other.key, customerId, by);
        linkedCount += 1;
      }
    }

    return NextResponse.json({ success: true, drafts, linkedCount, ...(sync ? { sync } : {}) }, { headers: NO_STORE });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[customers] link-sheet failed:", message);
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE });
  }
}

// إلغاء الرابط - DELETE /api/customers/link-sheet?sheetKey=xxx
// Unlink a sheet customer
async function deleteHandler(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;
  // لينك مشاركة: الكتابة بتتسجل الأول (share:<النطاق>) - a share link: the write is logged first
  const unlogged = await auditShareWrite(request);
  if (unlogged) return unlogged;

  const store = customerStore();
  if (!store) return NextResponse.json({ error: "DATABASE_URL مش متظبط" }, { status: 500, headers: NO_STORE });

  try {
    const sheetKey = request.nextUrl.searchParams.get("sheetKey");
    if (!sheetKey) {
      return NextResponse.json({ error: "sheetKey مطلوب" }, { status: 400, headers: NO_STORE });
    }

    await store.unlinkSheetCustomer(sheetKey);
    return NextResponse.json({ success: true }, { headers: NO_STORE });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[customers] unlink-sheet failed:", message);
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE });
  }
}

// 🛡️ كل كتابة بتتسجل في سجل العمليات - every write is recorded in the operations log
export const POST = logged(postHandler);
export const DELETE = logged(deleteHandler);
