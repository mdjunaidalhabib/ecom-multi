// public/admin-sw.js — Admin PWA service worker
//
// 🔒 নিরাপত্তা নীতি (বদলাবেন না):
//   • HTML পেজ আর /api/* কখনো ক্যাশ হবে না — না হলে লগআউটের পরে বা
//     ডোমেইন বদলের পরেও পুরোনো "লগইন করা" ড্যাশবোর্ড আর অর্ডার/কাস্টমারের
//     ডেটা ব্রাউজার থেকে দেখা যেত।
//   • নেটওয়ার্ক না থাকলে পেজের বদলে শুধু একটা static offline পেজ দেখানো হয়
//     (কোনো ডেটা ছাড়া)।
//   • শুধু build-hash করা static ফাইল (JS/CSS/font) আর public আইকন/ছবি ক্যাশ হয়।
//
// 🔄 আপডেট: নতুন SW install হয়ে "waiting" অবস্থায় থাকে; অ্যাপ ব্যবহারকারীকে
// "নতুন ভার্সন" নোটিশ দেখায়, আর তিনি চাইলে SKIP_WAITING মেসেজ পাঠিয়ে চালু করে।
// এই ফাইলে কিছু বদলালে VERSION বাড়ান।

const VERSION = "v4";
const PREFIX = "shop-admin";
const PRECACHE = `${PREFIX}-precache-${VERSION}`;
const STATIC_CACHE = `${PREFIX}-static-${VERSION}`;
const ASSET_CACHE = `${PREFIX}-assets-${VERSION}`;

const OFFLINE_URL = "/offline.html";
const PRECACHE_URLS = [
  OFFLINE_URL,
  "/icons/icon-192.png",
  "/icons/favicon-32.png",
];

// প্রতি deploy-এ নতুন hash-যুক্ত ফাইল আসে — ক্যাশ অসীম বড় না হতে সীমা
const MAX_STATIC_ENTRIES = 250;
const MAX_ASSET_ENTRIES = 80;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(PRECACHE);
      // cache: "reload" → HTTP ক্যাশ এড়িয়ে সর্বশেষ কপি নেওয়া
      await cache.addAll(
        PRECACHE_URLS.map((url) => new Request(url, { cache: "reload" })),
      );
      // প্রথমবার ইনস্টলে (কোনো পুরোনো SW নেই) অপেক্ষার দরকার নেই
      if (!self.registration.active) await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([PRECACHE, STATIC_CACHE, ASSET_CACHE]);
      const names = await caches.keys();
      // পুরোনো ভার্সনের ক্যাশ — আগের "habibs-admin-*" সহ — মুছে ফেলা
      await Promise.all(
        names
          .filter(
            (n) =>
              !keep.has(n) &&
              (n.startsWith(`${PREFIX}-`) || n.startsWith("habibs-admin")),
          )
          .map((n) => caches.delete(n)),
      );
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable();
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const type = event.data?.type;
  if (type === "SKIP_WAITING") self.skipWaiting();
  if (type === "GET_VERSION") event.ports?.[0]?.postMessage({ version: VERSION });
});

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  // keys() insertion order-এ আসে — সবচেয়ে পুরোনোগুলো আগে মোছা হয়
  for (let i = 0; i < keys.length - maxEntries; i++) {
    await cache.delete(keys[i]);
  }
}

// /_next/static/* — ফাইলনেমে build hash থাকে, তাই কন্টেন্ট কখনো বদলায় না: cache-first
async function cacheFirst(event, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(event.request);
  if (cached) return cached;

  const res = await fetch(event.request);
  if (res.ok && res.type === "basic") {
    event.waitUntil(
      cache.put(event.request, res.clone()).then(() => trimCache(cacheName, maxEntries)),
    );
  }
  return res;
}

// public আইকন/ছবি — বদলাতে পারে: ক্যাশ থেকে সাথে সাথে দেখাও, পেছনে আপডেট করো
async function staleWhileRevalidate(event, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(event.request);

  const network = fetch(event.request)
    .then(async (res) => {
      if (res.ok && res.type === "basic") {
        await cache.put(event.request, res.clone());
        await trimCache(cacheName, maxEntries);
      }
      return res;
    })
    .catch(() => undefined);

  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  return (await network) || Response.error();
}

// পেজ নেভিগেশন — সবসময় নেটওয়ার্ক (ক্যাশ নয়); নেটওয়ার্ক না থাকলে offline পেজ
async function networkOnlyNavigation(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
    return await fetch(event.request);
  } catch {
    const cache = await caches.open(PRECACHE);
    return (
      (await cache.match(OFFLINE_URL)) ||
      new Response("অফলাইন — ইন্টারনেট সংযোগ চেক করুন।", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8" },
      })
    );
  }
}

const ASSET_PATTERN = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|woff2?)$/i;

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // শুধু নিজের origin — backend/CDN/Google Fonts ব্রাউজার নিজেই সামলাবে
  if (url.origin !== self.location.origin) return;

  // 🚫 API — কখনো ছোঁয়া হবে না
  if (url.pathname.startsWith("/api/")) return;

  if (req.mode === "navigate") {
    event.respondWith(networkOnlyNavigation(event));
    return;
  }

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(event, STATIC_CACHE, MAX_STATIC_ENTRIES));
    return;
  }

  // public ফোল্ডারের আইকন/ছবি/ফন্ট (Next image optimizer /_next/image বাদে)
  if (ASSET_PATTERN.test(url.pathname) && !url.pathname.startsWith("/_next/")) {
    event.respondWith(staleWhileRevalidate(event, ASSET_CACHE, MAX_ASSET_ENTRIES));
  }

  // বাকি সব (RSC payload, manifest ইত্যাদি) — সরাসরি নেটওয়ার্ক
});
