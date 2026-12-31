import { NextRequest } from "next/server";
import { controlManager, json } from "@/lib/control-gate";
import { readControl, saveControl } from "@/lib/control-store";
import { imagesAgentState } from "@/lib/daily-reports";
import { GROUPS_KEY, invoiceGroups } from "@/lib/factory-wa";
import { WA_TARGETS, type WaGroupsSettings } from "@/lib/factory-wa-types";
import { clientIp } from "@/lib/login-limit";
import { logOperation } from "@/lib/ops-log";
import { listGroups, visibleGroup } from "@/lib/wa-store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const down = (e: unknown) => {
  console.error("[factory-wa] settings failed:", e instanceof Error ? e.message : e);
  return json({ error: "قاعدة البيانات مش بترد — جرب تاني" }, 503);
};
// 📲 جروب كل نوع فاتورة مصنع. 🔒 الأدمن بس - each kind of factory invoice's group. Admins only
export async function GET(request: NextRequest) {
  const { viewer, error } = controlManager(request, "control.settings");
  if (!viewer) return error;
  try {
    const [now, list, agent] = await Promise.all([invoiceGroups(), listGroups({}), imagesAgentState()]);
    return json({
      groups: { retail: now.retail.group, packets: now.packets.group, sacks: now.sacks.group },
      list: list.map((g) => ({ id: g.id, name: g.name.trim() })),
      agent,
    } satisfies WaGroupsSettings);
  } catch (e) {
    return down(e);
  }
}
// { target, groupId: "<id>" | null } — null = متبعتش النوع ده - null = don't send this kind
export async function POST(request: NextRequest) {
  const { viewer, error } = controlManager(request, "control.settings");
  if (!viewer) return error;
  const body = (await request.json().catch(() => ({}))) as { target?: unknown; groupId?: unknown };
  const target = WA_TARGETS.find((t) => t.id === body.target);
  if (!target || !(body.groupId === null || (typeof body.groupId === "string" && body.groupId))) return json({ error: "طلب غلط" }, 400);
  try {
    const group = body.groupId === null ? null : await visibleGroup(String(body.groupId));
    if (body.groupId !== null && !group) return json({ error: "الجروب مش موجود" }, 404);
    const before = (await invoiceGroups())[target.id].group;
    // null لازم يتحفظ (= مقفول)، وpatchControl بيمسح الـ null - a null must be stored (= off), and patchControl would delete it
    await saveControl(GROUPS_KEY, { ...((await readControl<Record<string, unknown>>(GROUPS_KEY)) ?? {}), [target.id]: group }, viewer.name);
    const text = (g: { name: string } | null) => g?.name.trim() ?? "مقفول";
    await logOperation({
      actor: viewer.name, actorKind: "user", source: "dashboard", method: "POST", path: "/api/control/wa-groups", ip: clientIp(request), http: 200,
      action: "control_settings", status: "ok", summary: `📲 جروب ${target.title}`, before: { [target.title]: text(before) }, after: { [target.title]: text(group) },
    });
    return json({ ok: true });
  } catch (e) {
    return down(e);
  }
}
