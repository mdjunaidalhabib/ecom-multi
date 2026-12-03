"use client";

import NextImage from "next/image";
import { useEffect, useRef, useState } from "react";
import cloudinaryLoader from "../lib/cloudinaryLoader";

/**
 * ✅ next/image-এর drop-in বদলি — ছবি "হারিয়ে যাওয়া" ঠেকাতে।
 *
 * সমস্যা: image host (বিশেষ করে Cloudflare-এর rate-limited `pub-…r2.dev`
 * ঠিকানা, বা যেকোনো CDN-এর মুহূর্তের সমস্যা) কোনো একটা request ফেল করলে
 * ব্রাউজার সেই <img> আর কখনো আবার চেষ্টা করে না — ভিড়ের সময় কিছু কিছু
 * product ছবি ফাঁকা/ভাঙা থেকে যেত, রিফ্রেশ না করা পর্যন্ত।
 *
 * সমাধান:
 *   - ফেল করলে ১, ৩, ৮ সেকেন্ড পর পর আবার চেষ্টা (URL-এ ছোট `_r` query
 *     দিয়ে, যাতে ব্রাউজার আগের ব্যর্থ উত্তরটা cache থেকে না দেয়)।
 *   - অপেক্ষার সময় ভাঙা-ছবির আইকন লুকানো থাকে।
 *   - সব চেষ্টা শেষ হলে: caller-এর নিজের onError থাকলে সেটা চলে (যেমন
 *     Navbar লোগোর বদলে নাম দেখানো), না থাকলে /no-image.svg।
 *   - loader ডিফল্টভাবে cloudinaryLoader — আলাদা করে দিলে সেটাই চলে।
 */
const RETRY_DELAYS_MS = [1000, 3000, 8000];
const DEFAULT_FALLBACK = "/no-image.svg";

function withRetryParam(src, attempt) {
  if (!attempt || typeof src !== "string") return src;
  if (src.startsWith("data:") || src.startsWith("blob:")) return src;
  const separator = src.includes("?") ? "&" : "?";
  return `${src}${separator}_r=${attempt}`;
}

export default function SmartImage({
  src,
  onError,
  fallbackSrc = DEFAULT_FALLBACK,
  loader = cloudinaryLoader,
  style,
  ...rest
}) {
  const [state, setState] = useState({ src, attempt: 0, waiting: false, failed: false });
  const timerRef = useRef(null);

  // src বদলালে (অন্য product/ছবি) নতুন করে শুরু
  if (state.src !== src) {
    setState({ src, attempt: 0, waiting: false, failed: false });
  }

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const handleError = (event) => {
    if (state.attempt < RETRY_DELAYS_MS.length) {
      const nextAttempt = state.attempt + 1;
      setState((s) => ({ ...s, waiting: true }));
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setState((s) =>
          s.src === src ? { ...s, attempt: nextAttempt, waiting: false } : s
        );
      }, RETRY_DELAYS_MS[state.attempt]);
      return;
    }

    setState((s) => ({ ...s, waiting: false, failed: true }));
    onError?.(event);
  };

  const useFallback = !src || (state.failed && !onError);
  const effectiveSrc = useFallback ? fallbackSrc : withRetryParam(src, state.attempt);

  return (
    <NextImage
      {...rest}
      src={effectiveSrc}
      loader={loader}
      style={state.waiting ? { ...style, visibility: "hidden" } : style}
      onError={useFallback ? undefined : handleError}
    />
  );
}
