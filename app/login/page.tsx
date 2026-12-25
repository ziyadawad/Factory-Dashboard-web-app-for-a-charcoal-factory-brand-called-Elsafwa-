"use client";
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

// 🔑 الدخول: اسم المستخدم + كلمة المرور (+ افتكرني). بعد الدخول أول شاشة مسموحة للمستخدم
// Sign in: username + password (+ remember me). After it, the user's first allowed screen
export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password, remember }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string; home?: string };
      if (response.ok) {
        // تحميل كامل عشان الصفحة تتبني بصلاحيات المستخدم - a full load so the page is built with the user's permissions
        window.location.href = typeof body.home === "string" && body.home.startsWith("/") ? body.home : "/";
        return;
      }
      setError(body.error ?? "اسم المستخدم أو كلمة المرور غلط");
    } catch {
      setError("حدث خطأ — جرب تاني");
    }
    setBusy(false);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4 max-[1023px]:min-h-[100dvh]" dir="rtl">
      <div className="bg-card p-8 rounded-2xl border border-cardBorder shadow-xl w-full max-w-md max-[639px]:p-5">
        <div className="text-center mb-8">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="الصفوة" className="w-24 h-24 mx-auto mb-4" />
          <h1 className="text-3xl font-bold text-white mb-2">الصفوة</h1>
          <p className="text-gray-400">لوحة متابعة المصنع</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="username" className="block text-gray-300 mb-2">
              اسم المستخدم
            </label>
            <input
              type="text"
              id="username"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              dir="ltr"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-4 py-3 bg-background border border-cardBorder rounded-xl text-white focus:outline-none focus:border-brandOrange text-start"
              placeholder="اكتب اسم المستخدم"
              required
            />
          </div>
          <div>
            <label htmlFor="password" className="block text-gray-300 mb-2">
              كلمة المرور
            </label>
            <div className="relative">
              <input
                type={show ? "text" : "password"}
                id="password"
                name="password"
                autoComplete="current-password"
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full ps-12 pe-4 py-3 bg-background border border-cardBorder rounded-xl text-white focus:outline-none focus:border-brandOrange text-start"
                placeholder="أدخل كلمة المرور"
                required
              />
              <button
                type="button"
                onClick={() => setShow(!show)}
                className="absolute inset-y-0 start-0 px-3 grid place-items-center text-gray-400 hover:text-white"
                aria-label={show ? "اخفي كلمة المرور" : "اظهر كلمة المرور"}
                title={show ? "اخفي كلمة المرور" : "اظهر كلمة المرور"}
              >
                {show ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>
          <label className="flex items-center gap-2 text-gray-300 select-none cursor-pointer max-[1023px]:min-h-[44px] max-[1023px]:text-[16px]">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="w-4 h-4 accent-orange-500 max-[1023px]:w-5 max-[1023px]:h-5" />
            افتكرني على الجهاز ده (30 يوم)
          </label>

          {error && <p className="text-statusRed text-center text-sm" role="alert">{error}</p>}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 bg-gradient-to-r from-brandYellow via-brandOrange to-brandDeepOrange text-white font-bold rounded-xl hover:opacity-90 transition-opacity disabled:opacity-60"
          >
            {busy ? "جاري الدخول…" : "دخول"}
          </button>
        </form>
      </div>
    </div>
  );
}
