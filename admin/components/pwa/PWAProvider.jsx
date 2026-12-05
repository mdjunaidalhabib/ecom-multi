"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AppWindow, MonitorDown, Smartphone, X } from "lucide-react";
import { detectInstalledApp, openInstalledApp } from "../../lib/pwaInstalled";

/**
 * ✅ Admin PWA-র সব client-side অবস্থা এক জায়গায়:
 *   • Service worker রেজিস্টার (শুধু production) + নতুন ভার্সন শনাক্ত
 *   • "Install" prompt (Chrome/Edge/Android) ধরে রাখা — এক ক্লিকে ইনস্টল
 *   • অ্যাপ standalone মোডে চলছে কিনা, ইন্টারনেট আছে কিনা
 *   • dark mode অনুযায়ী ব্রাউজার/টাইটেলবারের theme-color
 */

const SW_URL = "/admin-sw.js";
const UPDATE_CHECK_MS = 60 * 60 * 1000; // প্রতি ঘণ্টায় নতুন SW আছে কিনা
const THEME_COLORS = { light: "#ffffff", dark: "#0f172a" };

const INSTALLED_KEY = "admin-pwa-installed";
// ইনস্টল করা অ্যাপ খুললে যে পেজে যাবে (manifest-এর start_url)
const APP_START_URL = "/admin/dashboard";

const PWAContext = createContext({
  ready: false,
  isStandalone: false,
  canInstall: false,
  hasNativePrompt: false,
  wasInstalled: false,
  platform: "other",
  isOnline: true,
  updateAvailable: false,
  promptInstall: async () => "unavailable",
  applyUpdate: () => {},
  isInstalled: false,
  openApp: () => {},
  isOpening: false,
});

// ✅ ব্রাউজার সরাসরি অ্যাপ খুলতে না দিলে (ডেস্কটপ/iPhone) — কীভাবে খুলবেন
function OpenAppHint({ open, onClose, platform }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isDesktop = ["chrome", "edge", "mac-safari", "firefox-desktop"].includes(platform);
  const steps = isDesktop
    ? [
        { icon: AppWindow, title: "ঠিকানার বারের “Open in app” আইকন", text: "ঠিকানার বারের ডান পাশে ছোট অ্যাপ আইকনে ক্লিক করলে অ্যাপে খুলবে।" },
        { icon: MonitorDown, title: "অথবা Desktop / Start মেনু থেকে", text: "Admin অ্যাপের আইকনে ক্লিক করুন — আলাদা উইন্ডোতে খুলবে।" },
      ]
    : [
        { icon: Smartphone, title: "হোম স্ক্রিনে Admin অ্যাপের আইকন খুঁজুন", text: "অথবা অ্যাপ লিস্ট (App drawer)-এ নাম লিখে খুঁজুন।" },
        { icon: AppWindow, title: "আইকনে ট্যাপ করুন", text: "অ্যাপটি আলাদা উইন্ডোতে, ব্রাউজার ছাড়াই খুলবে।" },
      ];

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="অ্যাপ ইনস্টল করা আছে">
      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-md sm:rounded-3xl">
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 pb-4 pt-5">
          <div className="min-w-0 flex-1">
            <p className="text-base font-bold text-slate-900">অ্যাপ ইনস্টল করা আছে</p>
            <p className="mt-0.5 text-sm text-slate-500">নতুন করে ইনস্টল করার দরকার নেই — নিচের মতো করে খুলুন।</p>
          </div>
          <button type="button" onClick={onClose} aria-label="বন্ধ করুন" className="-mr-1 -mt-1 rounded-full p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600">
            <X size={18} />
          </button>
        </div>
        <ol className="space-y-2.5 px-5 py-4">
          {steps.map(({ icon: Icon, title, text }, i) => (
            <li key={title} className="flex gap-3 rounded-2xl bg-slate-50 p-3">
              <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-orange-600 shadow-sm ring-1 ring-slate-100">
                <Icon size={18} />
                <span className="absolute -left-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-orange-500 text-[11px] font-bold text-white">{i + 1}</span>
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">{title}</p>
                <p className="mt-0.5 text-[13px] leading-relaxed text-slate-500">{text}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="border-t border-slate-100 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
          <button type="button" onClick={onClose} className="h-11 w-full rounded-xl bg-orange-500 text-sm font-bold text-white transition hover:bg-orange-600">
            বুঝেছি
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function usePWA() {
  return useContext(PWAContext);
}

function detectStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.matchMedia?.("(display-mode: window-controls-overlay)").matches ||
    window.navigator.standalone === true
  );
}

function detectIOS(ua) {
  return (
    /iphone|ipad|ipod/i.test(ua) ||
    // iPadOS 13+ নিজেকে Mac বলে পরিচয় দেয়
    (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
  );
}

// ✅ ব্রাউজার নিজে install prompt না দিলে কোন ব্রাউজারের ধাপ দেখাতে হবে
function detectPlatform() {
  const ua = window.navigator.userAgent || "";
  if (/FBAN|FBAV|FB_IAB|FBIOS|Messenger|Instagram|Line\/|MicroMessenger|TikTok|musical_ly|Snapchat/i.test(ua)) {
    return "inapp";
  }
  if (detectIOS(ua)) return /crios|fxios|edgios/i.test(ua) ? "ios-other" : "ios";
  const isAndroid = /android/i.test(ua);
  if (/samsungbrowser/i.test(ua)) return "samsung";
  if (/firefox|fxios/i.test(ua)) return isAndroid ? "firefox-android" : "firefox-desktop";
  if (/opr\/|opera/i.test(ua)) return isAndroid ? "android" : "chrome";
  if (/edg\//i.test(ua)) return isAndroid ? "android" : "edge";
  if (/chrome|crios|chromium/i.test(ua)) return isAndroid ? "android" : "chrome";
  if (/safari/i.test(ua) && /macintosh/i.test(ua)) return "mac-safari";
  return isAndroid ? "android" : "other";
}

function useThemeColorSync() {
  useEffect(() => {
    const root = document.documentElement;
    let meta = document.querySelector('meta[name="theme-color"]:not([media])');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.appendChild(meta);
    }
    const apply = () => {
      meta.content = root.classList.contains("dark")
        ? THEME_COLORS.dark
        : THEME_COLORS.light;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
}

export default function PWAProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [platform, setPlatform] = useState("other");
  const [wasInstalled, setWasInstalled] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [installEvent, setInstallEvent] = useState(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [isOpening, setIsOpening] = useState(false);
  const [hintOpen, setHintOpen] = useState(false);
  const waitingWorkerRef = useRef(null);
  const reloadingRef = useRef(false);

  useThemeColorSync();

  // ---------- environment: standalone / online ----------
  useEffect(() => {
    setIsStandalone(detectStandalone());
    setPlatform(detectPlatform());
    setIsOnline(navigator.onLine);
    try {
      setWasInstalled(localStorage.getItem(INSTALLED_KEY) === "1");
    } catch {}
    setReady(true);

    const mq = window.matchMedia?.("(display-mode: standalone)");
    const onModeChange = () => setIsStandalone(detectStandalone());
    mq?.addEventListener?.("change", onModeChange);

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      mq?.removeEventListener?.("change", onModeChange);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // ---------- install prompt ----------
  useEffect(() => {
    const onBeforeInstall = (e) => {
      // ব্রাউজারের নিজের mini-infobar বন্ধ রেখে নিজেদের সুন্দর UI থেকে দেখানো হয়
      e.preventDefault();
      // frontend-এর মতো — যেকোনো কম্পোনেন্ট window থেকেও সর্বশেষ prompt পায়
      window.__adminInstallEvent = e;
      setInstallEvent(e);
      // prompt এসেছে মানে অ্যাপ এখন ইনস্টল নেই (আনইনস্টল করা হয়েছে)
      setWasInstalled(false);
      try {
        localStorage.removeItem(INSTALLED_KEY);
      } catch {}
    };
    // ইনস্টল হয়ে গেলে বাটন লুকিয়ে যায়
    const onInstalled = () => {
      setInstallEvent(null);
      window.__adminInstallEvent = null;
      setWasInstalled(true);
      try {
        localStorage.setItem(INSTALLED_KEY, "1");
      } catch {}
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    // ⚡ React hydrate হওয়ার আগেই ব্রাউজার prompt দিয়ে ফেললে সেটা
    // layout-এর inline script ধরে রাখে — না হলে বাটন আর কখনো আসত না
    if (window.__adminInstallEvent) setInstallEvent(window.__adminInstallEvent);

    // ✅ ব্রাউজার মেনু থেকে ইনস্টল করা বা localStorage মুছে গেলেও ব্রাউজারকে
    // জিজ্ঞেস করে জানা যায় অ্যাপ ইনস্টল আছে কিনা
    let cancelled = false;
    if (!window.__adminInstallEvent) {
      detectInstalledApp().then((installed) => {
        if (cancelled || !installed || window.__adminInstallEvent) return;
        setWasInstalled(true);
        try {
          localStorage.setItem(INSTALLED_KEY, "1");
        } catch {}
      });
    }
    return () => {
      cancelled = true;
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const promptInstall = useCallback(async (eventOverride) => {
    // eventOverride: অপেক্ষার পর পাওয়া event (state তখনো আপডেট না-ও হতে পারে)
    const evt =
      (eventOverride && typeof eventOverride.prompt === "function" && eventOverride) ||
      installEvent ||
      window.__adminInstallEvent;
    if (!evt) return "unavailable";
    try {
      await evt.prompt();
      const { outcome } = await evt.userChoice;
      // একটা prompt event একবারই ব্যবহার করা যায়
      setInstallEvent(null);
      window.__adminInstallEvent = null;
      return outcome; // "accepted" | "dismissed"
    } catch {
      return "unavailable";
    }
  }, [installEvent]);

  // ---------- service worker ----------
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // 🚫 dev-এ SW থাকলে HMR/পুরোনো bundle-এর ঝামেলা হয় — চাইলে env দিয়ে চালু
    if (
      process.env.NODE_ENV !== "production" &&
      process.env.NEXT_PUBLIC_ENABLE_PWA_DEV !== "true"
    ) {
      return;
    }

    let registration;
    let intervalId;

    const markWaiting = (worker) => {
      if (!worker || !navigator.serviceWorker.controller) return;
      waitingWorkerRef.current = worker;
      setUpdateAvailable(true);
    };

    const trackInstalling = (worker) => {
      if (!worker) return;
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed") markWaiting(worker);
      });
    };

    const onControllerChange = () => {
      // নতুন SW নিয়ন্ত্রণ নিলে একবারই রিলোড
      if (reloadingRef.current || !waitingWorkerRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    };

    const checkForUpdate = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        registration?.update().catch(() => {});
      }
    };

    (async () => {
      try {
        // updateViaCache: "none" → SW ফাইল বদলালে HTTP ক্যাশে আটকে থাকে না
        registration = await navigator.serviceWorker.register(SW_URL, {
          scope: "/",
          updateViaCache: "none",
        });

        if (registration.waiting) markWaiting(registration.waiting);
        trackInstalling(registration.installing);
        registration.addEventListener("updatefound", () =>
          trackInstalling(registration.installing),
        );

        intervalId = window.setInterval(checkForUpdate, UPDATE_CHECK_MS);
        document.addEventListener("visibilitychange", checkForUpdate);
      } catch (err) {
        console.warn("Admin service worker registration failed:", err);
      }
    })();

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", checkForUpdate);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  // ✅ ইনস্টল করা অ্যাপ খোলা — Android-এ সরাসরি, অন্যথায় নির্দেশনা মডাল
  const openApp = useCallback(async () => {
    if (isOpening) return;
    setIsOpening(true);
    const opened = await openInstalledApp(APP_START_URL);
    setIsOpening(false);
    if (!opened) setHintOpen(true);
  }, [isOpening]);
  const closeHint = useCallback(() => setHintOpen(false), []);

  const applyUpdate = useCallback(() => {
    const worker = waitingWorkerRef.current;
    if (!worker) {
      window.location.reload();
      return;
    }
    worker.postMessage({ type: "SKIP_WAITING" });
  }, []);

  const value = {
    ready,
    isStandalone,
    platform,
    wasInstalled,
    hasNativePrompt: !!installEvent,
    // ব্রাউজার সরাসরি ইনস্টল সাপোর্ট করলে আর অ্যাপ এখনো ইনস্টল না হলে
    canInstall: !isStandalone && !!installEvent,
    isOnline,
    updateAvailable,
    promptInstall,
    applyUpdate,
    // prompt এসেছে মানে ইনস্টল নেই — তাই installEvent থাকলে false
    isInstalled: !isStandalone && wasInstalled && !installEvent,
    openApp,
    isOpening,
  };

  return (
    <PWAContext.Provider value={value}>
      {children}
      {ready && <OpenAppHint open={hintOpen} onClose={closeHint} platform={platform} />}
    </PWAContext.Provider>
  );
}
