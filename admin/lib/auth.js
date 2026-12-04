// lib/auth.js

// ⚡ PERF: আগে Header, Sidebar, AdminMainContent (useCurrentAdmin) — তিনজনই
// প্রতি পেজ-লোডে আলাদা করে `/api/admin/verify` ডাকত (প্রতিটা কল Next proxy →
// backend → DB)। এখন একটা module-level in-flight promise + ছোট cache দিয়ে
// সবাই একটাই রেসপন্স শেয়ার করে।
//
// cache শুধু এই ট্যাবের memory-তে থাকে (localStorage নয়) — তাই হার্ড রিফ্রেশ/
// নতুন ট্যাবে সবসময় fresh verify হয়, role/permission বদলালে পরের রিফ্রেশেই
// প্রতিফলিত হয় (আগের আচরণ অপরিবর্তিত)।
const SESSION_CACHE_TTL_MS = 60_000;

let sessionCache = null; // { at, result }
let sessionInFlight = null; // Promise<result> | null

function clearClientAuthStorage() {
  if (typeof window === "undefined") return;
  try {
    localStorage.clear();
    sessionStorage.clear();
  } catch {
    // restricted storage mode
  }
  document.cookie =
    "admin_token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
}

/**
 * পুরো verify রেসপন্স (admin + shops + lockedShopId) এবং HTTP status দেয়।
 * result: { ok, status, data }
 *  - ok=false, status=0 → নেটওয়ার্ক সমস্যা (লগআউট করা হয় না)
 */
export function fetchAdminSession({ force = false } = {}) {
  if (
    !force &&
    sessionCache &&
    Date.now() - sessionCache.at < SESSION_CACHE_TTL_MS
  ) {
    return Promise.resolve(sessionCache.result);
  }
  if (!force && sessionInFlight) return sessionInFlight;

  sessionInFlight = (async () => {
    try {
      const res = await fetch("/api/admin/verify", {
        method: "GET",
        credentials: "include",
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      const result = { ok: res.ok, status: res.status, data };

      if (res.ok) {
        sessionCache = { at: Date.now(), result };
      } else {
        sessionCache = null;
        // ❌ token invalid / expired / unauthorized
        clearClientAuthStorage();
      }
      return result;
    } catch (error) {
      console.error("⚠️ Auth check failed:", error);
      sessionCache = null;
      return { ok: false, status: 0, data: {} };
    } finally {
      sessionInFlight = null;
    }
  })();

  return sessionInFlight;
}

// প্রোফাইল আপডেট ইত্যাদির পর পরের কলে fresh ডেটা আনতে
export function invalidateAdminSession() {
  sessionCache = null;
}

// 🔹 বর্তমানে লগইন করা admin আনবে
export async function getAdmin() {
  const result = await fetchAdminSession();
  return result.ok ? result.data?.admin || null : null;
}

// 🔹 লগআউট ফাংশন
export async function logoutAdmin() {
  sessionCache = null;
  try {
    const API_BASE = "/api";

    // logout রিকোয়েস্ট ফেল করলেও নিচের লোকাল ক্লিনআপ যেন অবশ্যই চলে
    await fetch(`${API_BASE}/admin/logout`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    }).catch((err) => console.error("⚠️ Logout request failed:", err));

    // ✅ সব auth/cache remove
    if (typeof window !== "undefined") {
      document.cookie =
        "admin_token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";

      localStorage.clear();
      sessionStorage.clear();

      if ("caches" in window) {
        const cacheNames = await caches.keys();

        await Promise.all(
          cacheNames.map((cacheName) => caches.delete(cacheName)),
        );
      }

      window.location.replace("/login");
    }

    return true;
  } catch (error) {
    console.error("⚠️ Logout error:", error);

    return false;
  }
}
