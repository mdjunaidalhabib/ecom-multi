"use client";

import { useState } from "react";
import { ArrowRight, MonitorDown } from "lucide-react";
import { usePWA } from "./PWAProvider";

// ✅ লগইন পেজে (পাবলিক — লগইন ছাড়াই) অ্যাপ ইনস্টলের অপশন। ক্লিক করলেই
// ব্রাউজারের ইনস্টল ডায়ালগ খোলে। ব্রাউজার সরাসরি ইনস্টল সাপোর্ট করলেই
// দেখা যায়; ইনস্টল হয়ে গেলে বা অ্যাপের ভেতরে লুকানো থাকে।
export default function LoginInstallCard({ accent = "#ea580c", rgbStr = "234,88,12", className = "" }) {
  const { canInstall, promptInstall } = usePWA();
  const [busy, setBusy] = useState(false);

  if (!canInstall) return null;

  const onClick = async () => {
    setBusy(true);
    try {
      await promptInstall();
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-label="অ্যাডমিন অ্যাপ ইনস্টল করুন"
      className={`group flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 text-left shadow-sm transition hover:border-[var(--brand,#ea580c)] disabled:opacity-70 ${className}`}
    >
      <span className="flex min-w-0 items-center gap-3">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          style={{ backgroundColor: `rgba(${rgbStr},0.1)`, color: accent }}
        >
          <MonitorDown size={17} />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-slate-900">
            Admin অ্যাপ ইনস্টল করুন
          </span>
          <span className="block truncate text-xs text-slate-500">
            মোবাইল বা ডেস্কটপে এক ট্যাপে খুলুন — কোনো স্টোর লাগবে না
          </span>
        </span>
      </span>
      <ArrowRight
        size={18}
        className="shrink-0 text-slate-400 transition group-hover:translate-x-0.5"
      />
    </button>
  );
}
