import { cache } from "react";
import { headers } from "next/headers";

// Server Component data fetching — calls the backend directly (no /api proxy
// hop, since this already runs on the Next.js server) and uses Next's fetch
// cache so repeat visits within the window are served without hitting the
// backend at all. `revalidate` should stay close to the backend's own
// micro-cache TTL (see backend/src/middlewares/cacheResponse.js).
const BACKEND_API_URL = process.env.BACKEND_API_URL;
const INTERNAL_API_KEY = process.env.INTERNAL_API_KEY || "";

export async function serverFetch(path, { revalidate = 30, ...options } = {}) {
  if (!BACKEND_API_URL) {
    throw new Error("BACKEND_API_URL is not set");
  }

  // frontend/src/middleware.js already resolved this request to a shop and
  // stamped x-shop-slug (path-based /shop/<slug>) or x-shop-domain (custom
  // domain) on it — forward whichever is present so the backend scopes this
  // fetch to the right shop instead of resolving with no signal at all.
  const incomingHeaders = await headers();
  const shopHeaders = {};
  const shopSlug = incomingHeaders.get("x-shop-slug");
  const shopDomain = incomingHeaders.get("x-shop-domain");
  if (shopSlug) shopHeaders["x-shop-slug"] = shopSlug;
  if (shopDomain) shopHeaders["x-shop-domain"] = shopDomain;

  // 🔥 FIX (রিফ্রেশে মাঝে মাঝে শপের বদলে ECMS landing আসা): backend-এর
  // rate limiter (backend/server.js) লগইন-বিহীন ট্রাফিক IP দিয়ে গোনে। এই
  // SSR fetch গুলো ব্রাউজার থেকে নয়, Next.js সার্ভার থেকে যায় — তাই আগে সব
  // শপের সব ভিজিটরের SSR request একটাই IP (frontend সার্ভারের) bucket-এ পড়ত,
  // ১৫ মিনিটে ১২০০ ছাড়ালেই /shop-info 429 দিত আর ShopLayout সেটাকে "শপ নেই"
  // ধরে PlatformLanding দেখাত। /api proxy route-এর মতোই আসল ভিজিটরের IP
  // (reverse proxy-র বসানো x-forwarded-for) ফরওয়ার্ড করা হচ্ছে, যাতে প্রতিটা
  // ভিজিটর নিজের bucket পায়।
  const forwardedFor = incomingHeaders.get("x-forwarded-for");
  const realIp = incomingHeaders.get("x-real-ip");
  if (forwardedFor) shopHeaders["x-forwarded-for"] = forwardedFor;
  if (realIp) shopHeaders["x-real-ip"] = realIp;

  // 🔥 FIX (ভিড়ের সময় সব শপে 500): এটা ভিজিটরের ব্রাউজার নয়, আমাদের নিজের
  // frontend সার্ভার — backend-কে গোপন key দিয়ে সেটা প্রমাণ করা হয়, যাতে এই
  // SSR fetch গুলো ভিজিটর IP-এর rate limit (CGNAT-এ হাজারো কাস্টমার একই IP)
  // খরচ না করে। দেখুন backend/server.js → isTrustedInternalRequest।
  if (INTERNAL_API_KEY) shopHeaders["x-internal-key"] = INTERNAL_API_KEY;

  // Next's fetch cache keys on the request URL (+ a few options) but not on
  // arbitrary headers — without this, two different shops requesting the
  // same backend path (e.g. every shop's homepage calling "/products")
  // would collide on one cached response. Folding the shop identity into
  // the URL itself (a query param the backend safely ignores) forces a
  // distinct cache entry per shop.
  const shopCacheKey = shopSlug || shopDomain || "";
  const base = BACKEND_API_URL.replace(/\/$/, "");
  const separator = path.includes("?") ? "&" : "?";
  const url = shopCacheKey
    ? `${base}${path}${separator}__shop=${encodeURIComponent(shopCacheKey)}`
    : `${base}${path}`;

  const res = await fetch(url, {
    ...options,
    headers: { ...shopHeaders, ...(options.headers || {}) },
    next: { revalidate },
  });

  if (!res.ok) {
    let body = null;
    try {
      body = await res.json();
    } catch {
      // Non-JSON error body — leave body null, status is still useful.
    }
    const error = new Error(`API error: ${res.status} → ${path}`);
    error.status = res.status;
    error.body = body;
    throw error;
  }

  return res.json();
}

// Shop identity + which storefront theme to render (see backend
// controllers/shop/public.shop.controller.js). Called from both
// shop/[shopSlug]/layout.js and page.js — Next's per-request fetch cache
// dedupes the two calls into one actual backend hit.
//
// revalidate: 0 (never cached by Next) — this response also carries the
// suspended/active gate that ShopLayout uses to block a suspended shop's
// storefront, so it can't ride the default 30s Data Cache: an admin
// suspending a shop needs that to take effect on the very next request, not
// up to 30s later. The backend already micro-caches shop lookups for 60s
// and invalidates that cache instantly on status change (publicShopResolver.js),
// so this still doesn't hit MongoDB on every request.
//
// 🔥 FIX (ভিড়/deploy-এর সময় সব শপে "500 সার্ভারে কিছু সমস্যা হয়েছে"):
// পুরো storefront এই একটা call-এর উপর দাঁড়িয়ে — আগে backend এক মুহূর্ত
// ব্যস্ত/restart/429 হলেই (মাত্র ৩০০ms-এর একটা retry-এর পর) পেজ ভেঙে যেত।
// এখন:
//   ১) সাময়িক error-এ (network, 5xx, 429) exponential backoff সহ ৩ বার চেষ্টা।
//   ২) তারপরও ব্যর্থ হলে "stale-if-error": এই শপের শেষ সফল উত্তরটা (এই
//      সার্ভার প্রসেসের মেমরিতে রাখা) দিয়ে পেজ চালিয়ে দেওয়া হয় — কাস্টমার
//      error দেখে না। নিশ্চিত "শপ নেই/suspended" (404/403) উত্তর কখনো
//      stale দিয়ে ঢাকা হয় না, সেগুলো সাথে সাথে throw হয়।
const SHOP_INFO_RETRY_DELAYS_MS = [250, 750];
const SHOP_INFO_STALE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SHOP_INFO_CACHE_MAX_ENTRIES = 2000;
const lastGoodShopInfo = new Map();

export function isTransientApiError(err) {
  const status = err?.status;
  return !status || status === 429 || status >= 500;
}

async function getShopCacheKey() {
  const h = await headers();
  return h.get("x-shop-slug") || h.get("x-shop-domain") || "";
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// React cache(): একই request-এর layout + page + generateMetadata তিনজনেই একটাই
// ফলাফল (retry/stale সহ) শেয়ার করে — তিনবার আলাদা retry-লুপ চলে না।
export const getShopInfo = cache(async function getShopInfo() {
  const cacheKey = await getShopCacheKey();
  let lastError;

  for (let attempt = 0; attempt <= SHOP_INFO_RETRY_DELAYS_MS.length; attempt++) {
    try {
      // retry-তে আলাদা URL — নাহলে Next-এর per-request fetch memoization
      // হুবহু আগের ব্যর্থ উত্তরটাই আবার ফেরত দেয় (backend query টা উপেক্ষা করে)।
      const path = attempt === 0 ? "/shop-info" : `/shop-info?__retry=${attempt}`;
      const data = await serverFetch(path, { revalidate: 0 });
      if (cacheKey) {
        // Map insertion order = LRU-ish: পুরনোটা মুছে নতুন করে বসানো
        lastGoodShopInfo.delete(cacheKey);
        lastGoodShopInfo.set(cacheKey, { data, at: Date.now() });
        if (lastGoodShopInfo.size > SHOP_INFO_CACHE_MAX_ENTRIES) {
          lastGoodShopInfo.delete(lastGoodShopInfo.keys().next().value);
        }
      }
      return data;
    } catch (err) {
      if (!isTransientApiError(err)) throw err;
      lastError = err;
      if (attempt < SHOP_INFO_RETRY_DELAYS_MS.length) {
        await sleep(SHOP_INFO_RETRY_DELAYS_MS[attempt]);
      }
    }
  }

  const stale = cacheKey ? lastGoodShopInfo.get(cacheKey) : null;
  if (stale && Date.now() - stale.at < SHOP_INFO_STALE_MAX_AGE_MS) {
    console.warn(
      `[shop-info] backend unavailable (${lastError?.message}) — serving last good copy for "${cacheKey}"`
    );
    return stale.data;
  }

  console.error(`[shop-info] backend unavailable for "${cacheKey}":`, lastError);
  throw lastError;
});

// Single-product ad landing page — publicly readable only when isPublished
// (backend/controllers/landingPage/public.landingPage.controller.js 404s
// otherwise). Called from shop/[shopSlug]/lp/[landingSlug]/page.jsx.
export async function getLandingPageBySlug(slug) {
  return serverFetch(`/landing-pages/by-slug/${encodeURIComponent(slug)}`);
}
