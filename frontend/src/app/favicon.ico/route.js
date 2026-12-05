import { readFile } from "node:fs/promises";
import path from "node:path";
import { getShopInfo, isTransientApiError } from "../../../lib/serverApi";

// ✅ Per-shop "/favicon.ico"
//
// Google সার্চ রেজাল্টে সাইটের পাশে যে ছোট আইকন দেখায়, সেটার জন্য Google
// অনেক সময় সরাসরি ডোমেইনের রুট "/favicon.ico" ক্রল করে (বিশেষ করে যখন
// <link rel="icon"> এর আইকন তার শর্ত — 48px এর গুণিতক বর্গাকার — পূরণ করে না;
// শপের favicon 64×64, যা 48 এর গুণিতক নয়)। আগে এই path frontend/public/
// favicon.ico (প্ল্যাটফর্মের লোগো) থেকে স্ট্যাটিক সার্ভ হতো, তাই প্রতিটা শপের
// কাস্টম ডোমেইনে Google প্ল্যাটফর্মের লোগো দেখাত। এখন x-shop-domain হেডার
// দিয়ে শপ resolve করে শপের নিজের আইকন সার্ভ করা হয়; শপের লোগো না থাকলে 404।
// শুধু কোনো শপের সাথে যুক্ত নয় এমন ডোমেইনে (প্ল্যাটফর্ম) প্ল্যাটফর্মের আইকন
// (public/platform-favicon.ico)।
//
// ⚠️ public/ ফাইল route handler-এর আগে জেতে — তাই public/favicon.ico আর
// রাখা যাবে না। middleware.js matcher থেকেও favicon.ico বাদ দেওয়া হয়েছে,
// যাতে এই request-এ x-shop-domain হেডার বসে।
export const dynamic = "force-dynamic";

// standalone Docker image-এও public/ কপি হয় (Dockerfile), cwd = /app।
const PLATFORM_ICON_PATH = path.join(process.cwd(), "public", "platform-favicon.ico");

async function proxyImage(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`icon fetch failed: ${res.status}`);
  return new Response(res.body, {
    headers: {
      "Content-Type": res.headers.get("content-type") || "image/png",
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
    },
  });
}

// শপের লোগো না থাকলে কোনো আইকন নয় — প্ল্যাটফর্মের লোগো শপের ডোমেইনে কখনো
// যাবে না; Google তখন নিজের ডিফল্ট (খালি গ্লোব) আইকন দেখায়।
const noIcon = (status = 404) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req) {
  let shop;
  try {
    shop = await getShopInfo();
  } catch (err) {
    // সাময়িক backend সমস্যা — প্ল্যাটফর্ম আইকন দিলে Google সেটা ক্যাশ করে
    // ফেলতে পারে, তাই 503 (Google পরে আবার চেষ্টা করবে)।
    if (isTransientApiError(err)) return noIcon(503);
    shop = null; // কোনো শপের সাথে যুক্ত নয় (প্ল্যাটফর্মের নিজের ডোমেইন)
  }

  if (shop) {
    const b = shop.branding || {};
    // 192×192 (48 এর গুণিতক) Google-এর জন্য সবচেয়ে উপযুক্ত; না থাকলে favicon/logo।
    const icon = b.pwaIcon192 || b.favicon || b.logo;
    if (!icon) return noIcon();
    try {
      return await proxyImage(new URL(icon, req.url));
    } catch {
      return noIcon(503);
    }
  }

  const buf = await readFile(PLATFORM_ICON_PATH);
  return new Response(buf, {
    headers: {
      "Content-Type": "image/x-icon",
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
    },
  });
}
