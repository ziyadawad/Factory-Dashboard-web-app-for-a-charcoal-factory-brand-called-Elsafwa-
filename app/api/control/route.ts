import { NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { sectionOn, normalizeUser } from "@/lib/access";
import { controlAdmin, controlViewer, json } from "@/lib/control-gate";
import { controlSettings, controlSnapshot, saveControl } from "@/lib/control-store";
import type { ControlPayload } from "@/lib/control-types";
import { cleanControl, controlDiff, controlUsers, inOrder, isAdminUser, onlineCount, knownUser, userNames } from "@/lib/control-users";
import { clientIp } from "@/lib/login-limit";
import { logOperation, type OpInput } from "@/lib/ops-log";
import { SECTIONS, SETTINGS, type ControlSettings, type SectionId } from "@/lib/perms";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 30;

// ⚙️ GET = المستخدمين والإعدادات (الأدمن + المشاهدين) - the users and settings (the admin + the viewers)
export async function GET(request: NextRequest) {
  const { viewer, error } = controlViewer(request);
  if (!viewer) return error;
  const tabs = SECTIONS.filter((s) => s.screen === "control" && sectionOn(viewer, s.id)).map((s) => s.id as SectionId);
  try {
    // 🏠 رقم كارت الرئيسية بس (من الكاش، من غير قاعدة البيانات) - the home tile's number only (from the cache, no database)
    if (request.nextUrl.searchParams.get("summary") === "1") return json({ online: tabs.includes("control.users") ? await onlineCount() : null });
    const [users, settings] = await Promise.all([tabs.includes("control.users") ? controlUsers() : [], controlSettings()]);
    return json({ me: viewer.name, admin: viewer.admin, primary: isAdminUser(viewer.name), tabs, users, settings } satisfies ControlPayload);
  } catch (e) {
    console.error("[control] read failed:", e instanceof Error ? e.message : e);
    return json({ error: "قاعدة البيانات مش بترد — جرب تاني" }, 503);
  }
}

// صورة صغيرة بس (الصفحة بتصغّرها 160×160 قبل الرفع) - a small image only (the page shrinks it to 160×160 first)
const MAX_PHOTO = 40_000;
function imageOf(raw: unknown): { type: string; data: string } | null {
  const m = typeof raw === "string" ? /^data:image\/(?:jpeg|webp|png);base64,([A-Za-z0-9+/=]+)$/.exec(raw) : null;
  if (!m) return null;
  const bytes = Buffer.from(m[1], "base64");
  if (bytes.length < 100 || bytes.length > MAX_PHOTO) return null;
  // النوع من محتوى الملف نفسه - the type from the file's own bytes
  const type = bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP" ? "image/webp" : bytes[0] === 0x89 && bytes.toString("latin1", 1, 4) === "PNG" ? "image/png" : null;
  return type ? { type, data: bytes.toString("base64") } : null;
}

// POST { action: "user", id, control } | { action: "photo", id, image | null } | { action: "settings", patch }
// | { action: "order", group: "users" | "reps", ids } (ziyad) — الأدمن بس - the admin only
export async function POST(request: NextRequest) {
  const { viewer, error } = controlAdmin(request);
  if (!viewer) return error;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "طلب غلط" }, 400);
  }
  const log = (op: Pick<OpInput, "action" | "status" | "summary"> & Partial<OpInput>) =>
    logOperation({ actor: viewer.name, actorKind: "user", source: "dashboard", method: "POST", path: "/api/control", ip: clientIp(request), http: op.status === "ok" ? 200 : 503, ...op });
  try {
    const snap = await controlSnapshot();
    if (body.action === "settings") {
      const patch = (body.patch && typeof body.patch === "object" ? body.patch : {}) as Record<string, unknown>;
      const now = await controlSettings();
      const next: Partial<ControlSettings> = { ...snap.settings };
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      const text = (v: unknown) => (typeof v === "boolean" ? (v ? "شغال" : "مقفول") : v);
      for (const def of SETTINGS) {
        const v = patch[def.key];
        if (v === undefined || v === now[def.key]) continue;
        if (def.kind === "toggle" ? typeof v !== "boolean" : typeof v !== "number" || !Number.isInteger(v) || v < def.min || v > def.max) return json({ error: `${def.title}: قيمة غلط` }, 400);
        Object.assign(next, { [def.key]: v });
        before[def.title] = text(now[def.key]);
        after[def.title] = text(v);
      }
      if (!Object.keys(after).length) return json({ ok: true });
      await saveControl("settings", next, viewer.name);
      await log({ action: "control_settings", status: "ok", summary: Object.keys(after).join("، "), before, after });
      return json({ ok: true });
    }
    // ↕️ ترتيب مجموعة واحدة (ziyad بس): لازم نفس ناسها بالظبط - one group's order (ziyad only): exactly its own people
    if (body.action === "order") {
      if (!isAdminUser(viewer.name)) return json({ error: "🔒 ترتيب المستخدمين للأدمن الأساسي بس" }, 403);
      const names = userNames();
      const reps = body.group === "reps";
      if (!reps && body.group !== "users") return json({ error: "طلب غلط" }, 400);
      const now = inOrder(Object.keys(names), snap.order);
      const mine = now.filter((id) => id.startsWith("rep:") === reps);
      const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string") : [];
      if (ids.length !== mine.length || new Set(ids).size !== ids.length || ids.some((id) => !mine.includes(id))) return json({ error: "القايمة اتغيرت — حدّث الصفحة وجرب تاني" }, 409);
      if (ids.every((id, i) => id === mine[i])) return json({ ok: true });
      const rest = now.filter((id) => id.startsWith("rep:") !== reps);
      await saveControl("order", reps ? [...rest, ...ids] : [...ids, ...rest], viewer.name);
      const title = reps ? "تطبيق المناديب" : "مستخدمين الداشبورد";
      const text = (list: string[]) => list.map((id) => names[id]).join(" ← ");
      await log({ action: "control_order", status: "ok", summary: `↕️ ترتيب ${title}`, before: { [title]: text(mine) }, after: { [title]: text(ids) } });
      return json({ ok: true });
    }
    const raw = typeof body.id === "string" ? body.id : "";
    const id = raw.startsWith("rep:") ? raw : normalizeUser(raw);
    if (!knownUser(id)) return json({ error: "المستخدم ده مش موجود" }, 404);
    const name = userNames()[id] ?? id;
    const old = snap.users[id] ?? {};
    const store = (c: typeof old) => saveControl(`user:${id}`, Object.keys(c).length ? c : null, viewer.name);
    if (body.action === "photo") {
      const image = body.image === null ? null : imageOf(body.image);
      if (body.image !== null && !image) return json({ error: "الصورة مش مظبوطة أو كبيرة" }, 400);
      const { photo: had, ...rest } = old;
      await saveControl(`photo:${id}`, image, viewer.name);
      await store(image ? { ...rest, photo: randomBytes(4).toString("hex") } : rest);
      await log({ action: "control_photo", status: "ok", summary: `المستخدم ${name} — ${image ? "صورة جديدة" : "الصورة اتشالت"}`, before: { [name]: had ? "صورة" : "من غير صورة" }, after: { [name]: image ? "صورة جديدة" : "من غير صورة" } });
      return json({ ok: true });
    }
    if (body.action === "user") {
      // 🔒 الأدمن الأساسي: محدش يغير دوره ولا يوقفه، حتى الأدمن التاني - the primary admin: nobody changes the role or stops it, second admins included
      if (isAdminUser(id)) {
        await log({ action: "control_user", status: "failed", http: 403, summary: `محاولة تعديل صلاحيات الأدمن الأساسي ${name} — اترفضت` });
        return json({ error: "🔒 صلاحيات الأدمن الأساسي مش بتتغير" }, 403);
      }
      const next = cleanControl(id, body.control, old);
      if (id === viewer.name && next.off) return json({ error: "مينفعش توقف حسابك انت" }, 400);
      const diff = controlDiff(id, old, next);
      if (!Object.keys(diff.after).length) return json({ ok: true });
      await store(next);
      await log({ action: "control_user", status: "ok", summary: diff.after["الدور"] ? `المستخدم ${name} — الدور: ${diff.before["الدور"]} ← ${diff.after["الدور"]}` : `المستخدم ${name} — ${Object.keys(diff.after).length} تغيير`, ...diff });
      return json({ ok: true });
    }
    return json({ error: "طلب غلط" }, 400);
  } catch (e) {
    console.error("[control] save failed:", e instanceof Error ? e.message : e);
    return json({ error: "محصلش حفظ — قاعدة البيانات مش بترد، جرب تاني" }, 503);
  }
}
