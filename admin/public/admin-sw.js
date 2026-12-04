// public/admin-sw.js
//
// ⚠️ শুধু static ফাইল (JS/CSS/ছবি/আইকন) ক্যাশ হবে।
// HTML পেজ আর /api/* কখনো ক্যাশ হবে না — না হলে নেটওয়ার্ক/ডোমেইন না থাকলেও
// পুরোনো "লগইন করা" ড্যাশবোর্ড আর অর্ডার/কাস্টমারের ডেটা ব্রাউজার থেকে দেখা যেত।

const CACHE_NAME = "habibs-admin-v3";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // ✅ পুরোনো ভার্সনের ক্যাশ (যেখানে পেজ/API জমা ছিল) মুছে ফেলা
      const names = await caches.keys();
      await Promise.all(
        names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // ✅ only same-origin GET
  if (req.method !== "GET" || url.origin !== location.origin) return;

  const isStatic =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/images/") ||
    url.pathname.startsWith("/icons/");

  // 🚫 বাকি সব (পেজ, /api/*) সরাসরি নেটওয়ার্কে যাবে — SW হাত দেবে না
  if (!isStatic) return;

  // ✅ static ফাইল: cache-first
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(req);
      if (cached) return cached;

      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    }),
  );
});
