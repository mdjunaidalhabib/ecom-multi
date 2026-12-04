"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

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

const PWAContext = createContext({
  isStandalone: false,
  canInstall: false,
  isOnline: true,
  updateAvailable: false,
  promptInstall: async () => "unavailable",
  applyUpdate: () => {},
});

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
  const [isStandalone, setIsStandalone] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [installEvent, setInstallEvent] = useState(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const waitingWorkerRef = useRef(null);
  const reloadingRef = useRef(false);

  useThemeColorSync();

  // ---------- environment: standalone / online ----------
  useEffect(() => {
    setIsStandalone(detectStandalone());
    setIsOnline(navigator.onLine);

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
      setInstallEvent(e);
    };
    // ইনস্টল হয়ে গেলে বাটন লুকিয়ে যায়
    const onInstalled = () => setInstallEvent(null);
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!installEvent) return "unavailable";
    try {
      await installEvent.prompt();
      const { outcome } = await installEvent.userChoice;
      // একটা prompt event একবারই ব্যবহার করা যায়
      setInstallEvent(null);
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

  const applyUpdate = useCallback(() => {
    const worker = waitingWorkerRef.current;
    if (!worker) {
      window.location.reload();
      return;
    }
    worker.postMessage({ type: "SKIP_WAITING" });
  }, []);

  const value = {
    isStandalone,
    // ব্রাউজার সরাসরি ইনস্টল সাপোর্ট করলে আর অ্যাপ এখনো ইনস্টল না হলে
    canInstall: !isStandalone && !!installEvent,
    isOnline,
    updateAvailable,
    promptInstall,
    applyUpdate,
  };

  return <PWAContext.Provider value={value}>{children}</PWAContext.Provider>;
}
