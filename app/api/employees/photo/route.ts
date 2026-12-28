import { NextRequest, NextResponse } from "next/server";
import { photo, setPhoto } from "@/lib/employees";
import { employeeFailed, employeeGate, refuse, runWrite } from "@/lib/employees-gate";
import { withErpTimeout } from "@/lib/erp";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 🖼️ ?id=<employee>&v=<version>: صورة الموظف (خاصة في ERPNext) - the employee's photo (private in ERPNext)
export async function GET(request: NextRequest) {
  const g = employeeGate(request);
  if ("error" in g) return g.error;
  try {
    const p = await photo(request.nextUrl.searchParams.get("id"));
    return new NextResponse(p.bytes, { headers: { "Content-Type": p.type, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=86400", "Vercel-CDN-Cache-Control": "no-store", "CDN-Cache-Control": "no-store" } });
  } catch (e) {
    return employeeFailed(e);
  }
}

export async function POST(request: NextRequest) {
  const g = employeeGate(request);
  if ("error" in g) return g.error;
  if (!g.rights.edit) return refuse("🔒 تعديل الموظفين مش مسموح", 403);
  const form = await request.formData().catch(() => null);
  if (!form) return refuse("الصورة موصلتش — جرب تاني");
  return runWrite(request, "/api/employees/photo", "employee", { id: form.get("id"), photo: true }, () => withErpTimeout(50_000, () => setPhoto(form)));
}
