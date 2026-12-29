"use client";

// 🖼️ اختيار صورة: من الجهاز أو الكاميرا (بتكبير وتحريك جوه دايرة)، أو أفاتار مرسوم بلون خلفية. الناتج صورة صغيرة 256×256 (أقل من 40 KB)
// Picking a photo: from the device or camera (zoom and drag inside a circle), or a drawn avatar with a background color. The result is a
// small 256×256 image (under 40 KB)
import { useCallback, useEffect, useRef, useState } from "react";
import { AVATARS, AVATAR_COLORS, avatarUrl, type AvatarArt, type AvatarGroup } from "@/lib/avatars";
import { btnMain, btnPlain } from "../control/ui";

const OUT = 256;
const VIEW = 240;
const MAX_CHARS = 52_000; // 39 KB بعد base64 - 39 KB after base64
function toSmall(canvas: HTMLCanvasElement): string {
  for (const [type, q] of [["image/webp", 0.88], ["image/webp", 0.7], ["image/jpeg", 0.85], ["image/jpeg", 0.7], ["image/jpeg", 0.5]] as const) {
    const url = canvas.toDataURL(type, q);
    // متصفح مش بيعمل webp بيرجّع png - a browser without webp gives png back
    if (url.startsWith(`data:${type}`) && url.length <= MAX_CHARS) return url;
  }
  throw new Error("الصورة كبيرة — جرب صورة تانية");
}
async function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = src;
  await img.decode();
  if (!img.naturalWidth || !img.naturalHeight) throw new Error("empty");
  return img;
}
const canvasOf = (size: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  return canvas;
};

type Shot = { img: HTMLImageElement; zoom: number; x: number; y: number }; // x / y = مركز الصورة بالنسبة للدايرة - the image's center from the circle's
const LOW = (img: HTMLImageElement) => Math.min(img.naturalWidth, img.naturalHeight) / Math.max(img.naturalWidth, img.naturalHeight); // الصورة كلها باينة - the whole image visible
function draw(canvas: HTMLCanvasElement, s: Shot, bg: string) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const k = canvas.width / VIEW;
  const scale = (VIEW / Math.min(s.img.naturalWidth, s.img.naturalHeight)) * s.zoom * k;
  const [w, h] = [s.img.naturalWidth * scale, s.img.naturalHeight * scale];
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(s.img, canvas.width / 2 + s.x * k - w / 2, canvas.height / 2 + s.y * k - h / 2, w, h);
}
// الصورة متطلعش برّه الدايرة - the image never leaves the circle
function inside(s: Shot): Shot {
  const scale = (VIEW / Math.min(s.img.naturalWidth, s.img.naturalHeight)) * s.zoom;
  const lim = (size: number) => Math.abs(size * scale - VIEW) / 2;
  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  return { ...s, x: clamp(s.x, lim(s.img.naturalWidth)), y: clamp(s.y, lim(s.img.naturalHeight)) };
}

function Cropper({ img, onDone, onCancel }: { img: HTMLImageElement; onDone: (url: string) => void; onCancel: () => void }) {
  const [shot, setShot] = useState<Shot>({ img, zoom: 1, x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const low = LOW(img);
  useEffect(() => {
    if (canvas.current) draw(canvas.current, shot, "#ffffff");
  }, [shot]);
  const zoomTo = useCallback((z: (now: number) => number) => setShot((s) => {
    const zoom = Math.max(low, Math.min(5, z(s.zoom)));
    return inside({ ...s, zoom, x: (s.x * zoom) / s.zoom, y: (s.y * zoom) / s.zoom });
  }), [low]);
  // عجلة الماوس (passive: false عشان الصفحة متتزحلقش) - the mouse wheel (passive: false so the page doesn't scroll)
  useEffect(() => {
    const el = canvas.current;
    const wheel = (e: WheelEvent) => (e.preventDefault(), zoomTo((z) => z * (e.deltaY < 0 ? 1.08 : 0.93)));
    el?.addEventListener("wheel", wheel, { passive: false });
    return () => el?.removeEventListener("wheel", wheel);
  }, [zoomTo]);
  const move = (e: React.PointerEvent) => {
    const now = fingers.current;
    const old = now.get(e.pointerId);
    if (!old) return;
    const k = VIEW / (canvas.current?.getBoundingClientRect().width || VIEW);
    const other = Array.from(now.entries()).find(([id]) => id !== e.pointerId)?.[1];
    const next = { x: e.clientX, y: e.clientY };
    if (other) {
      const [a, b] = [Math.hypot(old.x - other.x, old.y - other.y), Math.hypot(next.x - other.x, next.y - other.y)];
      if (a > 0) zoomTo((z) => (z * b) / a);
    } else setShot((s) => inside({ ...s, x: s.x + (next.x - old.x) * k, y: s.y + (next.y - old.y) * k }));
    now.set(e.pointerId, next);
  };
  const up = (e: React.PointerEvent) => void fingers.current.delete(e.pointerId);
  const done = () => {
    try {
      const out = canvasOf(OUT);
      draw(out, shot, "#ffffff");
      onDone(toSmall(out));
    } catch (e) {
      setError(e instanceof Error ? e.message : "جرب صورة تانية");
    }
  };
  return (
    <div className="flex flex-col items-center gap-3" data-cropper>
      <canvas
        ref={canvas} width={VIEW * 2} height={VIEW * 2} style={{ width: VIEW, height: VIEW, touchAction: "none" }} aria-label="حرّك الصورة جوه الدايرة"
        onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }))}
        onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        className="cursor-grab rounded-full border-4 border-brandOrange/70 bg-white active:cursor-grabbing"
      />
      <p className="text-[14px] text-gray-400">اسحب الصورة، وكبّر أو صغّر</p>
      <div className="flex w-full max-w-[320px] items-center gap-2" dir="ltr">
        <button type="button" onClick={() => zoomTo((z) => z / 1.15)} aria-label="صغّر" className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-cardBorder text-[22px] font-bold text-white">−</button>
        <input type="range" min={low} max={5} step={0.01} value={shot.zoom} onChange={(e) => zoomTo(() => Number(e.target.value))} aria-label="التكبير" className="h-11 min-w-0 flex-1 accent-orange-500" />
        <button type="button" onClick={() => zoomTo((z) => z * 1.15)} aria-label="كبّر" className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-cardBorder text-[22px] font-bold text-white">+</button>
      </div>
      {error && <p role="alert" className="text-[14px] font-bold text-statusRed">{error}</p>}
      <div className="flex w-full max-w-[320px] gap-2">
        <button type="button" onClick={done} className={`${btnMain} min-h-[44px] flex-1`}>✅ تمام</button>
        <button type="button" onClick={onCancel} className={`${btnPlain} min-h-[44px] flex-1`}>رجوع</button>
      </div>
    </div>
  );
}

const GROUPS: { id: AvatarGroup; title: string }[] = [{ id: "animals", title: "🐾 حيوانات" }, { id: "people", title: "🧑 شخصيات" }, { id: "faces", title: "😄 وشوش" }];
function Avatars({ onDone, onCancel }: { onDone: (url: string) => void; onCancel: () => void }) {
  const [picked, setPicked] = useState<AvatarArt | null>(null);
  const [bg, setBg] = useState<string | null>(null); // null = لون كل رسمة - null = each drawing's own color
  const [error, setError] = useState<string | null>(null);
  const done = async () => {
    if (!picked) return;
    try {
      const out = canvasOf(OUT);
      out.getContext("2d")!.drawImage(await loadImage(avatarUrl(picked, bg ?? picked.bg)), 0, 0, OUT, OUT);
      onDone(toSmall(out));
    } catch {
      setError("المتصفح ده مش قادر يجهز الأفاتار — جرب متصفح تاني");
    }
  };
  return (
    <div className="flex flex-col gap-3" data-avatars>
      <div className="flex flex-wrap items-center justify-center gap-2" role="radiogroup" aria-label="لون الخلفية">
        {AVATAR_COLORS.map((x) => (
          <button key={x} type="button" role="radio" aria-checked={bg === x} aria-label={`لون الخلفية ${x}`} onClick={() => setBg(bg === x ? null : x)} style={{ background: x }} className={`h-8 w-8 rounded-full border-2 max-[1023px]:h-10 max-[1023px]:w-10 ${bg === x ? "border-white ring-2 ring-brandOrange" : "border-black/30"}`} />
        ))}
      </div>
      {GROUPS.map((g) => (
        <section key={g.id}>
          <h4 className="mb-1.5 text-[15px] font-extrabold text-gray-300">{g.title}</h4>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(68px,1fr))] gap-2">
            {AVATARS.filter((x) => x.group === g.id).map((x) => (
              <button key={x.id} type="button" title={x.title} aria-label={x.title} aria-pressed={picked?.id === x.id} data-avatar={x.id} onClick={() => setPicked(x)} className={`aspect-square overflow-hidden rounded-full border-[3px] transition-transform active:scale-95 ${picked?.id === x.id ? "scale-105 border-brandOrange" : "border-transparent hover:border-cardBorder"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={avatarUrl(x, bg ?? x.bg)} alt="" draggable={false} className="h-full w-full" />
              </button>
            ))}
          </div>
        </section>
      ))}
      {error && <p role="alert" className="text-[14px] font-bold text-statusRed">{error}</p>}
      <div className="sticky -bottom-4 -mx-4 -mb-4 flex items-center gap-2 border-t border-cardBorder bg-card px-4 py-3">
        <button type="button" onClick={() => void done()} disabled={!picked} className={`${btnMain} min-h-[44px] flex-1`}>{picked ? `✅ اختار ${picked.title}` : "اختار رسمة"}</button>
        <button type="button" onClick={onCancel} className={`${btnPlain} min-h-[44px]`}>رجوع</button>
      </div>
    </div>
  );
}

export type PickMode = "photo" | "avatar";
// بيبدأ بالزراير، وبعد الاختيار onPick بالصورة. onMode = بيقول لصاحبه إنه في خطوة جوّه - starts as buttons; onPick gets the image. onMode tells the owner a step is open
export default function PhotoPicker({ onPick, onMode, disabled = false, extra }: { onPick: (dataUrl: string) => void; onMode?: (mode: PickMode | null) => void; disabled?: boolean; extra?: React.ReactNode }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [avatars, setAvatars] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const step = (mode: PickMode | null, image: HTMLImageElement | null = null) => {
    setImg(image);
    setAvatars(mode === "avatar");
    onMode?.(mode);
  };
  const open = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const url = URL.createObjectURL(file);
    try {
      step("photo", await loadImage(url));
    } catch {
      setError("الملف ده مش صورة مدعومة");
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  const pick = (url: string) => (step(null), onPick(url));
  if (img) return <Cropper img={img} onDone={pick} onCancel={() => step(null)} />;
  if (avatars) return <Avatars onDone={pick} onCancel={() => step(null)} />;
  const input = (ref: React.RefObject<HTMLInputElement>, more: Record<string, string> = {}) => (
    <input ref={ref} type="file" accept="image/*" hidden {...more} onChange={(e) => (void open(e.target.files?.[0]), (e.target.value = ""))} />
  );
  return (
    <div className="flex flex-col items-center gap-2">
      {input(gallery)}
      {input(camera, { capture: "user" })}
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" disabled={disabled} onClick={() => gallery.current?.click()} className={`${btnPlain} min-h-[44px]`}>🖼️ ارفع صورة</button>
        <button type="button" disabled={disabled} onClick={() => camera.current?.click()} className={`${btnPlain} min-h-[44px] [@media(hover:hover)]:hidden`}>📷 الكاميرا</button>
        <button type="button" disabled={disabled} onClick={() => step("avatar")} className={`${btnPlain} min-h-[44px]`}>🎨 اختار أفاتار</button>
        {extra}
      </div>
      {error && <p role="alert" className="text-[14px] font-bold text-statusRed">{error}</p>}
    </div>
  );
}
