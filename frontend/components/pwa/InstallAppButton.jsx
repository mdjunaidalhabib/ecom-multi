"use client";

import { Download, Loader2, Smartphone } from "lucide-react";
import { usePWA } from "./PWAProvider";

/**
 * ✅ "অ্যাপ ইনস্টল" বাটন — কাস্টমার যেকোনো সময় শপটা অ্যাপ হিসেবে ইনস্টল করতে পারেন।
 *   • ব্রাউজার সরাসরি install prompt দিলে → এক ক্লিকে ইনস্টল ডায়ালগ
 *   • না দিলে (iPhone, Facebook ব্রাউজার, আগে বাতিল করা ইত্যাদি) → ধাপে ধাপে গাইড
 *   • ইনস্টল করা অ্যাপের ভেতরে (standalone) চললে বাটন লুকানো
 *
 * থিম অনুযায়ী লুক আলাদা, তাই রঙ/আকার className দিয়ে Footer/Navbar থেকে আসে।
 *   variant="badge" → ফুটারের এক লাইনের পিল বাটন (আইকন + লেখা), থিমের রঙে
 *   variant="row"   → মোবাইল সাইডবারের এক লাইনের হালকা লিংক (বাকি মেনু লিংকের মতো)
 *   variant="icon"  → শুধু আইকন (+ ঐচ্ছিক label)
 */
export default function InstallAppButton({
  variant = "icon",
  className = "",
  iconClassName = "h-4 w-4",
  label = "অ্যাপ ইনস্টল",
  labelClassName = "",
  onClick,
}) {
  const { isStandalone, hasNativePrompt, openGuide, isPreparing } = usePWA();

  if (isStandalone) return null;

  const handleClick = () => {
    if (isPreparing) return;
    onClick?.();
    openGuide();
  };

  // এক ক্লিকেই ইনস্টল সম্ভব — ছোট সবুজ বিন্দু দিয়ে বোঝানো
  const readyDot = hasNativePrompt && (
    <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-white" />
  );

  if (variant === "badge") {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-busy={isPreparing}
        aria-label="অ্যাপ ইনস্টল করুন"
        className={`relative inline-flex items-center gap-2 text-sm font-semibold transition-colors duration-200 active:scale-[0.98] ${className}`}
      >
        {isPreparing ? <Loader2 className={`${iconClassName} animate-spin`} /> : <Smartphone className={iconClassName} />}
        অ্যাপ ইনস্টল করুন
        {readyDot}
      </button>
    );
  }

  if (variant === "row") {
    return (
      <button type="button" onClick={handleClick}
        aria-busy={isPreparing} className={`flex w-full items-center text-left ${className}`}>
        <span className="relative">
          {isPreparing ? <Loader2 className={`${iconClassName} animate-spin`} /> : <Download className={iconClassName} />}
          {readyDot}
        </span>
        <span className="flex-1">{label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
        aria-busy={isPreparing}
      title="অ্যাপ হিসেবে ইনস্টল করুন"
      aria-label="অ্যাপ ইনস্টল করুন"
      className={`relative ${className}`}
    >
      {isPreparing ? <Loader2 className={`${iconClassName} animate-spin`} /> : <Download className={iconClassName} />}
      {label && <span className={labelClassName}>{label}</span>}
      {readyDot}
    </button>
  );
}
