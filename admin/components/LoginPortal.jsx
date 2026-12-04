"use client";

import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import {
  ArrowRight,
  BarChart3,
  CircleAlert,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Package,
  ShieldCheck,
  ShoppingBag,
  Store,
} from "lucide-react";

axios.defaults.withCredentials = true;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const NOTICE_STORAGE_KEY = "shop_access_notice";
const DEFAULT_ACCENT = "#f75605";

// ---------- color helpers (শপের ব্র্যান্ড রং থেকে পুরো palette) ----------
function hexToRgb(hex) {
  let value = String(hex || "").replace("#", "").trim();
  if (value.length === 3) value = value.split("").map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/i.test(value)) return hexToRgb(DEFAULT_ACCENT);
  const num = parseInt(value, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance([r, g, b]) {
  const channel = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function shade([r, g, b], amount) {
  // amount < 0 → darker, > 0 → lighter
  const mix = (c) =>
    Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

function initialsOf(name = "") {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "S";
  return words
    .slice(0, 2)
    .map((w) => Array.from(w)[0])
    .join("")
    .toUpperCase();
}

function BrandMark({ brand, size = 48, rgb }) {
  const [failed, setFailed] = useState(false);
  const showLogo = brand?.logo && !failed;

  if (showLogo) {
    return (
      <div
        className="flex shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-1.5 shadow-sm ring-1 ring-black/5"
        style={{ height: size, minWidth: size, maxWidth: size * 3 }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={brand.logo}
          alt={brand.name || "Logo"}
          className="h-full w-auto max-w-full object-contain"
          onError={() => setFailed(true)}
        />
      </div>
    );
  }

  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-2xl font-bold text-white shadow-sm"
      style={{
        height: size,
        width: size,
        fontSize: size * 0.38,
        background: `linear-gradient(135deg, ${shade(rgb, 0.1)}, ${shade(rgb, -0.25)})`,
      }}
    >
      {brand?.name ? initialsOf(brand.name) : <Store size={size * 0.46} />}
    </div>
  );
}

const HIGHLIGHTS = [
  { icon: ShoppingBag, title: "অর্ডার ম্যানেজমেন্ট", text: "নতুন অর্ডার, কুরিয়ার ও পেমেন্ট এক জায়গায়" },
  { icon: Package, title: "প্রোডাক্ট ও স্টক", text: "ভ্যারিয়েন্ট, স্টক ও ক্যাটাগরি সহজে নিয়ন্ত্রণ" },
  { icon: BarChart3, title: "রিপোর্ট ও অ্যানালিটিক্স", text: "বিক্রি ও ভিজিটরের রিয়েল-টাইম চিত্র" },
];

export default function LoginPortal({
  endpoint,
  successPath,
  brand = null,
  initialSuspension = null,
}) {
  // শপ suspended / মেয়াদ শেষ — login ফর্ম বন্ধ থাকবে
  const portalBlocked = !!initialSuspension;
  const accent = brand?.accent || DEFAULT_ACCENT;
  const rgb = useMemo(() => hexToRgb(accent), [accent]);
  const rgbStr = rgb.join(",");
  // হালকা ব্র্যান্ড রঙে সাদা লেখা পড়া যায় না — তখন বাটনে গাঢ় লেখা
  const onAccent = relativeLuminance(rgb) > 0.55 ? "#0f172a" : "#ffffff";
  const brandName = brand?.name || "Shop Admin";
  const year = new Date().getFullYear();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState("");
  const [suspensionNotice, setSuspensionNotice] = useState(initialSuspension);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    try {
      const storedNotice = sessionStorage.getItem(NOTICE_STORAGE_KEY);
      if (!storedNotice) return;

      const parsedNotice = JSON.parse(storedNotice);
      if (
        parsedNotice?.errorType === "SHOP_SUSPENDED" ||
        parsedNotice?.errorType === "SHOP_PLAN_EXPIRED"
      ) {
        setSuspensionNotice(parsedNotice);
      }

      sessionStorage.removeItem(NOTICE_STORAGE_KEY);
    } catch {
      try {
        sessionStorage.removeItem(NOTICE_STORAGE_KEY);
      } catch {
        // Ignore unavailable browser storage.
      }
    }
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      await axios.post(endpoint, { email, password }, { withCredentials: true });

      // নতুন httpOnly cookie-সহ fresh request নিশ্চিত করা।
      await sleep(150);
      window.location.replace(successPath);
    } catch (err) {
      const responseData = err?.response?.data;

      if (
        responseData?.errorType === "SHOP_SUSPENDED" ||
        responseData?.errorType === "SHOP_PLAN_EXPIRED"
      ) {
        setError("");
        setSuspensionNotice(responseData);
      } else {
        setSuspensionNotice(null);
        setError(
          responseData?.message ||
            err?.message ||
            "লগইন করা যায়নি। আবার চেষ্টা করুন।",
        );
      }
      setLoading(false);
    }
  };

  const inputClass =
    "peer w-full rounded-xl border border-slate-200 bg-slate-50/60 py-3 pl-11 text-[15px] text-slate-900 placeholder-slate-400 outline-none transition " +
    "hover:border-slate-300 focus:bg-white focus:border-[var(--brand)] focus:ring-4 focus:ring-[var(--brand-ring)]";

  return (
    <main
      className="relative flex min-h-screen bg-white"
      style={{
        colorScheme: "light",
        "--brand": accent,
        "--brand-ring": `rgba(${rgbStr},0.15)`,
      }}
    >
      {/* ================= Brand panel (desktop) ================= */}
      <aside
        className="relative hidden w-[46%] max-w-[680px] flex-col justify-between overflow-hidden p-10 text-white lg:flex xl:p-14"
        style={{
          background: `linear-gradient(155deg, ${shade(rgb, -0.55)} 0%, ${shade(rgb, -0.72)} 55%, #0b1120 100%)`,
        }}
      >
        {/* ambient glow + grid */}
        <div
          className="pointer-events-none absolute -right-32 -top-32 h-[28rem] w-[28rem] rounded-full blur-3xl"
          style={{ background: `rgba(${rgbStr},0.45)` }}
        />
        <div
          className="pointer-events-none absolute -bottom-40 -left-24 h-[24rem] w-[24rem] rounded-full blur-3xl"
          style={{ background: `rgba(${rgbStr},0.25)` }}
        />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.6) 1px, transparent 1px)",
            backgroundSize: "44px 44px",
            maskImage: "radial-gradient(ellipse at 30% 40%, black 30%, transparent 75%)",
            WebkitMaskImage: "radial-gradient(ellipse at 30% 40%, black 30%, transparent 75%)",
          }}
        />

        {/* top: brand */}
        <div className="relative flex items-center gap-3.5">
          <BrandMark brand={brand} size={48} rgb={rgb} />
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold leading-tight">{brandName}</p>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-white/55">
              Admin Console
            </p>
          </div>
        </div>

        {/* middle: headline + highlights */}
        <div className="relative max-w-md">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-white/80 backdrop-blur"
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: accent }} />
            ব্যবসা পরিচালনার ড্যাশবোর্ড
          </span>
          <h2 className="mt-5 text-[2.1rem] font-bold leading-[1.25] tracking-tight xl:text-[2.4rem]">
            {brand?.name ? (
              <>
                <span style={{ color: shade(rgb, 0.45) }}>{brand.name}</span>
                <br />
                এর পুরো নিয়ন্ত্রণ এক জায়গায়।
              </>
            ) : (
              <>আপনার শপ, আপনার নিয়ন্ত্রণে।</>
            )}
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-white/65">
            অর্ডার, প্রোডাক্ট, গ্রাহক আর রিপোর্ট — সবকিছু একটি নিরাপদ
            ড্যাশবোর্ড থেকে দ্রুত ও সহজে ম্যানেজ করুন।
          </p>

          <ul className="mt-9 space-y-3">
            {HIGHLIGHTS.map(({ icon: Icon, title, text }) => (
              <li
                key={title}
                className="flex items-start gap-3.5 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 backdrop-blur-sm"
              >
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={{ background: `rgba(${rgbStr},0.18)`, color: shade(rgb, 0.5) }}
                >
                  <Icon size={19} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="mt-0.5 block text-[13px] text-white/55">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* bottom */}
        <div className="relative flex items-center justify-between text-xs text-white/45">
          <span>© {year} {brandName}</span>
          <span className="flex items-center gap-1.5">
            <ShieldCheck size={14} />
            End-to-end secured session
          </span>
        </div>
      </aside>

      {/* ================= Form panel ================= */}
      <section className="relative flex flex-1 flex-col">
        {/* soft brand wash (mobile + desktop) */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-72 lg:hidden"
          style={{
            background: `radial-gradient(ellipse at 50% -10%, rgba(${rgbStr},0.18), transparent 70%)`,
          }}
        />

        <div className="relative flex flex-1 items-center justify-center px-5 py-12 sm:px-8">
          <div className="w-full max-w-[420px]">
            {/* brand header (mobile) */}
            <div className="mb-8 flex flex-col items-center text-center lg:hidden">
              <BrandMark brand={brand} size={60} rgb={rgb} />
              <p className="mt-3 text-lg font-semibold text-slate-900">{brandName}</p>
              <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-slate-400">
                Admin Console
              </p>
            </div>

            <div className="mb-8">
              <h1 className="text-[1.75rem] font-bold tracking-tight text-slate-900">
                আবার স্বাগতম 👋
              </h1>
              <p className="mt-2 text-[15px] text-slate-500">
                {brand?.name ? (
                  <>
                    <span className="font-medium text-slate-700">{brand.name}</span>{" "}
                    এর admin প্যানেলে সাইন ইন করুন
                  </>
                ) : (
                  "আপনার শপ ম্যানেজ করতে সাইন ইন করুন"
                )}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
              >
                <CircleAlert className="mt-0.5 shrink-0" size={17} />
                <span>{error}</span>
              </div>
            )}

            {suspensionNotice && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-red-200 bg-gradient-to-br from-red-50 to-white p-4 text-red-900"
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-600">
                    <CircleAlert size={19} />
                  </span>
                  <div className="min-w-0">
                    <h2 className="font-semibold text-red-700">
                      {suspensionNotice?.errorType === "SHOP_PLAN_EXPIRED"
                        ? "প্ল্যানের মেয়াদ শেষ"
                        : "শপ সাসপেন্ড করা হয়েছে"}
                    </h2>
                    <p className="mt-1 text-sm">
                      {suspensionNotice?.suspension?.shopName || "আপনার শপ"}{" "}
                      {suspensionNotice?.errorType === "SHOP_PLAN_EXPIRED"
                        ? "এর প্ল্যানের মেয়াদ শেষ হয়ে গেছে।"
                        : "বর্তমানে সাসপেন্ড করা আছে।"}
                    </p>
                    <p className="mt-2 text-sm font-medium text-red-700">
                      {suspensionNotice?.contactMessage ||
                        "অনুগ্রহ করে অতি দ্রুত Developer-এর সাথে যোগাযোগ করুন।"}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {!portalBlocked && (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label htmlFor="login-email" className="mb-1.5 block text-sm font-medium text-slate-700">
                  ইমেইল
                </label>
                <div className="relative">
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    autoFocus
                    placeholder="you@example.com"
                    className={`${inputClass} pr-4`}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                  />
                  <Mail
                    className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 transition peer-focus:text-[var(--brand)]"
                    size={18}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-password" className="mb-1.5 block text-sm font-medium text-slate-700">
                  পাসওয়ার্ড
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPass ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="••••••••"
                    className={`${inputClass} pr-12`}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                  <Lock
                    className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 transition peer-focus:text-[var(--brand)]"
                    size={18}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((value) => !value)}
                    className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                    aria-label={showPass ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখুন"}
                  >
                    {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="group relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl py-3.5 text-[15px] font-semibold shadow-lg transition hover:brightness-[1.06] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70"
                style={{
                  background: `linear-gradient(135deg, ${accent}, ${shade(rgb, -0.18)})`,
                  color: onAccent,
                  boxShadow: `0 12px 28px -12px rgba(${rgbStr},0.65)`,
                }}
              >
                {loading ? (
                  <>
                    <Loader2 className="animate-spin" size={18} />
                    সাইন ইন হচ্ছে...
                  </>
                ) : (
                  <>
                    সাইন ইন
                    <ArrowRight size={18} className="transition group-hover:translate-x-0.5" />
                  </>
                )}
              </button>
            </form>
            )}

            <div className="mt-8 flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3 text-xs text-slate-500">
              <ShieldCheck size={16} className="shrink-0" style={{ color: accent }} />
              <span>
                আপনার সেশন এনক্রিপ্টেড ও সুরক্ষিত। পাসওয়ার্ড ভুলে গেলে শপ
                owner বা সাপোর্টের সাথে যোগাযোগ করুন।
              </span>
            </div>
          </div>
        </div>

        <p className="relative pb-6 text-center text-xs text-slate-400 lg:hidden">
          © {year} {brandName}
        </p>
      </section>
    </main>
  );
}
