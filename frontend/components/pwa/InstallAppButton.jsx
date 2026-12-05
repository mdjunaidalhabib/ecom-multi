"use client";

import { CheckCircle2, Download, Loader2, Smartphone } from "lucide-react";
import { usePWA } from "./PWAProvider";

/**
 * ✅ "অ্যাপ ইনস্টল" বাটন — কাস্টমার যেকোনো সময় শপটা অ্যাপ হিসেবে ইনস্টল করতে পারেন।
 *   • ব্রাউজার সরাসরি install prompt দিলে → এক ক্লিকে ইনস্টল ডায়ালগ
 *   • না দিলে (iPhone, Facebook ব্রাউজার, আগে বাতিল করা ইত্যাদি) → ধাপে ধাপে গাইড
 *   • অ্যাপ আগেই ইনস্টল করা থাকলে → "অ্যাপ ইনস্টল করা আছে", ক্লিকে অ্যাপ খোলে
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
  installedLabel = "অ্যাপ ইনস্টল করা আছে",
  labelClassName = "",
  onClick,
}) {
  const { isStandalone, hasNativePrompt, openGuide, isPreparing, isInstalled, openApp, isOpening } = usePWA();

  if (isStandalone) return null;

  const busy = isPreparing || isOpening;

  const handleClick = () => {
    if (busy) return;
    onClick?.();
    if (isInstalled) openApp();
    else openGuide();
  };

  const Icon = busy ? Loader2 : isInstalled ? CheckCircle2 : null;
  const renderIcon = (Fallback) => {
    const C = Icon || Fallback;
    return <C className={`${iconClassName} ${busy ? "animate-spin" : ""}`} />;
  };

  const text = isInstalled ? installedLabel : label;
  const a11y = isInstalled ? "অ্যাপটি ইনস্টল করা আছে — অ্যাপে খুলুন" : "অ্যাপ ইনস্টল করুন";
  const title = isInstalled ? "ক্লিক করলে অ্যাপে খুলবে" : "অ্যাপ হিসেবে ইনস্টল করুন";

  // এক ক্লিকেই ইনস্টল সম্ভব — ছোট সবুজ বিন্দু দিয়ে বোঝানো
  const readyDot = hasNativePrompt && !isInstalled && (
    <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-white" />
  );

  if (variant === "badge") {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-busy={busy}
        aria-label={a11y}
        title={title}
        className={`relative inline-flex items-center gap-2 text-sm font-semibold transition-colors duration-200 active:scale-[0.98] ${className}`}
      >
        {renderIcon(Smartphone)}
        {isInstalled ? installedLabel : "অ্যাপ ইনস্টল করুন"}
        {readyDot}
      </button>
    );
  }

  if (variant === "row") {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-busy={busy}
        aria-label={a11y}
        title={title}
        className={`flex w-full items-center text-left ${className}`}
      >
        <span className="relative">
          {renderIcon(Download)}
          {readyDot}
        </span>
        <span className="flex-1">{text}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-busy={busy}
      title={title}
      aria-label={a11y}
      className={`relative ${className}`}
    >
      {renderIcon(Download)}
      {label && <span className={labelClassName}>{text}</span>}
      {readyDot}
    </button>
  );
}
