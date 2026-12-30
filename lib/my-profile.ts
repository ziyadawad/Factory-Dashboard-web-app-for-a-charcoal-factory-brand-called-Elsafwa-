// 👤 «بروفايلي» (الداشبورد وأبلكيشن البيع): كل واحد بيغيّر صورته واسمه اللي بيظهر ورقمه بس. اسم الدخول والباسورد والدور والصلاحيات
// مبيتغيروش من هنا خالص: السيرفر بيقرا الـ 3 مفاتيح دول بس من الطلب
// "My profile" (dashboard and sales app): everyone changes only their own photo, display name and phone. The login name, password,
// role and permissions never change here: the server reads just these 3 keys from the request
import { randomBytes } from "node:crypto";
import { controlSnapshot, patchControl, saveControl } from "./control-store";
import { isAdminUser, people, userNames } from "./control-users";
import { logOperation, type OpInput } from "./ops-log";
import { imageOf } from "./photo-image";
import type { MyProfileData } from "./profile-types";

export class ProfileError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
export async function readProfile(id: string): Promise<MyProfileData> {
  const [snap, all] = [await controlSnapshot(), await people()];
  const mine = snap.users[id] ?? {};
  return { id, login: userNames()[id] ?? id, name: mine.name ?? "", phone: mine.phone ?? "", job: mine.job ?? "", photo: all[id]?.photo ?? null, uploaded: !!mine.photo, games: mine.games ?? isAdminUser(id) };
}

const digits = (v: string) => v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
const plain = (v: string) => v.normalize("NFKC").toLowerCase().replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(new RegExp("[^\\p{L}\\p{N}]", "gu"), "");
const ALLOWED = new RegExp("^[\\p{L}\\p{M}\\p{N} .\\-_']+$", "u");
const LETTER = new RegExp("\\p{L}", "u");
function nameOf(raw: unknown): string | null {
  const name = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!name) return null;
  if (name.length < 2 || name.length > 30) throw new ProfileError("الاسم من حرفين لـ 30 حرف");
  if (!ALLOWED.test(name) || !LETTER.test(name)) throw new ProfileError("الاسم حروف وأرقام بس");
  return name;
}
function phoneOf(raw: unknown): string | null {
  const phone = digits(String(raw ?? "")).replace(/[\s\-()]/g, "").replace(/^(\+20|0020)/, "0");
  if (!phone) return null;
  if (!/^(01[0125]\d{8}|\+?\d{8,15})$/.test(phone)) throw new ProfileError("رقم الموبايل مش مظبوط");
  return phone;
}

// body: { name?, phone?, photo?: data URL | null } — اللي مش مبعوت مبيتغيرش - whatever isn't sent doesn't change
export async function saveProfile(id: string, body: Record<string, unknown> | null, log: Pick<OpInput, "actor" | "actorKind" | "source" | "path" | "ip" | "by">): Promise<MyProfileData> {
  if (!body) throw new ProfileError("طلب غلط");
  const old = (await controlSnapshot()).users[id] ?? {};
  const login = userNames()[id] ?? id;
  const patch: Record<string, string | null> = {};
  const [before, after]: [Record<string, string>, Record<string, string>] = [{}, {}];
  const change = (label: string, a: string, b: string) => ((before[label] = a), (after[label] = b));
  if ("name" in body) {
    const typed = nameOf(body.name);
    const name = typed === login ? null : typed;
    if (name !== (old.name ?? null)) {
      // محدش يظهر باسم حد تاني - nobody appears under someone else's name
      if (name) for (const [other, p] of Object.entries(await people())) if (other !== id && [p.name, userNames()[other], other.replace(/^rep:/, "")].some((n) => n && plain(n) === plain(name))) throw new ProfileError("الاسم ده بتاع مستخدم تاني — اختار غيره", 409);
      patch.name = name;
      change("الاسم", old.name ?? login, name ?? login);
    }
  }
  if ("phone" in body) {
    const phone = phoneOf(body.phone);
    if (phone !== (old.phone ?? null)) {
      patch.phone = phone;
      change("الموبايل", old.phone ?? "—", phone ?? "—");
    }
  }
  if ("photo" in body) {
    const image = body.photo === null ? null : imageOf(body.photo);
    if (body.photo !== null && !image) throw new ProfileError("الصورة مش مظبوطة أو كبيرة");
    await saveControl(`photo:${id}`, image, log.actor);
    patch.photo = image ? randomBytes(4).toString("hex") : null;
    change("الصورة", old.photo ? "صورة" : "الأصلية", image ? "صورة جديدة" : "الأصلية");
  }
  if (Object.keys(patch).length) {
    await patchControl(`user:${id}`, patch, log.actor);
    await logOperation({ ...log, action: "control_profile", status: "ok", http: 200, method: "POST", summary: `${login}: ${Object.keys(after).join("، ")}`, before, after });
  }
  return readProfile(id);
}
