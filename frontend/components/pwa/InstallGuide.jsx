"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Share,
  SquarePlus,
  CheckCircle2,
  MonitorDown,
  EllipsisVertical,
  MoreHorizontal,
  Download,
  AppWindow,
  Globe,
  Menu,
  PartyPopper,
  Smartphone,
  Copy,
  Zap,
  Bell,
  WifiOff,
} from "lucide-react";
import { usePWA } from "./PWAProvider";

// ✅ ব্রাউজার নিজে install prompt না দিলে — সেই ব্রাউজার/ডিভাইসের জন্য ধাপ
const GUIDES = {
  inapp: {
    title: "ব্রাউজারে খুলে ইনস্টল করুন",
    steps: [
      { icon: EllipsisVertical, title: "উপরের মেনু (⋮ বা …) চাপুন", text: "Facebook / Messenger-এর ভেতরের ব্রাউজারে অ্যাপ ইনস্টল হয় না।" },
      { icon: Globe, title: "“Open in browser” / “Chrome-এ খুলুন”", text: "অথবা নিচের বাটনে লিংক কপি করে Chrome (iPhone-এ Safari)-এ পেস্ট করুন।" },
      { icon: Download, title: "আবার “অ্যাপ ইনস্টল” চাপুন", text: "সেখান থেকে এক ট্যাপেই ইনস্টল হয়ে যাবে।" },
    ],
    copyLink: true,
  },
  ios: {
    title: "iPhone / iPad-এ ইনস্টল",
    steps: [
      { icon: Share, title: "Share বাটনে চাপুন", text: "Safari-র নিচের (iPad-এ উপরের) টুলবারে Share আইকনে ট্যাপ করুন।" },
      { icon: SquarePlus, title: "“Add to Home Screen” বেছে নিন", text: "মেনু একটু নিচে স্ক্রল করলে অপশনটি পাবেন।" },
      { icon: CheckCircle2, title: "“Add” চাপুন", text: "হোম স্ক্রিনে শপের আইকন চলে আসবে — সেখান থেকেই অ্যাপের মতো খুলবে।" },
    ],
  },
  "ios-other": {
    title: "iPhone / iPad-এ ইনস্টল",
    steps: [
      { icon: Share, title: "ঠিকানার বারের Share আইকন", text: "Chrome/Edge-এ ঠিকানার বারের ডান পাশের Share আইকনে ট্যাপ করুন।" },
      { icon: SquarePlus, title: "“Add to Home Screen”", text: "অপশন না পেলে লিংকটি Safari-তে খুলে একই কাজ করুন।" },
      { icon: CheckCircle2, title: "“Add” চাপুন", text: "হোম স্ক্রিনে শপের আইকন চলে আসবে।" },
    ],
    copyLink: true,
  },
  android: {
    title: "Android-এ ইনস্টল",
    steps: [
      { icon: EllipsisVertical, title: "মেনু (⋮) খুলুন", text: "ব্রাউজারের উপরের ডান কোণের তিন-ডট মেনুতে ট্যাপ করুন।" },
      { icon: Download, title: "“Install app” / “Add to Home screen”", text: "মেনু থেকে অপশনটি বেছে নিন।" },
      { icon: CheckCircle2, title: "“Install” চাপুন", text: "হোম স্ক্রিন আর অ্যাপ ড্রয়ারে শপের আইকন চলে আসবে।" },
    ],
  },
  samsung: {
    title: "Samsung Internet-এ ইনস্টল",
    steps: [
      { icon: Menu, title: "মেনু (☰) খুলুন", text: "নিচের টুলবারের মেনু বাটনে ট্যাপ করুন।" },
      { icon: SquarePlus, title: "“Add page to” → “Home screen”", text: "অপশনটি বেছে নিন।" },
      { icon: CheckCircle2, title: "“Add” চাপুন", text: "হোম স্ক্রিনে শপের আইকন চলে আসবে।" },
    ],
  },
  "firefox-android": {
    title: "Firefox (Android)-এ ইনস্টল",
    steps: [
      { icon: EllipsisVertical, title: "মেনু (⋮) খুলুন", text: "ব্রাউজারের মেনু বাটনে ট্যাপ করুন।" },
      { icon: Download, title: "“Install” / “Add to Home screen”", text: "অপশনটি বেছে নিন।" },
      { icon: CheckCircle2, title: "নিশ্চিত করুন", text: "হোম স্ক্রিনে শপের আইকন চলে আসবে।" },
    ],
  },
  chrome: {
    title: "Chrome-এ ইনস্টল",
    steps: [
      { icon: MonitorDown, title: "ঠিকানার বারের ইনস্টল আইকন", text: "ঠিকানার বারের ডান পাশে ছোট মনিটর-ডাউনলোড আইকনে ক্লিক করুন।" },
      { icon: EllipsisVertical, title: "অথবা মেনু (⋮) থেকে", text: "“Cast, save and share” → “Install page as app…”।" },
      { icon: CheckCircle2, title: "“Install” চাপুন", text: "আলাদা উইন্ডোতে শপ খুলবে, Desktop/Start মেনুতেও আইকন থাকবে।" },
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
      { icon: CheckCircle2, title: "“Add” চাপুন", text: "Dock আর Launchpad-এ শপের আইকন চলে আসবে।" },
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

// ✅ অ্যাপ ইনস্টল করা আছে, কিন্তু ব্রাউজার সরাসরি খুলতে দিচ্ছে না — কীভাবে খুলবেন
const OPEN_STEPS = {
  mobile: [
    { icon: Smartphone, title: "হোম স্ক্রিনে শপের আইকন খুঁজুন", text: "অথবা অ্যাপ লিস্ট (App drawer)-এ শপের নাম লিখে খুঁজুন।" },
    { icon: CheckCircle2, title: "আইকনে ট্যাপ করুন", text: "অ্যাপটি আলাদা উইন্ডোতে, ব্রাউজার ছাড়াই খুলবে।" },
  ],
  desktop: [
    { icon: AppWindow, title: "ঠিকানার বারের “Open in app” আইকন", text: "ঠিকানার বারের ডান পাশে ছোট অ্যাপ আইকনে ক্লিক করলে অ্যাপে খুলবে।" },
    { icon: MonitorDown, title: "অথবা Desktop / Start মেনু থেকে", text: "শপের নামের আইকনে ক্লিক করুন — আলাদা উইন্ডোতে খুলবে।" },
  ],
};

const BENEFITS = [
  { icon: Zap, text: "দ্রুত খোলে" },
  { icon: WifiOff, text: "কম ডাটা লাগে" },
  { icon: Bell, text: "অফার মিস হবে না" },
];

function StepList({ steps }) {
  return (
    <ol className="space-y-2.5">
      {steps.map(({ icon: Icon, title, text }, i) => (
        <li key={title} className="flex gap-3 rounded-2xl bg-gray-50 p-3">
          <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-[var(--theme-primary)] shadow-sm ring-1 ring-gray-100">
            <Icon className="h-[18px] w-[18px]" />
            <span className="absolute -left-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-[var(--theme-primary)] text-[11px] font-bold text-white">
              {i + 1}
            </span>
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900">{title}</p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-gray-500">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function InstallGuide({ open, onClose, themeVars }) {
  const { platform, wasInstalled, hasNativePrompt, promptInstall, appName, appIcon } = usePWA();
  const [mounted, setMounted] = useState(false);
  const [copied, setCopied] = useState(false);
  const guide = GUIDES[platform] || GUIDES.other;

  useEffect(() => setMounted(true), []);

  // Esc দিয়ে বন্ধ + খোলা অবস্থায় পেছনের পেজ স্ক্রল বন্ধ
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose?.();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!mounted || !open) return null;

  const install = async () => {
    const outcome = await promptInstall();
    if (outcome === "accepted") onClose?.();
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const name = appName || "আমাদের শপ";
  const title = hasNativePrompt ? "অ্যাপ ইনস্টল করুন" : wasInstalled ? "অ্যাপ ইনস্টল করা আছে" : guide.title;
  const isDesktop = ["chrome", "edge", "mac-safari", "firefox-desktop"].includes(platform);

  const primaryBtn =
    "inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--theme-primary)] text-sm font-bold text-white shadow-md shadow-[var(--theme-primary)]/30 transition hover:bg-[var(--theme-primary-dark)] active:scale-[0.98]";

  // portal → body; থিমের CSS ভেরিয়েবল StorefrontChrome-এর div-এ থাকে, তাই এখানে আবার দেওয়া হয়
  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-end justify-center sm:items-center sm:p-4"
      style={themeVars}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px] animate-[pwaFade_.2s_ease-out]" onClick={onClose} />

      <div className="relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-[pwaUp_.28s_cubic-bezier(.2,.8,.2,1)] sm:max-w-md sm:rounded-3xl">
        {/* মোবাইলে bottom-sheet এর হাতল */}
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-gray-200 sm:hidden" />

        <button
          type="button"
          onClick={onClose}
          aria-label="বন্ধ করুন"
          className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="overflow-y-auto px-5 pb-4 pt-4 sm:pt-6">
          {/* অ্যাপ পরিচিতি */}
          <div className="flex items-center gap-3.5 pr-8">
            {appIcon ? (
              <img src={appIcon} alt="" width={56} height={56} className="h-14 w-14 shrink-0 rounded-2xl object-cover shadow-md ring-1 ring-gray-100" />
            ) : (
              <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-[var(--theme-primary)] text-xl font-bold text-white shadow-md">
                {name.charAt(0).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-[17px] font-bold text-gray-900">{name}</p>
              <p className="text-[13px] text-gray-500">{title}</p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            {BENEFITS.map(({ icon: Icon, text }) => (
              <div key={text} className="flex flex-col items-center gap-1 rounded-xl bg-[var(--theme-primary)]/[0.07] px-2 py-2.5 text-center">
                <Icon className="h-4 w-4 text-[var(--theme-primary)]" />
                <span className="text-[11px] font-semibold leading-tight text-gray-700">{text}</span>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-3">
            {hasNativePrompt ? (
              <p className="rounded-xl border border-emerald-100 bg-emerald-50 px-3.5 py-3 text-[13px] leading-relaxed text-emerald-800">
                কোনো Play Store লাগবে না — নিচের বাটনে চাপলেই কয়েক সেকেন্ডে ইনস্টল হয়ে যাবে।
              </p>
            ) : wasInstalled ? (
              <div className="flex gap-3 rounded-2xl border border-emerald-100 bg-emerald-50 p-3.5">
                <PartyPopper className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <p className="text-[13px] leading-relaxed text-emerald-800">
                  এই ডিভাইসে <b>{name}</b> অ্যাপটি ইতিমধ্যে ইনস্টল করা আছে — নতুন করে ইনস্টল করার দরকার নেই। নিচের মতো করে খুলুন।
                </p>
              </div>
            ) : null}

            {!hasNativePrompt && (
              <StepList steps={wasInstalled ? OPEN_STEPS[isDesktop ? "desktop" : "mobile"] : guide.steps} />
            )}
          </div>
        </div>

        <div className="space-y-2 border-t border-gray-100 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
          {hasNativePrompt ? (
            <button type="button" onClick={install} className={primaryBtn}>
              <Download className="h-[18px] w-[18px]" />
              এখনই ইনস্টল করুন
            </button>
          ) : (
            <>
              {guide.copyLink && !wasInstalled && (
                <button
                  type="button"
                  onClick={copyLink}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border-2 border-[var(--theme-primary)] text-sm font-bold text-[var(--theme-primary)] transition active:scale-[0.98]"
                >
                  {copied ? <CheckCircle2 className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied ? "লিংক কপি হয়েছে" : "শপের লিংক কপি করুন"}
                </button>
              )}
              <button type="button" onClick={onClose} className={primaryBtn}>
                বুঝেছি
              </button>
            </>
          )}
        </div>
      </div>

      <style>{`
        @keyframes pwaFade { from { opacity: 0 } to { opacity: 1 } }
        @keyframes pwaUp { from { opacity: 0; transform: translateY(24px) } to { opacity: 1; transform: none } }
      `}</style>
    </div>,
    document.body,
  );
}
