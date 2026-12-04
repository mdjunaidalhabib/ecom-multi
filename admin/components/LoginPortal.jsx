"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CircleAlert,
  Eye,
  EyeOff,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Package,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  TrendingUp,
} from "lucide-react";
import { getShopPublicUrl } from "../lib/shopUrl";
import LoginInstallCard from "./pwa/LoginInstallCard";

const NOTICE_STORAGE_KEY = "shop_access_notice";
const DEFAULT_ACCENT = "#f75605";
// এর বেশি চওড়া (width / height) লোগোকে "wordmark" ধরা হয় — যেখানে নাম লোগোর ভেতরেই থাকে
const WIDE_LOGO_RATIO = 1.6;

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

// ---------- logo: আকার (চওড়া wordmark নাকি চৌকো icon) মেপে সঠিকভাবে দেখানো ----------
function useLogoInfo(src) {
  const [info, setInfo] = useState({ src: null, status: "loading", ratio: 1 });

  useEffect(() => {
    if (!src) return undefined;
    let alive = true;
    const img = new window.Image();
    img.onload = () => {
      if (!alive) return;
      const { naturalWidth: w, naturalHeight: h } = img;
      // কিছু SVG-র intrinsic size থাকে না — তখন wordmark ধরে নেওয়া নিরাপদ
      setInfo({ src, status: "ok", ratio: w && h ? w / h : WIDE_LOGO_RATIO + 1 });
    };
    img.onerror = () => alive && setInfo({ src, status: "error", ratio: 1 });
    img.src = src;
    return () => {
      alive = false;
    };
  }, [src]);

  if (!src) return { status: "none", wide: false };
  if (info.src !== src) return { status: "loading", wide: false };
  return { status: info.status, wide: info.status === "ok" && info.ratio > WIDE_LOGO_RATIO };
}

/**
 * tone="panel" → ডেস্কটপের বাম brand panel-এ (সারিতে, কমপ্যাক্ট)
 * tone="light" → মোবাইলে ফর্মের উপরে (মাঝখানে, বড়)
 */
function BrandLogo({ brand, logo, rgb, tone = "light" }) {
  const panel = tone === "panel";

  if (logo.status === "loading") {
    return (
      <div
        className={`animate-pulse rounded-2xl ${panel ? "bg-orange-100" : "bg-slate-100"}`}
        style={{ height: panel ? 52 : 72, width: panel ? 52 : 72 }}
      />
    );
  }

  if (logo.status === "ok" && logo.wide) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={brand.logo}
        alt={brand.name || "Logo"}
        className={`block w-auto object-contain ${
          panel ? "h-10 max-w-[210px]" : "h-11 max-w-[230px]"
        }`}
        draggable={false}
      />
    );
  }

  if (logo.status === "ok") {
    // চৌকো লোগো পুরো tile জুড়ে — চারপাশে কোনো সাদা ফাঁকা থাকে না
    return (
      <div
        className={`shrink-0 overflow-hidden bg-white ring-1 ring-black/5 ${
          panel
            ? "h-[52px] w-[52px] rounded-2xl shadow-[0_10px_24px_-12px_rgba(194,65,12,0.5)]"
            : "h-[72px] w-[72px] rounded-[20px] shadow-[0_12px_30px_-14px_rgba(15,23,42,0.35)]"
        }`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={brand.logo}
          alt={brand.name || "Logo"}
          className="block h-full w-full object-cover"
          draggable={false}
        />
      </div>
    );
  }

  // লোগো নেই / লোড হয়নি → নামের আদ্যক্ষর দিয়ে monogram
  const size = panel ? 52 : 72;
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-2xl font-bold text-white shadow-sm"
      style={{
        height: size,
        width: size,
        fontSize: size * 0.36,
        background: `linear-gradient(135deg, ${shade(rgb, 0.12)}, ${shade(rgb, -0.3)})`,
      }}
    >
      {brand?.name ? initialsOf(brand.name) : <Store size={size * 0.44} />}
    </div>
  );
}

/** লোগো + (দরকার হলে) শপের নাম। wordmark লোগোতে নাম আবার লেখা হয় না। */
function BrandLockup({ brand, logo, rgb, brandName, tone }) {
  const panel = tone === "panel";
  const showName = !(logo.status === "ok" && logo.wide);
  const label = (
    <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">
      Admin Console
    </p>
  );

  if (!showName) {
    return (
      <div className={`flex flex-col gap-2.5 ${panel ? "items-start" : "items-center"}`}>
        <BrandLogo brand={brand} logo={logo} rgb={rgb} tone={tone} />
        {label}
      </div>
    );
  }

  return (
    <div className={`flex items-center gap-3.5 ${panel ? "" : "flex-col text-center sm:gap-3"}`}>
      <BrandLogo brand={brand} logo={logo} rgb={rgb} tone={tone} />
      <div className="min-w-0">
        <p className="truncate text-lg font-bold leading-tight text-slate-900">{brandName}</p>
        <div className="mt-1">{label}</div>
      </div>
    </div>
  );
}

/** ব্রাউজারের ভেতরে ছোট লোগো */
function MiniLogo({ brand, logo, rgb }) {
  if (logo.status === "ok") {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={brand.logo}
        alt=""
        className={`block object-contain ${logo.wide ? "h-5 w-auto max-w-[90px]" : "h-6 w-6 rounded-md object-cover"}`}
        draggable={false}
      />
    );
  }
  return (
    <span
      className="flex h-6 w-6 items-center justify-center rounded-md text-[10px] font-bold text-white"
      style={{ background: shade(rgb, -0.1) }}
    >
      {initialsOf(brand?.name || "S")}
    </span>
  );
}

const PRODUCT_TINTS = [
  "from-orange-200 to-amber-100",
  "from-rose-200 to-orange-100",
  "from-amber-200 to-yellow-100",
  "from-orange-100 to-rose-100",
];

/**
 * শপের ওয়েবসাইটের ছোট "প্রিভিউ" — ক্লিক করলে নতুন ট্যাবে আসল ওয়েবসাইট খোলে।
 * এটা আলংকারিক mockup, শপের আসল কনটেন্ট নয়।
 */
function StorefrontPreview({ brand, logo, rgb, storeUrl, storeHost, brandName }) {
  const Wrapper = storeUrl ? "a" : "div";
  const linkProps = storeUrl
    ? {
        href: storeUrl,
        target: "_blank",
        rel: "noopener noreferrer",
        "aria-label": `${brandName} এর ওয়েবসাইট নতুন ট্যাবে দেখুন`,
      }
    : {};

  return (
    <div className="relative mx-auto w-full max-w-[440px] xl:max-w-[470px] [@media(max-height:820px)]:max-w-[360px]">
      <Wrapper
        {...linkProps}
        className="group relative block overflow-hidden rounded-2xl bg-white shadow-[0_40px_80px_-40px_rgba(154,52,18,0.45),0_0_0_1px_rgba(124,45,18,0.08)] transition duration-300 hover:-translate-y-1 hover:shadow-[0_50px_90px_-40px_rgba(154,52,18,0.55),0_0_0_1px_rgba(124,45,18,0.12)]"
      >
        {/* browser chrome */}
        <div className="flex items-center gap-3 border-b border-slate-100 bg-slate-50/80 px-4 py-2.5">
          <span className="flex gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
          </span>
          <span className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md bg-white px-2.5 py-1 text-[11px] text-slate-500 ring-1 ring-slate-200/80">
            <Lock size={10} className="shrink-0 text-emerald-600" />
            <span className="truncate">{storeHost}</span>
          </span>
          {storeUrl && <ExternalLink size={14} className="shrink-0 text-slate-400" />}
        </div>

        {/* page */}
        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <span className="flex min-w-0 items-center gap-2">
              <MiniLogo brand={brand} logo={logo} rgb={rgb} />
              {!(logo.status === "ok" && logo.wide) && (
                <span className="truncate text-xs font-bold text-slate-800">{brandName}</span>
              )}
            </span>
            <span className="flex items-center gap-2.5">
              <span className="h-1.5 w-8 rounded-full bg-slate-200" />
              <span className="h-1.5 w-8 rounded-full bg-slate-200" />
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-orange-50 text-orange-600">
                <ShoppingCart size={12} />
              </span>
            </span>
          </div>

          <div className="relative overflow-hidden rounded-xl bg-gradient-to-r from-orange-500 to-amber-400 p-4">
            <div className="absolute -right-6 -top-8 h-28 w-28 rounded-full bg-white/15" />
            <div className="absolute -bottom-10 right-10 h-24 w-24 rounded-full bg-white/10" />
            <div className="relative space-y-1.5">
              <span className="block h-2 w-28 rounded-full bg-white/90" />
              <span className="block h-1.5 w-40 rounded-full bg-white/60" />
              <span className="mt-2.5 inline-block rounded-full bg-white px-3 py-1 text-[10px] font-bold text-orange-600">
                শপ করুন
              </span>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2.5">
            {PRODUCT_TINTS.map((tint) => (
              <div key={tint} className="space-y-1.5">
                <div className={`aspect-square rounded-lg bg-gradient-to-br ${tint}`} />
                <span className="block h-1.5 w-4/5 rounded-full bg-slate-200" />
                <span className="block h-1.5 w-1/2 rounded-full bg-orange-200" />
              </div>
            ))}
          </div>
        </div>

        {/* hover overlay */}
        {storeUrl && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-900/0 opacity-0 transition duration-300 group-hover:bg-slate-900/25 group-hover:opacity-100">
            <span className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-900 shadow-xl">
              ওয়েবসাইট দেখুন
              <ArrowUpRight size={16} className="text-orange-600" />
            </span>
          </div>
        )}
      </Wrapper>

      {/* floating: নতুন অর্ডার */}
      <div className="pointer-events-none absolute -right-5 -top-6 flex items-center gap-2.5 rounded-xl bg-white px-3 py-2.5 shadow-[0_16px_40px_-16px_rgba(15,23,42,0.35)] ring-1 ring-slate-900/5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
          <ShoppingBag size={15} />
        </span>
        <span>
          <span className="block text-xs font-semibold text-slate-900">নতুন অর্ডার</span>
          <span className="block text-[10px] text-slate-500">সাথে সাথে নোটিফিকেশন</span>
        </span>
      </div>

      {/* floating: বিক্রির চিত্র */}
      <div className="pointer-events-none absolute -bottom-7 -left-6 w-44 rounded-xl bg-white p-3 shadow-[0_16px_40px_-16px_rgba(15,23,42,0.35)] ring-1 ring-slate-900/5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-900">বিক্রির চিত্র</span>
          <span className="flex h-5 w-5 items-center justify-center rounded-md bg-orange-50 text-orange-600">
            <TrendingUp size={12} />
          </span>
        </div>
        <svg viewBox="0 0 160 44" className="mt-2 h-10 w-full" aria-hidden="true">
          <defs>
            <linearGradient id="loginSpark" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f97316" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#f97316" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M0 36 C 18 34, 26 26, 42 28 S 70 18, 86 22 S 116 8, 132 12 S 152 4, 160 6 L160 44 L0 44 Z"
            fill="url(#loginSpark)"
          />
          <path
            d="M0 36 C 18 34, 26 26, 42 28 S 70 18, 86 22 S 116 8, 132 12 S 152 4, 160 6"
            fill="none"
            stroke="#f97316"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      </div>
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
  // লগইন পেজের action রং সব শপে একই (কমলা) — শপের পরিচয় দেখায় লোগো ও নাম
  const accent = DEFAULT_ACCENT;
  const rgb = useMemo(() => hexToRgb(accent), [accent]);
  const rgbStr = rgb.join(",");
  // হালকা ব্র্যান্ড রঙে সাদা লেখা পড়া যায় না — তখন বাটনে গাঢ় লেখা
  const onAccent = relativeLuminance(rgb) > 0.55 ? "#0f172a" : "#ffffff";
  const brandName = brand?.name || "Shop Admin";
  const year = new Date().getFullYear();
  const logo = useLogoInfo(brand?.logo || "");
  // শপের পাবলিক ওয়েবসাইট (custom domain live থাকলে সেটা, নাহলে /shop/<slug>)
  const storeUrl = brand ? getShopPublicUrl(brand) : "";
  const storeHost = useMemo(() => {
    if (!storeUrl) return "your-shop.com";
    try {
      const u = new URL(storeUrl);
      return (u.host + u.pathname).replace(/\/$/, "");
    } catch {
      return storeUrl;
    }
  }, [storeUrl]);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [capsOn, setCapsOn] = useState(false);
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
      // ⚡ axios-এর বদলে native fetch — login পেজের JS bundle ছোট হয়।
      // Set-Cookie রেসপন্স আসার সাথে সাথেই ব্রাউজারে বসে যায়, তাই আগের
      // ১৫০ms অপেক্ষার দরকার নেই।
      const res = await fetch(endpoint, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ email, password }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const httpError = new Error(data?.message || `Request failed (${res.status})`);
        httpError.response = { status: res.status, data };
        throw httpError;
      }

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

  const detectCaps = (event) => {
    if (typeof event.getModifierState === "function") {
      setCapsOn(event.getModifierState("CapsLock"));
    }
  };

  const inputClass =
    "peer h-12 w-full rounded-xl border border-slate-200 bg-white pl-11 text-[15px] text-slate-900 placeholder-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] outline-none transition " +
    "hover:border-slate-300 focus:border-[var(--brand)] focus:ring-4 focus:ring-[var(--brand-ring)]";

  return (
    <main
      className="relative flex min-h-screen bg-white"
      style={{
        colorScheme: "light",
        "--brand": accent,
        "--brand-ring": `rgba(${rgbStr},0.14)`,
      }}
    >
      {/* ================= Brand panel (desktop) ================= */}
      <aside
        className="relative m-3 hidden w-[calc(50%-1.5rem)] min-w-0 flex-none flex-col overflow-hidden rounded-[28px] p-10 ring-1 ring-orange-900/[0.06] lg:flex xl:p-12 [@media(max-height:820px)]:py-8"
        style={{
          background:
            "radial-gradient(110% 70% at 100% 0%, rgba(251,146,60,0.26), transparent 58%), radial-gradient(90% 60% at 0% 100%, rgba(253,186,116,0.32), transparent 62%), #fff8f1",
        }}
      >
        {/* dot texture */}
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            backgroundImage: "radial-gradient(rgba(154,52,18,0.14) 1px, transparent 1px)",
            backgroundSize: "20px 20px",
            maskImage: "radial-gradient(ellipse at 70% 60%, black 10%, transparent 65%)",
            WebkitMaskImage: "radial-gradient(ellipse at 70% 60%, black 10%, transparent 65%)",
          }}
        />

        {/* top: brand + ওয়েবসাইট লিংক */}
        <div className="login-rise relative flex items-start justify-between gap-4">
          <BrandLockup brand={brand} logo={logo} rgb={rgb} brandName={brandName} tone="panel" />
          {storeUrl && (
            <a
              href={storeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-800 shadow-sm ring-1 ring-slate-900/10 transition hover:text-orange-600 hover:ring-orange-300"
            >
              <Globe size={15} className="text-orange-600" />
              ওয়েবসাইট দেখুন
              <ArrowUpRight
                size={15}
                className="transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
              />
            </a>
          )}
        </div>

        {/* headline */}
        <div className="login-rise relative mt-12 max-w-xl [@media(max-height:820px)]:mt-7" style={{ animationDelay: "80ms" }}>
          <h2 className="text-[2.1rem] font-bold leading-[1.25] tracking-tight text-slate-900 xl:text-[2.4rem] [@media(max-height:820px)]:text-[1.85rem]">
            {brand?.name ? (
              <>
                <span className="text-orange-600">{brand.name}</span> এর পুরো নিয়ন্ত্রণ,
                <br />
                এক জায়গায়।
              </>
            ) : (
              <>আপনার শপ, আপনার নিয়ন্ত্রণে।</>
            )}
          </h2>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-slate-600 [@media(max-height:820px)]:mt-3 [@media(max-height:820px)]:text-sm">
            অর্ডার, প্রোডাক্ট, গ্রাহক আর রিপোর্ট — সবকিছু একটি নিরাপদ ড্যাশবোর্ড
            থেকে দ্রুত ও সহজে ম্যানেজ করুন।
          </p>
        </div>

        {/* visual: শপের ওয়েবসাইট প্রিভিউ */}
        <div
          className="login-rise relative flex flex-1 items-center justify-center py-12 [@media(max-height:820px)]:py-8"
          style={{ animationDelay: "160ms" }}
        >
          <StorefrontPreview
            brand={brand}
            logo={logo}
            rgb={rgb}
            storeUrl={storeUrl}
            storeHost={storeHost}
            brandName={brandName}
          />
        </div>

        {/* features */}
        <ul className="relative flex flex-wrap gap-2.5 [@media(max-height:740px)]:hidden">
          {HIGHLIGHTS.map(({ icon: Icon, title }) => (
            <li
              key={title}
              className="inline-flex items-center gap-2 rounded-full bg-white/80 py-1.5 pl-1.5 pr-3.5 text-[13px] font-medium text-slate-700 shadow-sm ring-1 ring-slate-900/[0.06] backdrop-blur"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-orange-100 text-orange-600">
                <Icon size={13} strokeWidth={2.4} />
              </span>
              {title}
            </li>
          ))}
        </ul>

        {/* bottom */}
        <div className="relative mt-6 flex items-center justify-between border-t border-orange-900/10 pt-5 text-xs text-slate-500">
          <span>© {year} {brandName}</span>
          <span className="flex items-center gap-1.5">
            <ShieldCheck size={14} className="text-emerald-600" />
            End-to-end secured session
          </span>
        </div>
      </aside>

      {/* ================= Form panel ================= */}
      <section className="relative flex w-full min-w-0 flex-col overflow-hidden lg:w-1/2 lg:flex-none">
        {/* soft brand wash + dot texture */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-80"
          style={{
            background: `radial-gradient(ellipse at 50% -20%, rgba(${rgbStr},0.14), transparent 70%)`,
          }}
        />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.35]"
          style={{
            backgroundImage: "radial-gradient(rgba(148,163,184,0.35) 1px, transparent 1px)",
            backgroundSize: "22px 22px",
            maskImage: "radial-gradient(ellipse at 50% 0%, black 0%, transparent 60%)",
            WebkitMaskImage: "radial-gradient(ellipse at 50% 0%, black 0%, transparent 60%)",
          }}
        />

        <div className="relative flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
          <div className="login-rise w-full max-w-[420px]" style={{ animationDelay: "120ms" }}>
            {/* brand header (mobile / tablet) */}
            <div className="mb-8 flex justify-center lg:hidden">
              <BrandLockup brand={brand} logo={logo} rgb={rgb} brandName={brandName} tone="light" />
            </div>

            <div className="rounded-3xl border border-slate-200/70 bg-white/90 p-6 shadow-[0_24px_60px_-28px_rgba(15,23,42,0.25)] backdrop-blur-sm sm:p-8 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none lg:backdrop-blur-none">
              <div className="mb-7">
                <span
                  className="mb-5 hidden h-11 w-11 items-center justify-center rounded-xl lg:flex"
                  style={{ background: `rgba(${rgbStr},0.1)`, color: accent }}
                >
                  <KeyRound size={20} />
                </span>
                <h1 className="text-[1.65rem] font-bold tracking-tight text-slate-900 sm:text-[1.8rem]">
                  সাইন ইন করুন
                </h1>
                <p className="mt-2 text-[15px] leading-relaxed text-slate-500">
                  {brand?.name ? (
                    <>
                      <span className="font-medium text-slate-700">{brand.name}</span>{" "}
                      এর admin প্যানেলে প্রবেশ করতে আপনার তথ্য দিন
                    </>
                  ) : (
                    "আপনার শপ ম্যানেজ করতে অ্যাকাউন্টে প্রবেশ করুন"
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
                    <label
                      htmlFor="login-email"
                      className="mb-1.5 block text-sm font-medium text-slate-700"
                    >
                      ইমেইল ঠিকানা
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
                    <label
                      htmlFor="login-password"
                      className="mb-1.5 block text-sm font-medium text-slate-700"
                    >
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
                        onKeyDown={detectCaps}
                        onKeyUp={detectCaps}
                        onBlur={() => setCapsOn(false)}
                        required
                      />
                      <Lock
                        className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 transition peer-focus:text-[var(--brand)]"
                        size={18}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((value) => !value)}
                        className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                        aria-label={showPass ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখুন"}
                      >
                        {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                    {capsOn && (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-amber-600">
                        <CircleAlert size={13} />
                        Caps Lock চালু আছে
                      </p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="group relative mt-2 flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-xl text-[15px] font-semibold transition hover:brightness-[1.06] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70"
                    style={{
                      background: `linear-gradient(180deg, ${shade(rgb, 0.08)}, ${shade(rgb, -0.12)})`,
                      color: onAccent,
                      boxShadow: `inset 0 1px 0 rgba(255,255,255,0.22), 0 1px 2px rgba(15,23,42,0.15), 0 10px 24px -10px rgba(${rgbStr},0.7)`,
                    }}
                  >
                    {/* hover shine */}
                    <span className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 -skew-x-12 bg-white/20 opacity-0 blur-sm transition-all duration-700 group-hover:left-[110%] group-hover:opacity-100" />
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

              <div className="mt-7 flex items-start gap-3 border-t border-slate-100 pt-5 text-xs leading-relaxed text-slate-500">
                <ShieldCheck size={16} className="mt-px shrink-0" style={{ color: accent }} />
                <span>
                  আপনার সেশন এনক্রিপ্টেড ও সুরক্ষিত। পাসওয়ার্ড ভুলে গেলে শপ
                  owner বা সাপোর্টের সাথে যোগাযোগ করুন।
                </span>
              </div>
            </div>

            {/* ✅ পাবলিক PWA ইনস্টল — লগইন ছাড়াই অ্যাপ ইনস্টল করা যায় */}
            <LoginInstallCard accent={accent} rgbStr={rgbStr} brand={brand} className="mt-5" />

            {/* মোবাইল / ট্যাবলেট: শপের ওয়েবসাইট */}
            {storeUrl && (
              <a
                href={storeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group mt-5 flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-sm transition hover:border-orange-300 lg:hidden"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
                    <Globe size={17} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-slate-900">
                      শপের ওয়েবসাইট দেখুন
                    </span>
                    <span className="block truncate text-xs text-slate-500">{storeHost}</span>
                  </span>
                </span>
                <ArrowUpRight
                  size={18}
                  className="shrink-0 text-slate-400 transition group-hover:text-orange-600"
                />
              </a>
            )}
          </div>
        </div>

        <p className="relative pb-6 text-center text-xs text-slate-400 lg:hidden">
          © {year} {brandName}
        </p>
      </section>
    </main>
  );
}
