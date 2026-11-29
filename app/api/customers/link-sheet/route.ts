import { NextRequest, NextResponse } from "next/server";
import { dashboardAuthError, NO_STORE } from "@/lib/api-auth";
import { customerStore } from "@/lib/customer-store";
import { customerRows } from "@/lib/customers";
import { normalizeArabic } from "@/lib/arabic";
import type { DraftFields } from "@/lib/customer-types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// ربط عميل من الشيت بعميل موجود في ERPNext — POST /api/customers/link-sheet
// Linking a sheet customer to an existing ERPNext customer
// Body: { sheetKey: string, customerId: string, sheetData: { name, mobiles, area, address, governorate, rep } }
// Returns: { success: boolean, drafts?: { id: string; fields: Record<string, string> }[], linkedCount?: number, error?: string }
export async function POST(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;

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
    const by = request.headers.get("x-reviewer") || "";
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

    // المنطقة: لو العميل ملوش منطقة - area: if customer has no area
    if (!customer.area && sheetData.area) {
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

    // المندوب: لو العميل ملوش مندوب - rep: if customer has no rep
    if (!customer.repId && sheetData.rep) {
      fields.rep = sheetData.rep;
    }

    // احفظ المسودات - save the drafts
    const drafts: { id: string; fields: Record<string, string> }[] = [];
    if (Object.keys(fields).length > 0) {
      await store.sheetDraft(customerId, fields as DraftFields, by);
      drafts.push({ id: customerId, fields });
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

    return NextResponse.json({ success: true, drafts, linkedCount }, { headers: NO_STORE });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[customers] link-sheet failed:", message);
    return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE });
  }
}

// إلغاء الرابط - DELETE /api/customers/link-sheet?sheetKey=xxx
// Unlink a sheet customer
export async function DELETE(request: NextRequest) {
  const denied = dashboardAuthError(request);
  if (denied) return denied;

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
