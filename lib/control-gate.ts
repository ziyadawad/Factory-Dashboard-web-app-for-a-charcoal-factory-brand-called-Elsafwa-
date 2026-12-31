// 🔒 مين بيشوف صفحة «إدارة المصنع» ومين بيعدّل - who may view the control page, and who may change it
import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "./api-auth";
import { manages, sectionOn, seesControl, type Viewer } from "./access";
import type { ManageId, SectionId } from "./perms";
import { shareScopeOf } from "./share";
import { viewerOf } from "./viewer";

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });
export function controlViewer(request: NextRequest, section?: SectionId): { viewer: Viewer; error: null } | { viewer: null; error: NextResponse } {
  const viewer = viewerOf(request);
  if (shareScopeOf(request) || !viewer) return { viewer: null, error: json({ error: "login required" }, 401) };
  if (!seesControl(viewer) || (section && !sectionOn(viewer, section))) return { viewer: null, error: json({ error: "🔒 مش مسموح" }, 403) };
  return { viewer, error: null };
}
// 🎛️ الكتابة في قسم: الأدمن + اللي الأدمن اداله «تحكم» فيه - writing in a section: the admins + whoever an admin gave its control
export function controlManager(request: NextRequest, section: ManageId): { viewer: Viewer; error: null } | { viewer: null; error: NextResponse } {
  const viewer = viewerOf(request);
  if (shareScopeOf(request) || !viewer) return { viewer: null, error: json({ error: "login required" }, 401) };
  return manages(viewer, section) ? { viewer, error: null } : { viewer: null, error: json({ error: "🔒 القسم ده مش من صلاحياتك في التعديل" }, 403) };
}
// الكتابة: الأدمن بس - writing: the admin only
export function controlAdmin(request: NextRequest): { viewer: Viewer; error: null } | { viewer: null; error: NextResponse } {
  const viewer = viewerOf(request);
  if (shareScopeOf(request) || !viewer) return { viewer: null, error: json({ error: "login required" }, 401) };
  return viewer.admin ? { viewer, error: null } : { viewer: null, error: json({ error: "🔒 التعديل للأدمن بس" }, 403) };
}
