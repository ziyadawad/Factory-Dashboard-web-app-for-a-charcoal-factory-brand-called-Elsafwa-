import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { addFile, fileContent, files } from "@/lib/employees";
import { employeeFailed, employeeGate, refuse, runWrite } from "@/lib/employees-gate";
import { withErpTimeout } from "@/lib/erp";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 📁 ?emp= ملفات موظف، ?id= فتح ملف. الأدمن + readyReports.hrFiles بس - an employee's files / open one file; admins + hrFiles only
export async function GET(request: NextRequest) {
  const g = employeeGate(request);
  if ("error" in g) return g.error;
  if (!g.rights.files) return refuse("🔒 الملفات القانونية مش مسموحة", 403);
  const { searchParams } = request.nextUrl;
  try {
    if (!searchParams.get("id")) return NextResponse.json({ files: await withErpTimeout(40_000, () => files(searchParams.get("emp"))) }, { headers: NO_STORE });
    const f = await fileContent(searchParams.get("id"));
    const inline = f.type !== "application/octet-stream" && !searchParams.has("download");
    return new NextResponse(f.bytes, { headers: { ...NO_STORE, "Content-Type": f.type, "X-Content-Type-Options": "nosniff", "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}` } });
  } catch (e) {
    return employeeFailed(e);
  }
}

export async function POST(request: NextRequest) {
  const g = employeeGate(request);
  if ("error" in g) return g.error;
  if (!g.rights.files) return refuse("🔒 الملفات القانونية مش مسموحة", 403);
  const form = await request.formData().catch(() => null);
  if (!form) return refuse("الملف موصلش — جرب تاني");
  return runWrite(request, "/api/employees/files", "employee_file", { id: form.get("id"), type: form.get("type") }, () => withErpTimeout(50_000, () => addFile(form)));
}
