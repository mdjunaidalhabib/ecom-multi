"use client";

import { useEffect, useState } from "react";
import { X, Zap, Bell, WifiOff } from "lucide-react";
import { usePWA } from "./PWAProvider";

const DISMISS_KEY = "admin-pwa-install-dismissed-at";
const DISMISS_DAYS = 14;
const SHOW_DELAY_MS = 12 * 1000; // পেজে ঢুকেই বিরক্ত না করে একটু পরে

function recentlyDismissed() {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return at && Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

const PERKS = [
  { icon: Zap, text: "এক ট্যাপে খুলবে, দ্রুত লোড" },
  { icon: Bell, text: "অ্যাপের মতো আলাদা উইন্ডো" },
  { icon: WifiOff, text: "নেট গেলে পরিষ্কার নোটিশ" },
];

// ✅ লগইনের পর একবার নরমভাবে অ্যাপ ইনস্টলের প্রস্তাব — "পরে" চাপলে ১৪ দিন আর দেখায় না
export default function InstallPromptCard() {
  const { canInstall, promptInstall } = usePWA();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!canInstall || recentlyDismissed()) {
      setVisible(false);
      return;
    }
    const t = window.setTimeout(() => setVisible(true), SHOW_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [canInstall]);

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}
  };

  const install = async () => {
    const outcome = await promptInstall();
    if (outcome === "dismissed") dismiss();
    else setVisible(false);
  };

  return (
    <>
        {visible && (
          <div
            role="dialog"
            aria-label="অ্যাপ ইনস্টল করুন"
            className="anim-rise-in fixed z-40 inset-x-3 sm:inset-x-auto sm:right-5 sm:w-[360px]"
            style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 0.75rem)" }}
          >
            <div className="relative overflow-hidden rounded-2xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-[0_24px_48px_-16px_rgba(15,23,42,0.28)]">
              <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-orange-400 via-orange-500 to-amber-400" />
              <button
                type="button"
                onClick={dismiss}
                aria-label="বন্ধ করুন"
                className="absolute top-3 right-3 grid place-items-center h-8 w-8 rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors"
              >
                <X size={16} />
              </button>

              <div className="p-4 pr-12 flex gap-3.5">
                <img
                  src="/icons/icon-192.png"
                  alt=""
                  width={52}
                  height={52}
                  className="h-13 w-13 rounded-[14px] shadow-md shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-[15px] font-bold text-gray-900 dark:text-slate-100">
                    Admin অ্যাপ ইনস্টল করুন
                  </p>
                  <p className="mt-0.5 text-[13px] leading-snug text-gray-500 dark:text-slate-400">
                    ডেস্কটপ বা মোবাইলে অ্যাপের মতো চালান — কোনো স্টোর লাগবে না।
                  </p>
                </div>
              </div>

              <ul className="px-4 pb-1 grid gap-1.5">
                {PERKS.map(({ icon: Icon, text }) => (
                  <li key={text} className="flex items-center gap-2 text-[12.5px] text-gray-600 dark:text-slate-300">
                    <Icon size={14} className="text-orange-500 shrink-0" />
                    {text}
                  </li>
                ))}
              </ul>

              <div className="flex gap-2 p-4 pt-3">
                <button
                  type="button"
                  onClick={dismiss}
                  className="flex-1 h-10 rounded-xl text-sm font-semibold text-gray-600 dark:text-slate-300 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors"
                >
                  পরে
                </button>
                <button
                  type="button"
                  onClick={install}
                  className="flex-[1.6] h-10 rounded-xl text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 shadow-sm shadow-orange-600/30 transition-colors"
                >
                  ইনস্টল করুন
                </button>
              </div>
            </div>
          </div>
        )}
    </>
  );
}
