import { NextRequest, NextResponse } from "next/server";
import { NO_STORE } from "@/lib/api-auth";
import { shareScopeOf } from "@/lib/share";
import { viewerOf } from "@/lib/viewer";
import { seesControl } from "@/lib/access";
import { neon, neonQueueState, neonStats, sharedCache } from "@/lib/neon-db";
import { basketDatabaseUrl } from "@/lib/customer-store";

export const dynamic = "force-dynamic";

// 🐘 استهلاك Neon (صفحة 9، للأدمن بس): الحجم من قاعدة البيانات، وساعات الـ compute من Neon API لو NEON_API_KEY + NEON_PROJECT_ID
// متظبطين في Vercel، والطابور، وعدّاد الكاش للـ instance ده. Neon usage (page 9, admin only): the size from the database, the compute
// hours from the Neon API when NEON_API_KEY + NEON_PROJECT_ID are set in Vercel, the queue, and this instance's cache counter
const FREE = { storageMb: 512, cuHours: 100 };

export async function GET(request: NextRequest) {
  const viewer = viewerOf(request);
  if (shareScopeOf(request) || !viewer || !seesControl(viewer)) return NextResponse.json({ error: "للأدمن بس" }, { status: viewer ? 403 : 401, headers: NO_STORE });
  const url = basketDatabaseUrl();
  if (!url) return NextResponse.json({ error: "Neon مش متظبط" }, { status: 503, headers: NO_STORE });
  const [size, queue, api] = await Promise.all([
    neon(url)
      .query(`SELECT pg_database_size(current_database())::bigint AS bytes`)
      .then((r) => Number((r as Record<string, unknown>[])[0]?.bytes ?? 0))
      .catch(() => null),
    neonQueueState(url).catch(() => null),
    consumption().catch(() => null),
  ]);
  return NextResponse.json(
    { storageMb: size === null ? null : Math.round((size / 1048576) * 10) / 10, queue, api, instance: neonStats, sharedCache: sharedCache(), free: FREE },
    { headers: NO_STORE }
  );
}

// ساعات الـ compute من بداية فترة الحساب (Neon API) - compute hours since the billing period started (Neon API)
async function consumption(): Promise<{ cuHours: number; activeHours: number; since: string | null } | null> {
  const key = process.env.NEON_API_KEY;
  const project = process.env.NEON_PROJECT_ID;
  if (!key || !project) return null;
  const res = await fetch(`https://console.neon.tech/api/v2/projects/${encodeURIComponent(project)}`, { headers: { Authorization: `Bearer ${key}`, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const p = ((await res.json()) as { project?: Record<string, unknown> }).project ?? {};
  return {
    cuHours: Math.round((Number(p.compute_time_seconds ?? 0) / 3600) * 10) / 10,
    activeHours: Math.round((Number(p.active_time_seconds ?? 0) / 3600) * 10) / 10,
    since: typeof p.consumption_period_start === "string" ? p.consumption_period_start : null,
  };
}
