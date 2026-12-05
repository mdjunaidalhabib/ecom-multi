"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import InstallGuide from "./InstallGuide";
import { detectInstalledApp, openInstalledApp } from "../../lib/pwaInstalled";

/**
 * ✅ পাবলিক শপের "অ্যাপ ইনস্টল" অবস্থা এক জায়গায় —
 *   • ব্রাউজারের beforeinstallprompt ধরে রাখা (এক ক্লিকে ইনস্টল)
 *   • অ্যাপ standalone মোডে চলছে কিনা (তখন বাটন লুকানো)
 *   • ব্রাউজার/ডিভাইস শনাক্ত — prompt না থাকলে সঠিক ধাপের গাইড
 *   • একটাই InstallGuide মডাল, যেকোনো বাটন থেকে openGuide() দিয়ে খোলে
 *
 * ⚠️ beforeinstallprompt অনেক সময় hydrate-এর আগেই ফায়ার হয়ে যায় — তাই
 * src/app/layout.js-এর ছোট inline script সেটা window.__pwaInstallEvent-এ
 * রেখে দেয়, আর এখানে mount হওয়ার সময় সেখান থেকে তুলে নেওয়া হয়।
 *
 * SW রেজিস্ট্রেশন আগের মতোই components/pwa/pwa-register.jsx-এ।
 */

const PWAContext = createContext({
  isStandalone: false,
  platform: "other",
  hasNativePrompt: false,
  wasInstalled: false,
  appName: "",
  appIcon: "",
  promptInstall: async () => "unavailable",
  openGuide: () => {},
  isPreparing: false,
  isInstalled: false,
  openApp: () => {},
  isOpening: false,
});

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
const toBn = (n) => String(n).replace(/d/g, (d) => BN_DIGITS[d]);

// ⏳ ইনস্টল প্রস্তুত হওয়ার অপেক্ষায় নিচে ছোট toast — spinner + বাকি সেকেন্ড
function PreparingToast({ seconds, appIcon, appName, themeVars }) {
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[10000] flex justify-center px-4"
      style={themeVars}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3 rounded-2xl bg-gray-900/95 px-4 py-3 text-white shadow-2xl animate-[pwaToast_.2s_ease-out]">
        {appIcon ? <img src={appIcon} alt="" width={32} height={32} className="h-8 w-8 rounded-lg object-cover" /> : null}
        <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-white/30 border-t-white" />
        <div className="text-sm leading-tight">
          <p className="font-semibold">অ্যাপ ইনস্টল প্রস্তুত হচ্ছে…</p>
          <p className="text-xs text-white/70">অনুগ্রহ করে অপেক্ষা করুন — {toBn(seconds)} সেকেন্ড</p>
        </div>
      </div>
      <style>{`@keyframes pwaToast { from { opacity: 0; transform: translateY(12px) } to { opacity: 1; transform: none } }`}</style>
    </div>
  );
}

export function usePWA() {
  return useContext(PWAContext);
}

function detectStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.matchMedia?.("(display-mode: minimal-ui)").matches ||
    window.matchMedia?.("(display-mode: window-controls-overlay)").matches ||
    window.navigator.standalone === true
  );
}

function detectIOS(ua) {
  // iPadOS 13+ নিজেকে Mac হিসেবে পরিচয় দেয় — touch দিয়ে আলাদা করা হয়
  return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

// ✅ কোন ব্রাউজার/ডিভাইস — ইনস্টল গাইডে সঠিক ধাপ দেখানোর জন্য
function detectPlatform() {
  const ua = window.navigator.userAgent || "";
  // Facebook / Messenger / Instagram ইত্যাদির ভেতরের ব্রাউজারে ইনস্টল হয় না —
  // বাংলাদেশে বেশিরভাগ ভিজিটর FB পোস্ট থেকেই আসে, তাই আলাদা গাইড দরকার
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

export default function PWAProvider({ children, appName = "", appIcon = "", themeVars }) {
  const [isStandalone, setIsStandalone] = useState(false);
  const [platform, setPlatform] = useState("other");
  const [installEvent, setInstallEvent] = useState(null);
  const [wasInstalled, setWasInstalled] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  // ইনস্টল প্রস্তুত হওয়ার অপেক্ষায় বাকি সেকেন্ড (null = অপেক্ষা চলছে না)
  const [waitLeft, setWaitLeft] = useState(null);
  const [isOpening, setIsOpening] = useState(false);

  // শপভেদে আলাদা key — একই ডোমেইনে /shop/<slug> মোডে একাধিক শপ থাকতে পারে
  const installedKey = `shop-pwa-installed:${appName || "default"}`;

  useEffect(() => {
    setIsStandalone(detectStandalone());
    setPlatform(detectPlatform());
    try {
      setWasInstalled(localStorage.getItem(installedKey) === "1");
    } catch {}

    // hydrate-এর আগে ধরা prompt (src/app/layout.js-এর inline script)
    if (window.__pwaInstallEvent) setInstallEvent(window.__pwaInstallEvent);

    // ✅ অন্য উপায়ে ইনস্টল করা (ব্রাউজার মেনু থেকে, অন্য ট্যাবে) বা localStorage
    // মুছে গেলেও ব্রাউজারকে জিজ্ঞেস করে জানা যায় অ্যাপ ইনস্টল আছে কিনা
    let cancelled = false;
    if (!window.__pwaInstallEvent) {
      detectInstalledApp().then((installed) => {
        if (cancelled || !installed || window.__pwaInstallEvent) return;
        setWasInstalled(true);
        try {
          localStorage.setItem(installedKey, "1");
        } catch {}
      });
    }

    const mq = window.matchMedia?.("(display-mode: standalone)");
    const onModeChange = () => setIsStandalone(detectStandalone());
    mq?.addEventListener?.("change", onModeChange);

    const onBeforeInstall = (e) => {
      // ব্রাউজারের নিজের mini-infobar বন্ধ রেখে আমাদের বাটন থেকে দেখানো হয়
      e.preventDefault();
      window.__pwaInstallEvent = e;
      setInstallEvent(e);
      // prompt আবার এসেছে মানে অ্যাপ এখন ইনস্টল নেই (আনইনস্টল করা হয়েছে)
      setWasInstalled(false);
      try {
        localStorage.removeItem(installedKey);
      } catch {}
    };
    const onInstalled = () => {
      window.__pwaInstallEvent = null;
      setInstallEvent(null);
      setWasInstalled(true);
      try {
        localStorage.setItem(installedKey, "1");
      } catch {}
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      cancelled = true;
      mq?.removeEventListener?.("change", onModeChange);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [installedKey]);

  const promptInstall = useCallback(async (eventOverride) => {
    const evt = eventOverride || installEvent || window.__pwaInstallEvent;
    if (!evt) return "unavailable";
    try {
      await evt.prompt();
      const { outcome } = await evt.userChoice;
      // একটা prompt event একবারই ব্যবহার করা যায়
      window.__pwaInstallEvent = null;
      setInstallEvent(null);
      return outcome; // "accepted" | "dismissed"
    } catch {
      return "unavailable";
    }
  }, [installEvent]);

  // বাটনের কাজ: সম্ভব হলে সরাসরি ব্রাউজারের ইনস্টল ডায়ালগ, নাহলে গাইড
  //
  // ⚡ Chrome/Edge/Samsung পেজ লোডের ১–৩ সেকেন্ড পরে beforeinstallprompt দেয় —
  // তার আগে ক্লিক করলে আগে সরাসরি গাইড খুলে যেতো। এখন Chromium ব্রাউজারে
  // ক্লিকের পর সর্বোচ্চ ~৩ সেকেন্ড ইভেন্টের জন্য অপেক্ষা করা হয় (Chrome-এর
  // user-activation ~৫ সেকেন্ড টেকে, তাই prompt() তখনও কাজ করে)। ইভেন্ট
  // এলেই সরাসরি ব্রাউজারের ইনস্টল ডায়ালগ, না এলে তবেই গাইড।
  const openGuide = useCallback(async () => {
    let evt = installEvent || window.__pwaInstallEvent;

    const canNativePrompt = ["android", "chrome", "edge", "samsung"].includes(platform);
    if (!evt && canNativePrompt && !wasInstalled && "onbeforeinstallprompt" in window) {
      if (waitLeft !== null) return; // অপেক্ষা চলাকালীন আবার ক্লিক — উপেক্ষা
      const WAIT_MS = 3000;
      setWaitLeft(Math.ceil(WAIT_MS / 1000));
      evt = await new Promise((resolve) => {
        const started = Date.now();
        const tick = () => {
          if (window.__pwaInstallEvent) return resolve(window.__pwaInstallEvent);
          const elapsed = Date.now() - started;
          if (elapsed >= WAIT_MS) return resolve(null);
          setWaitLeft(Math.ceil((WAIT_MS - elapsed) / 1000));
          setTimeout(tick, 100);
        };
        tick();
      });
      setWaitLeft(null);
    }

    if (evt) {
      const outcome = await promptInstall(evt);
      if (outcome !== "unavailable") return;
    }
    setGuideOpen(true);
  }, [installEvent, platform, wasInstalled, waitLeft, promptInstall]);

  // ✅ অ্যাপ ইনস্টল থাকলে বাটনের কাজ: অ্যাপটা খোলা। Android-এ সরাসরি অ্যাপ
  // খোলে; ডেস্কটপ/iPhone-এ ব্রাউজার সেটা দেয় না — তখন গাইড মডালে "হোম
  // স্ক্রিন/ঠিকানার বার থেকে খুলুন" নির্দেশনা দেখানো হয়।
  const openApp = useCallback(async () => {
    if (isOpening) return;
    // অ্যাপের scope = manifest-এর ফোল্ডার ("/" বা "/shop/<slug>/")
    const manifestHref = document.querySelector('link[rel="manifest"]')?.href;
    const startUrl = manifestHref ? new URL("./", manifestHref).href : "/";
    setIsOpening(true);
    const opened = await openInstalledApp(startUrl);
    setIsOpening(false);
    if (!opened) setGuideOpen(true);
  }, [isOpening]);

  const closeGuide = useCallback(() => setGuideOpen(false), []);

  const value = {
    isStandalone,
    platform,
    hasNativePrompt: !!installEvent,
    wasInstalled,
    appName,
    appIcon,
    promptInstall,
    openGuide,
    isPreparing: waitLeft !== null,
    // prompt এসেছে মানে ইনস্টল নেই — তাই installEvent থাকলে false
    isInstalled: wasInstalled && !installEvent,
    openApp,
    isOpening,
  };

  return (
    <PWAContext.Provider value={value}>
      {children}
      <InstallGuide open={guideOpen} onClose={closeGuide} themeVars={themeVars} />
      {waitLeft !== null && (
        <PreparingToast seconds={waitLeft} appIcon={appIcon} appName={appName} themeVars={themeVars} />
      )}
    </PWAContext.Provider>
  );
}
