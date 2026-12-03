"use client";

import { useCallback, useEffect, useRef, useState, startTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import useShopPath from "../../hooks/useShopPath";

// ✅ সাময়িক সার্ভার সমস্যায় (backend ব্যস্ত/restart) কাস্টমারকে technical
// error না দেখিয়ে নিজে থেকেই সেরে ওঠার চেষ্টা:
//   - কয়েক সেকেন্ড পর পর (ক্রমশ বেশি বিরতিতে) সার্ভার থেকে পেজ আবার আনে।
//     শুধু reset() যথেষ্ট নয় — সার্ভার কম্পোনেন্টের error-এ router.refresh()
//     দিয়ে নতুন করে server render করাতে হয়।
//   - সর্বোচ্চ কয়েকবার, তারপর থামে (অনন্ত reload loop নয়)।
//   - Production-এ ইংরেজি technical message দেখায় না; শুধু ছোট একটা
//     reference কোড (error.digest) — সার্ভার লগে ঠিক এই error খুঁজে পেতে।
const AUTO_RETRY_DELAYS_SEC = [3, 6, 12];

// retry আবার ব্যর্থ হলে এই কম্পোনেন্ট নতুন করে mount হয় — তাই গণনা
// কম্পোনেন্ট state-এ নয়, module-এ রাখা (নাহলে অনন্ত loop)। শেষ চেষ্টার
// ১ মিনিট পরে নতুন কোনো error এলে আবার শূন্য থেকে শুরু।
const autoRetryState = { count: 0, lastAt: 0 };
const AUTO_RETRY_RESET_AFTER_MS = 60 * 1000;

function getStartingAttempt() {
  if (Date.now() - autoRetryState.lastAt > AUTO_RETRY_RESET_AFTER_MS) {
    autoRetryState.count = 0;
  }
  return autoRetryState.count;
}

export default function Error({ error, reset }) {
  const router = useRouter();
  const { base } = useShopPath();
  const [attempt, setAttempt] = useState(getStartingAttempt);
  const [countdown, setCountdown] = useState(
    AUTO_RETRY_DELAYS_SEC[Math.min(attempt, AUTO_RETRY_DELAYS_SEC.length - 1)]
  );
  const timerRef = useRef(null);

  const retry = useCallback(() => {
    startTransition(() => {
      router.refresh();
      reset();
    });
  }, [router, reset]);

  useEffect(() => {
    console.error(error);
  }, [error]);

  useEffect(() => {
    if (attempt >= AUTO_RETRY_DELAYS_SEC.length) return;
    let remaining = AUTO_RETRY_DELAYS_SEC[attempt];
    setCountdown(remaining);
    clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      remaining -= 1;
      setCountdown(remaining);
      if (remaining <= 0) {
        clearInterval(timerRef.current);
        autoRetryState.count = attempt + 1;
        autoRetryState.lastAt = Date.now();
        setAttempt(attempt + 1);
        retry();
      }
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [attempt, retry]);

  const autoRetrying = attempt < AUTO_RETRY_DELAYS_SEC.length;
  const isDev = process.env.NODE_ENV !== "production";

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 text-center px-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-sm ring-1 ring-gray-100">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50">
          <svg
            className={`h-7 w-7 text-amber-500 ${autoRetrying ? "animate-spin" : ""}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path strokeLinecap="round" d="M21 12a9 9 0 1 1-3-6.7" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 3v6h-6" />
          </svg>
        </div>

        <h1 className="text-xl font-semibold text-gray-800">
          একটু অপেক্ষা করুন
        </h1>
        <p className="mt-2 text-gray-600">
          এই মুহূর্তে সাইটে অনেক ভিজিটর অথবা সাময়িক একটা সমস্যা হচ্ছে।
        </p>

        <p className="mt-4 text-sm text-gray-500" aria-live="polite">
          {autoRetrying
            ? `${countdown} সেকেন্ডের মধ্যে আবার চেষ্টা করা হচ্ছে…`
            : "কিছুক্ষণ পর নিচের বাটনে চাপ দিয়ে আবার চেষ্টা করুন।"}
        </p>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <button
            onClick={() => {
              clearInterval(timerRef.current);
              retry();
            }}
            className="px-6 py-2.5 text-white bg-gray-900 rounded-lg hover:bg-gray-800 transition"
          >
            এখনই আবার চেষ্টা করুন
          </button>
          <Link
            href={base || "/"}
            className="px-6 py-2.5 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition"
          >
            হোমে ফিরে যান
          </Link>
        </div>

        {isDev && error?.message && (
          <p className="mt-6 text-xs text-red-500 break-words">{error.message}</p>
        )}
        {error?.digest && (
          <p className="mt-6 text-[11px] text-gray-400">রেফারেন্স: {error.digest}</p>
        )}
      </div>
    </div>
  );
}
