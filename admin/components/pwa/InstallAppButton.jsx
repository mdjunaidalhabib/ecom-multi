"use client";

import { CheckCircle2, Loader2, MonitorDown } from "lucide-react";
import { usePWA } from "./PWAProvider";

/**
 * ✅ "অ্যাপ ইনস্টল" বাটন — ক্লিক করলেই ব্রাউজারের ইনস্টল ডায়ালগ খোলে।
 * ব্রাউজার যখন সরাসরি ইনস্টল সাপোর্ট করে (Chrome/Edge/Android) আর অ্যাপ
 * এখনো ইনস্টল হয়নি, তখনই দেখা যায়; ইনস্টল হয়ে গেলে নিজে থেকেই লুকায়।
 *
 * variant: "icon" (Header — বড় স্ক্রিনে লেবেলসহ) | "full" (মেনুতে পূর্ণ বাটন)
 */
export default function InstallAppButton({ className = "flex", variant = "icon" }) {
  const { canInstall, promptInstall, isInstalled, openApp, isOpening } = usePWA();

  // ইনস্টল করা থাকলে "অ্যাপ ইনস্টল করা আছে" — ক্লিকে অ্যাপ খোলে
  if (!canInstall && !isInstalled) return null;

  const styles =
    variant === "full"
      ? "items-center justify-center gap-2 w-full h-10 rounded-xl px-3 text-sm font-semibold"
      : "items-center justify-center gap-1.5 h-9 rounded-full w-9 lg:w-auto lg:px-3";

  return (
    <button
      type="button"
      onClick={isInstalled ? openApp : promptInstall}
      disabled={isOpening}
      title={isInstalled ? "ক্লিক করলে অ্যাপে খুলবে" : "অ্যাপ হিসেবে ইনস্টল করুন"}
      aria-label={isInstalled ? "অ্যাপ ইনস্টল করা আছে — অ্যাপে খুলুন" : "অ্যাপ ইনস্টল করুন"}
      className={`border border-orange-200 dark:border-orange-500/30 bg-orange-50 dark:bg-orange-500/10 text-orange-700 dark:text-orange-300 hover:bg-orange-100 dark:hover:bg-orange-500/20 transition-colors shrink-0 ${styles} ${className}`}
    >
      {isOpening ? (
        <Loader2 size={17} className="animate-spin" />
      ) : isInstalled ? (
        <CheckCircle2 size={17} />
      ) : (
        <MonitorDown size={17} />
      )}
      <span className={variant === "full" ? "" : "hidden lg:inline text-xs font-semibold"}>
        {isInstalled ? "অ্যাপ ইনস্টল করা আছে" : "অ্যাপ ইনস্টল"}
      </span>
    </button>
  );
}
