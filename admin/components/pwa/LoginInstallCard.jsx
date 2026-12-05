"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AppWindow,
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  EllipsisVertical,
  Globe,
  Menu,
  MonitorDown,
  MoreHorizontal,
  Share,
  SquarePlus,
  X,
  Loader2,
} from "lucide-react";
import { usePWA } from "./PWAProvider";

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
const toBn = (n) => String(n).replace(/d/g, (d) => BN_DIGITS[d]);

// ✅ লগইন পেজে (পাবলিক — লগইন ছাড়াই) অ্যাপ ইনস্টলের অপশন।
//
// আগে বাটনটা শুধু তখনই দেখাত যখন ব্রাউজার নিজে `beforeinstallprompt` দিত।
// কিন্তু শপের নতুন admin domain-এ Chrome সেটা সাথে সাথে দেয় না (কিছুক্ষণ
// ব্যবহারের পর দেয়), আর iPhone/Safari কখনোই দেয় না — তাই শপের নিজস্ব
// ডোমেইনে বাটনটা দেখাই যেত না। এখন অ্যাপের ভেতরে (standalone) না থাকলে
// সবসময় দেখায়: ব্রাউজার সরাসরি ইনস্টল দিলে এক ক্লিকে ডায়ালগ, না দিলে
// সেই ব্রাউজারের ধাপগুলো। কার্ডে শপের নিজের নাম আর আইকন থাকে।

const GUIDES = {
  inapp: {
    title: "ব্রাউজারে খুলে ইনস্টল করুন",
    steps: [
      { icon: EllipsisVertical, title: "উপরের মেনু (⋮ বা …) চাপুন", text: "Facebook / Messenger-এর ভেতরের ব্রাউজারে অ্যাপ ইনস্টল হয় না।" },
      { icon: Globe, title: "“Open in browser” / “Chrome-এ খুলুন”", text: "অথবা নিচের বাটনে লিংক কপি করে Chrome (iPhone-এ Safari)-এ পেস্ট করুন।" },
      { icon: Download, title: "আবার “অ্যাপ ইনস্টল” চাপুন", text: "সেখান থেকে সহজেই ইনস্টল হয়ে যাবে।" },
    ],
    copyLink: true,
  },
  ios: {
    title: "iPhone / iPad-এ ইনস্টল",
    steps: [
      { icon: Share, title: "Share বাটনে চাপুন", text: "Safari-র নিচের (iPad-এ উপরের) টুলবারে Share আইকনে ট্যাপ করুন।" },
      { icon: SquarePlus, title: "“Add to Home Screen” বেছে নিন", text: "মেনু একটু নিচে স্ক্রল করলে অপশনটি পাবেন।" },
      { icon: CheckCircle2, title: "“Add” চাপুন", text: "হোম স্ক্রিনে শপের admin আইকন চলে আসবে।" },
    ],
  },
  "ios-other": {
    title: "iPhone / iPad-এ ইনস্টল",
    steps: [
      { icon: Share, title: "ঠিকানার বারের Share আইকন", text: "Chrome/Edge-এ ঠিকানার বারের ডান পাশের Share আইকনে ট্যাপ করুন।" },
      { icon: SquarePlus, title: "“Add to Home Screen”", text: "অপশন না পেলে লিংকটি Safari-তে খুলে একই কাজ করুন।" },
      { icon: CheckCircle2, title: "“Add” চাপুন", text: "হোম স্ক্রিনে শপের admin আইকন চলে আসবে।" },
    ],
    copyLink: true,
  },
  android: {
    title: "Android-এ ইনস্টল",
    steps: [
      { icon: EllipsisVertical, title: "মেনু (⋮) খুলুন", text: "ব্রাউজারের উপরের ডান কোণের তিন-ডট মেনুতে ট্যাপ করুন।" },
      { icon: Download, title: "“Install app” / “Add to Home screen”", text: "মেনু থেকে অপশনটি বেছে নিন।" },
      { icon: CheckCircle2, title: "“Install” চাপুন", text: "হোম স্ক্রিন আর অ্যাপ ড্রয়ারে শপের admin আইকন চলে আসবে।" },
    ],
  },
  samsung: {
    title: "Samsung Internet-এ ইনস্টল",
    steps: [
      { icon: Menu, title: "মেনু (☰) খুলুন", text: "নিচের টুলবারের মেনু বাটনে ট্যাপ করুন।" },
      { icon: SquarePlus, title: "“Add page to” → “Home screen”", text: "অপশনটি বেছে নিন।" },
      { icon: CheckCircle2, title: "“Add” চাপুন", text: "হোম স্ক্রিনে শপের admin আইকন চলে আসবে।" },
    ],
  },
  "firefox-android": {
    title: "Firefox (Android)-এ ইনস্টল",
    steps: [
      { icon: EllipsisVertical, title: "মেনু (⋮) খুলুন", text: "ব্রাউজারের মেনু বাটনে ট্যাপ করুন।" },
      { icon: Download, title: "“Install” / “Add to Home screen”", text: "অপশনটি বেছে নিন।" },
      { icon: CheckCircle2, title: "নিশ্চিত করুন", text: "হোম স্ক্রিনে শপের admin আইকন চলে আসবে।" },
    ],
  },
  chrome: {
    title: "Chrome-এ ইনস্টল",
    steps: [
      { icon: MonitorDown, title: "ঠিকানার বারের ইনস্টল আইকন", text: "ঠিকানার বারের ডান পাশে ছোট মনিটর-ডাউনলোড আইকনে ক্লিক করুন।" },
      { icon: EllipsisVertical, title: "অথবা মেনু (⋮) থেকে", text: "“Cast, save and share” → “Install page as app…”।" },
      { icon: CheckCircle2, title: "“Install” চাপুন", text: "আলাদা উইন্ডোতে admin প্যানেল খুলবে, Desktop/Start মেনুতেও আইকন থাকবে।" },
    ],
  },
  edge: {
    title: "Microsoft Edge-এ ইনস্টল",
    steps: [
      { icon: AppWindow, title: "ঠিকানার বারের অ্যাপ আইকন", text: "ঠিকানার বারের ডান পাশে “App available” আইকনে ক্লিক করুন।" },
      { icon: MoreHorizontal, title: "অথবা মেনু (…) থেকে", text: "“Apps” → “Install this site as an app”।" },
      { icon: CheckCircle2, title: "“Install” চাপুন", text: "Start মেনু আর Taskbar-এ পিন করা যাবে।" },
    ],
  },
  "mac-safari": {
    title: "Mac Safari-তে ইনস্টল",
    steps: [
      { icon: Share, title: "Share বাটন বা File মেনু", text: "টুলবারের Share আইকন অথবা উপরের “File” মেনু খুলুন।" },
      { icon: SquarePlus, title: "“Add to Dock…” বেছে নিন", text: "(macOS Sonoma বা নতুন ভার্সনে পাওয়া যায়)" },
      { icon: CheckCircle2, title: "“Add” চাপুন", text: "Dock আর Launchpad-এ শপের admin আইকন চলে আসবে।" },
    ],
  },
  "firefox-desktop": {
    title: "এই ব্রাউজারে ইনস্টল সাপোর্ট নেই",
    steps: [
      { icon: Globe, title: "Chrome বা Edge-এ খুলুন", text: "ডেস্কটপ Firefox অ্যাপ ইনস্টল সাপোর্ট করে না। একই লিংক Chrome বা Edge-এ খুলুন।" },
      { icon: Download, title: "“অ্যাপ ইনস্টল” বাটনে ক্লিক করুন", text: "সেখানে এক ক্লিকেই ইনস্টল হয়ে যাবে।" },
    ],
    copyLink: true,
  },
  other: {
    title: "অ্যাপ ইনস্টল",
    steps: [
      { icon: EllipsisVertical, title: "ব্রাউজারের মেনু খুলুন", text: "“Install app”, “Add to Home screen” বা “Add to Dock” অপশন খুঁজুন।" },
      { icon: Globe, title: "অপশন না পেলে", text: "Chrome, Edge বা (iPhone-এ) Safari দিয়ে খুলুন — সেখানে ইনস্টল সাপোর্ট আছে।" },
    ],
    copyLink: true,
  },
};

function AppIcon({ src, name, accent, rgbStr, size = 36 }) {
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        onError={() => setFailed(true)}
        className="shrink-0 rounded-xl bg-white object-contain ring-1 ring-slate-200/70"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-xl"
      style={{ width: size, height: size, backgroundColor: `rgba(${rgbStr},0.1)`, color: accent }}
    >
      <MonitorDown size={Math.round(size * 0.47)} />
    </span>
  );
}

function InstallGuideModal({ open, onClose, platform, appName, appIcon, accent, rgbStr }) {
  const [copied, setCopied] = useState(false);
  const guide = GUIDES[platform] || GUIDES.other;

  // Esc দিয়ে বন্ধ + খোলা অবস্থায় পেছনের পেজ স্ক্রল বন্ধ
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && onClose();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={guide.title}
    >
      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" onClick={onClose} />

      <div className="relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-md sm:rounded-3xl">
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 pb-4 pt-5">
          <AppIcon src={appIcon} name={appName} accent={accent} rgbStr={rgbStr} size={48} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-bold text-slate-900">{appName}</p>
            <p className="mt-0.5 text-sm text-slate-500">{guide.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="-mr-1 -mt-1 rounded-full p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4">
          <ol className="space-y-2.5">
            {guide.steps.map(({ icon: Icon, title, text }, i) => (
              <li key={title} className="flex gap-3 rounded-2xl bg-slate-50 p-3">
                <span
                  className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white shadow-sm ring-1 ring-slate-100"
                  style={{ color: accent }}
                >
                  <Icon size={18} />
                  <span
                    className="absolute -left-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full text-[11px] font-bold text-white"
                    style={{ backgroundColor: accent }}
                  >
                    {i + 1}
                  </span>
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{title}</p>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-slate-500">{text}</p>
                </div>
              </li>
            ))}
          </ol>

          {guide.copyLink && (
            <button
              type="button"
              onClick={copyLink}
              className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              {copied ? <CheckCircle2 size={16} className="text-emerald-600" /> : <Copy size={16} />}
              {copied ? "লিংক কপি হয়েছে" : "লিংক কপি করুন"}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default function LoginInstallCard({
  accent = "#ea580c",
  rgbStr = "234,88,12",
  brand = null,
  className = "",
}) {
  const { ready, isStandalone, hasNativePrompt, platform, promptInstall, isInstalled, openApp, isOpening } = usePWA();
  const [busy, setBusy] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  // ইনস্টল প্রস্তুত হওয়ার অপেক্ষায় বাকি সেকেন্ড (null = অপেক্ষা চলছে না)
  const [waitLeft, setWaitLeft] = useState(null);
  const closeGuide = useCallback(() => setGuideOpen(false), []);

  // hydrate-এর আগে বা অ্যাপের ভেতরে (standalone) কিছু দেখানো হয় না
  if (!ready || isStandalone) return null;

  const shopName = brand?.name?.trim() || "";
  const appName = shopName ? `${shopName} Admin` : "Shop Admin";
  const appIcon = brand?.pwaIcon192 || brand?.favicon || brand?.logo || "";

  const onClick = async () => {
    // ✅ অ্যাপ ইনস্টল করা আছে — ক্লিকে অ্যাপ খোলে (ইনস্টল গাইড নয়)
    if (isInstalled) {
      openApp();
      return;
    }
    setBusy(true);
    try {
      let evt = window.__adminInstallEvent || null;

      // ⚡ Chrome/Edge/Samsung পেজ লোডের ১–৩ সেকেন্ড পরে install prompt দেয় —
      // তার আগে ক্লিক করলে সরাসরি গাইড না খুলে সর্বোচ্চ ~৩ সেকেন্ড অপেক্ষা
      // (Chrome-এর user-activation ~৫ সেকেন্ড টেকে, তাই prompt() তখনও চলে)
      const canNativePrompt = ["android", "chrome", "edge", "samsung"].includes(platform);
      if (!hasNativePrompt && !evt && canNativePrompt && "onbeforeinstallprompt" in window) {
        const WAIT_MS = 3000;
        setWaitLeft(Math.ceil(WAIT_MS / 1000));
        evt = await new Promise((resolve) => {
          const started = Date.now();
          const tick = () => {
            if (window.__adminInstallEvent) return resolve(window.__adminInstallEvent);
            const elapsed = Date.now() - started;
            if (elapsed >= WAIT_MS) return resolve(null);
            setWaitLeft(Math.ceil((WAIT_MS - elapsed) / 1000));
            setTimeout(tick, 100);
          };
          tick();
        });
        setWaitLeft(null);
      }

      if (!hasNativePrompt && !evt) {
        setGuideOpen(true);
        return;
      }
      const outcome = await promptInstall(evt);
      if (outcome === "unavailable") setGuideOpen(true);
    } finally {
      setWaitLeft(null);
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={onClick}
        disabled={busy || isOpening}
        aria-label={isInstalled ? `${appName} অ্যাপ ইনস্টল করা আছে — অ্যাপে খুলুন` : `${appName} অ্যাপ ইনস্টল করুন`}
        className={`group flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 text-left shadow-sm transition hover:border-[var(--brand,#ea580c)] disabled:opacity-70 ${className}`}
      >
        <span className="flex min-w-0 items-center gap-3">
          <AppIcon src={appIcon} name={appName} accent={accent} rgbStr={rgbStr} />
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-slate-900">
              {isInstalled
                ? shopName ? `${shopName} Admin অ্যাপ ইনস্টল করা আছে` : "Admin অ্যাপ ইনস্টল করা আছে"
                : shopName ? `${shopName} Admin অ্যাপ ইনস্টল করুন` : "Admin অ্যাপ ইনস্টল করুন"}
            </span>
            <span className="block truncate text-xs text-slate-500">
              {waitLeft !== null
                ? `ইনস্টল প্রস্তুত হচ্ছে… অপেক্ষা করুন — ${toBn(waitLeft)} সেকেন্ড`
                : isInstalled
                  ? "ক্লিক করলে অ্যাপে খুলবে"
                  : "মোবাইল বা ডেস্কটপে এক ট্যাপে খুলুন — কোনো স্টোর লাগবে না"}
            </span>
          </span>
        </span>
        {busy || isOpening ? (
          <Loader2 size={18} className="shrink-0 animate-spin text-slate-400" />
        ) : (
          <ArrowRight
            size={18}
            className="shrink-0 text-slate-400 transition group-hover:translate-x-0.5"
          />
        )}
      </button>

      <InstallGuideModal
        open={guideOpen}
        onClose={closeGuide}
        platform={platform}
        appName={appName}
        appIcon={appIcon}
        accent={accent}
        rgbStr={rgbStr}
      />
    </>
  );
}
