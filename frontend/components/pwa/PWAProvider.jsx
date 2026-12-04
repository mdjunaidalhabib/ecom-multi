"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import InstallGuide from "./InstallGuide";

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
});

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
      mq?.removeEventListener?.("change", onModeChange);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [installedKey]);

  const promptInstall = useCallback(async () => {
    if (!installEvent) return "unavailable";
    try {
      await installEvent.prompt();
      const { outcome } = await installEvent.userChoice;
      // একটা prompt event একবারই ব্যবহার করা যায়
      window.__pwaInstallEvent = null;
      setInstallEvent(null);
      return outcome; // "accepted" | "dismissed"
    } catch {
      return "unavailable";
    }
  }, [installEvent]);

  // বাটনের কাজ: সম্ভব হলে সরাসরি ব্রাউজারের ইনস্টল ডায়ালগ, নাহলে গাইড
  const openGuide = useCallback(async () => {
    if (installEvent) {
      const outcome = await promptInstall();
      if (outcome !== "unavailable") return;
    }
    setGuideOpen(true);
  }, [installEvent, promptInstall]);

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
  };

  return (
    <PWAContext.Provider value={value}>
      {children}
      <InstallGuide open={guideOpen} onClose={closeGuide} themeVars={themeVars} />
    </PWAContext.Provider>
  );
}
