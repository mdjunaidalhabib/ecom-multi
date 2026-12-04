"use client";

import { useEffect, useRef } from "react";
import { fetchAdminSession } from "../lib/auth";

// 🔥 FIX: আগে ১০ সেকেন্ড অন্তর পোল করা হতো — এই একটামাত্র watchdog-ই ঘণ্টায়
// ৩৬০+ রিকোয়েস্ট পাঠাত (একেক admin/staff-এর জন্য আলাদা), যা Header-এর
// নিজস্ব verify কল ও dashboard-এর অন্যান্য API-এর সাথে মিলে ব্যাকএন্ডের
// global rate limit দ্রুত শেষ করে ফেলত (দেখুন backend/server.js এর
// rateLimit কমেন্ট)। ৪৫ সেকেন্ডেও সাসপেন্ড/লগআউট যথেষ্ট দ্রুত ধরা পড়ে,
// কিন্তু রিকোয়েস্ট-চাপ অনেক কমে যায়।
const SESSION_CHECK_INTERVAL_MS = 45_000;
const NOTICE_STORAGE_KEY = "shop_access_notice";

function clearClientSession(suspensionNotice = null) {
  try {
    localStorage.clear();
    sessionStorage.clear();

    if (suspensionNotice) {
      sessionStorage.setItem(
        NOTICE_STORAGE_KEY,
        JSON.stringify(suspensionNotice),
      );
    }
  } catch {
    // Storage may be unavailable in private/restricted browser modes.
  }

  document.cookie =
    "admin_token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
}

export default function AdminSessionGuard() {
  const checkingRef = useRef(false);
  const redirectedRef = useRef(false);

  useEffect(() => {
    let disposed = false;

    const handleBlocked = (status, data) => {
      if (disposed || redirectedRef.current) return;
      if (![401, 403].includes(status)) return;

      const suspensionNotice =
        data?.errorType === "SHOP_SUSPENDED"
          ? {
              errorType: data.errorType,
              message: data.message,
              contactMessage: data.contactMessage,
              suspension: data.suspension,
            }
          : null;

      redirectedRef.current = true;
      clearClientSession(suspensionNotice);
      window.location.replace("/login?shopAccess=blocked");
    };

    const checkSession = async () => {
      if (
        disposed ||
        redirectedRef.current ||
        checkingRef.current ||
        document.visibilityState === "hidden"
      ) {
        return;
      }

      checkingRef.current = true;

      try {
        const response = await fetch("/api/admin/me", {
          credentials: "include",
          cache: "no-store",
        });

        if (response.ok || disposed) return;
        if (![401, 403].includes(response.status)) return;

        const data = await response.json().catch(() => ({}));
        handleBlocked(response.status, data);
      } catch {
        // A temporary network failure must not log the admin out.
      } finally {
        checkingRef.current = false;
      }
    };

    // ⚡ প্রথম চেক আলাদা /me কল না করে Header/Sidebar-এর শেয়ার করা verify
    // রেসপন্স থেকেই নেওয়া হয় (একই protect middleware, একই 401/403 শেপ)
    fetchAdminSession().then(({ status, data }) => handleBlocked(status, data));
    const intervalId = window.setInterval(
      checkSession,
      SESSION_CHECK_INTERVAL_MS,
    );

    const handleFocus = () => checkSession();
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") checkSession();
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      disposed = true;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  return null;
}
