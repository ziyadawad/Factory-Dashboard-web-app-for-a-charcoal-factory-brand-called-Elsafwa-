"use client";

// 👤 «بروفايلي»: الصورة (رفع / كاميرا / أفاتار)، الاسم اللي بيظهر، ورقم الموبايل. اسم الدخول والباسورد والدور والصلاحيات مش من هنا
// "My profile": the photo (upload / camera / avatar), the display name and the phone number. The login name, password, role and
// permissions are not changed here
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { inPreview } from "@/lib/view-as-client";
import type { MyProfileData } from "@/lib/profile-types";
import { Avatar, btnMain, btnPlain, errorText, field, getJson, Modal, postJson } from "../control/ui";
import dynamic from "next/dynamic";
import PhotoPicker, { type PickMode } from "./PhotoPicker";

const GamesSheet = dynamic(() => import("../games/GamesSheet"), { ssr: false });

export default function ProfileSheet({ api, onClose, onSaved, children }: { api: "/api/profile" | "/api/rep/my-profile"; onClose: () => void; onSaved: (p: MyProfileData) => void; children?: React.ReactNode }) {
  const [data, setData] = useState<MyProfileData | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [photo, setPhoto] = useState<string | null | undefined>(undefined); // undefined = زي ما هي، null = الأصلية - undefined = unchanged, null = the original one
  const [mode, setMode] = useState<PickMode | null>(null);
  const [games, setGames] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const take = (p: MyProfileData) => (setData(p), setName(p.name), setPhone(p.phone), setPhoto(undefined));
  useEffect(() => {
    let live = true;
    getJson<MyProfileData>(api).then((p) => live && take(p), (e) => live && setNote({ ok: false, text: errorText(e) }));
    return () => {
      live = false;
    };
  }, [api]);
  const dirty = !!data && (name.trim() !== data.name || phone.trim() !== data.phone || photo !== undefined);
  const close = () => (!dirty || busy || window.confirm("فيه تعديل متحفظش — تقفل؟") ? onClose() : undefined);
  const save = async () => {
    if (!data || !dirty || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const next = await postJson<MyProfileData>(api, { ...(name.trim() !== data.name ? { name } : {}), ...(phone.trim() !== data.phone ? { phone } : {}), ...(photo !== undefined ? { photo } : {}) });
      take(next);
      setNote({ ok: true, text: "✅ اتحفظ" });
      onSaved(next);
    } catch (e) {
      setNote({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const readOnly = inPreview();
  if (games) return createPortal(<GamesSheet api={api === "/api/profile" ? "/api/games" : "/api/rep/games"} onClose={() => setGames(false)} />, document.body);
  return createPortal(
    <Modal title={mode === "photo" ? "✂️ ظبّط الصورة" : mode === "avatar" ? "🎨 اختار أفاتار" : "👤 بروفايلي"} onClose={close}>
      {!data ? (
        <p role={note ? "alert" : undefined} className={`py-10 text-center text-[16px] font-bold ${note ? "text-statusRed" : "text-gray-400"}`}>{note?.text ?? "جاري التحميل…"}</p>
      ) : (
        <div className="flex flex-col gap-4" data-profile>
          {!mode && <div className="flex justify-center"><Avatar src={photo === undefined ? data.photo : photo} name={name || data.login} color="#FF7A00" size={112} /></div>}
          {!mode && data.job && <p data-job className="-mt-2 text-center text-[16px] font-extrabold text-brandOrange">💼 {data.job}</p>}
          {!readOnly && (
            <PhotoPicker
              onMode={setMode} onPick={setPhoto} disabled={busy}
              extra={(photo ?? (data.uploaded && photo !== null)) ? <button type="button" disabled={busy} onClick={() => setPhoto(data.uploaded ? null : undefined)} className={`${btnPlain} min-h-[44px]`}>↩️ الصورة الأصلية</button> : null}
            />
          )}
          {!mode && (
            <>
              <label className="flex flex-col gap-1 text-[15px] font-bold text-gray-300">
                الاسم اللي بيظهر
                <input value={name} onChange={(e) => setName(e.target.value)} disabled={busy || readOnly} maxLength={30} placeholder={data.login} className={`${field} min-h-[44px]`} />
              </label>
              <label className="flex flex-col gap-1 text-[15px] font-bold text-gray-300">
                رقم الموبايل
                <input value={phone} onChange={(e) => setPhone(e.target.value)} disabled={busy || readOnly} type="tel" inputMode="tel" autoComplete="tel" dir="ltr" maxLength={20} placeholder="01xxxxxxxxx" className={`${field} min-h-[44px] text-end`} />
              </label>
              <p className="rounded-xl border border-cardBorder bg-background/40 px-3 py-2 text-[14px] leading-relaxed text-gray-400">🔒 اسم الدخول (<bdi className="font-bold text-gray-200">{data.login}</bdi>) والباسورد والدور والصلاحيات من الأدمن بس.</p>
              {note && <p role="status" className={`text-center text-[15px] font-bold ${note.ok ? "text-statusGreen" : "text-statusRed"}`}>{note.text}</p>}
              {!readOnly && <button type="button" data-save-profile onClick={() => void save()} disabled={!dirty || busy} className={`${btnMain} min-h-[48px]`}>{busy ? "بيتحفظ…" : "💾 احفظ"}</button>}
              {data.games && !readOnly && <button type="button" data-open-games onClick={() => setGames(true)} className={`${btnPlain} min-h-[48px]`}>🎮 الألعاب</button>}
              {children}
            </>
          )}
        </div>
      )}
    </Modal>,
    document.body
  );
}
