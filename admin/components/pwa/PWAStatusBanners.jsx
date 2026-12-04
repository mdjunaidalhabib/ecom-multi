"use client";

import { useEffect, useRef, useState } from "react";
import { RefreshCw, Sparkles, Wifi, WifiOff } from "lucide-react";
import { usePWA } from "./PWAProvider";

// ✅ ইন্টারনেট চলে গেলে উপরে স্থায়ী লাল বার, ফিরে এলে ৩ সেকেন্ডের সবুজ বার
function NetworkStatusBar() {
  const { isOnline } = usePWA();
  const [showBack, setShowBack] = useState(false);
  const wasOffline = useRef(false);

  useEffect(() => {
    if (!isOnline) {
      wasOffline.current = true;
      setShowBack(false);
      return;
    }
    if (!wasOffline.current) return;
    wasOffline.current = false;
    setShowBack(true);
    const t = window.setTimeout(() => setShowBack(false), 3000);
    return () => window.clearTimeout(t);
  }, [isOnline]);

  const state = !isOnline ? "offline" : showBack ? "online" : null;

  return (
    <>
      {state && (
        <div
          key={state}
          role="status"
          aria-live="polite"
          className="anim-slide-down fixed top-0 inset-x-0 z-[60] flex justify-center pointer-events-none"
          style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 0.5rem)" }}
        >
          <div
            className={`pointer-events-auto flex items-center gap-2 rounded-full px-4 py-1.5 text-[13px] font-semibold text-white shadow-lg ${
              state === "offline" ? "bg-slate-900 dark:bg-slate-700" : "bg-emerald-600"
            }`}
          >
            {state === "offline" ? (
              <>
                <WifiOff size={15} className="text-red-400" />
                ইন্টারনেট সংযোগ নেই — পরিবর্তন সেভ হবে না
              </>
            ) : (
              <>
                <Wifi size={15} />
                আবার অনলাইন
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

// ✅ নতুন service worker (অ্যাপ আপডেট) তৈরি — ব্যবহারকারী চাইলে এখনই চালু করেন
function UpdateAvailableToast() {
  const { updateAvailable, applyUpdate } = usePWA();
  const [hidden, setHidden] = useState(false);
  const [applying, setApplying] = useState(false);

  const show = updateAvailable && !hidden;

  return (
    <>
      {show && (
        <div
          role="alert"
          className="anim-rise-in fixed z-[55] inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-max sm:max-w-[92vw]"
          style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 0.75rem)" }}
        >
          <div className="flex items-center gap-3 rounded-2xl bg-slate-900 dark:bg-slate-800 text-white pl-4 pr-2 py-2 shadow-2xl ring-1 ring-white/10">
            <Sparkles size={18} className="text-amber-300 shrink-0" />
            <p className="text-[13px] leading-snug flex-1">
              <span className="font-semibold">নতুন ভার্সন এসেছে।</span>{" "}
              <span className="text-slate-300">আপডেট করতে রিফ্রেশ করুন।</span>
            </p>
            <button
              type="button"
              onClick={() => setHidden(true)}
              className="h-8 px-3 rounded-lg text-[13px] font-medium text-slate-300 hover:bg-white/10 transition-colors"
            >
              পরে
            </button>
            <button
              type="button"
              disabled={applying}
              onClick={() => {
                setApplying(true);
                applyUpdate();
              }}
              className="h-8 px-3 rounded-lg inline-flex items-center gap-1.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-70 text-[13px] font-semibold transition-colors"
            >
              <RefreshCw size={14} className={applying ? "animate-spin" : ""} />
              আপডেট
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export default function PWAStatusBanners() {
  return (
    <>
      <NetworkStatusBar />
      <UpdateAvailableToast />
    </>
  );
}
