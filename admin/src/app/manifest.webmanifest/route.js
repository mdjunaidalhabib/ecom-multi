// ✅ Admin PWA manifest — প্রতিটা শপের নিজস্ব admin domain-এ অ্যাপটা সেই
// শপের নামে ইনস্টল হয় (যেমন "Rongdhonu Admin")। শপ বের হয় host থেকে
// (backend /admin-portal/branding — login page যেটা ব্যবহার করে)। shared
// platform host বা backend সমস্যায় generic নাম দেওয়া হয়।
//
// ⚠️ `id` কখনো বদলানো যাবে না — বদলালে ব্রাউজার এটাকে নতুন অ্যাপ ধরে,
// আগের ইনস্টল করা অ্যাপ আর আপডেট পায় না।

export const dynamic = "force-dynamic";

const BACKEND_API_URL = (process.env.BACKEND_API_URL || "").replace(/\/$/, "");
const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map();

function getRequestHost(req) {
  return (
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host") ||
    ""
  )
    .toLowerCase()
    .split(":")[0];
}

const EMPTY_SHOP = { name: "", icon192: "", icon512: "" };

// ✅ শপের নাম + logo থেকে বানানো PWA আইকন (192/512)
async function getShopBranding(host) {
  if (!BACKEND_API_URL || !host) return EMPTY_SHOP;

  const hit = cache.get(host);
  if (hit && hit.expires > Date.now()) return hit.shop;

  let shop = EMPTY_SHOP;
  try {
    const res = await fetch(`${BACKEND_API_URL}/admin-portal/branding`, {
      headers: { "x-admin-host": host, accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const data = await res.json();
      // শুধু শপের নিজস্ব admin host-এ (locked) শপের নাম — shared host-এ নয়
      if (data?.locked && data?.shop) {
        shop = {
          name: String(data.shop.name || "").trim(),
          icon192: data.shop.pwaIcon192 || "",
          icon512: data.shop.pwaIcon512 || "",
        };
      }
    }
  } catch {
    shop = EMPTY_SHOP;
  }

  cache.set(host, { shop, expires: Date.now() + CACHE_TTL_MS });
  return shop;
}

const DEFAULT_ICONS = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
  { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
];

// দুটো সাইজই থাকলে তবেই শপের আইকন — একটা থাকলে প্ল্যাটফর্মের আইকনের সাথে
// মিশে ভুল ব্র্যান্ডিং দেখাতে পারত। backend আইকনগুলো safe-zone padding সহ
// বানায় (brandIconService), তাই maskable হিসেবেও চলে।
function buildIcons({ icon192, icon512 }) {
  if (!icon192 || !icon512) return DEFAULT_ICONS;
  return [
    { src: icon192, sizes: "192x192", type: "image/png", purpose: "any" },
    { src: icon512, sizes: "512x512", type: "image/png", purpose: "any" },
    { src: icon512, sizes: "512x512", type: "image/png", purpose: "maskable" },
  ];
}

// home screen-এ লেবেল ছোট থাকে (~12 অক্ষর) — লম্বা নাম কেটে দেওয়া হয়
function toShortName(name) {
  if (!name) return "Shop Admin";
  return name.length <= 12 ? name : `${name.slice(0, 11).trim()}…`;
}

// ✅ পেজ থেকে navigator.getInstalledRelatedApps() দিয়ে "অ্যাপ ইনস্টল আছে কিনা"
// জানার জন্য নিজের manifest-এর absolute URL (lib/pwaInstalled.js)
function manifestUrl(req) {
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0].trim();
  if (!host) return "";
  const proto =
    (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim() ||
    (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}/manifest.webmanifest`;
}

export async function GET(req) {
  const shop = await getShopBranding(getRequestHost(req));
  const selfUrl = manifestUrl(req);
  const shopName = shop.name;

  const manifest = {
    id: "/",
    name: shopName ? `${shopName} — Admin Panel` : "Shop Admin Panel",
    short_name: toShortName(shopName),
    description:
      "অর্ডার, প্রোডাক্ট, কাস্টমার আর পুরো শপ এক জায়গা থেকে পরিচালনা করুন।",
    lang: "bn",
    dir: "ltr",
    start_url: "/admin/dashboard",
    scope: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone", "minimal-ui"],
    orientation: "any",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    categories: ["business", "productivity", "shopping"],
    prefer_related_applications: false,
    ...(selfUrl ? { related_applications: [{ platform: "webapp", url: selfUrl }] } : {}),
    icons: buildIcons(shop),
    shortcuts: [
      {
        name: "ড্যাশবোর্ড",
        short_name: "ড্যাশবোর্ড",
        url: "/admin/dashboard",
        icons: [{ src: "/icons/shortcut-dashboard.png", sizes: "96x96", type: "image/png" }],
      },
      {
        name: "অর্ডারসমূহ",
        short_name: "অর্ডার",
        url: "/admin/orders",
        icons: [{ src: "/icons/shortcut-orders.png", sizes: "96x96", type: "image/png" }],
      },
      {
        name: "প্রোডাক্টসমূহ",
        short_name: "প্রোডাক্ট",
        url: "/admin/products",
        icons: [{ src: "/icons/shortcut-products.png", sizes: "96x96", type: "image/png" }],
      },
    ],
    screenshots: [
      { src: "/screenshot-dashboard.png", sizes: "1280x604", type: "image/png", form_factor: "wide", label: "Dashboard overview" },
      { src: "/screenshot-orders.png", sizes: "1280x604", type: "image/png", form_factor: "wide", label: "Orders management" },
      { src: "/screenshot-products.png", sizes: "1280x608", type: "image/png", form_factor: "wide", label: "Product catalog" },
    ],
  };

  return new Response(JSON.stringify(manifest), {
    headers: {
      "content-type": "application/manifest+json; charset=utf-8",
      // host অনুযায়ী আলাদা — CDN/browser ৫ মিনিট রাখতে পারে
      "cache-control": "public, max-age=300",
      Vary: "Host, X-Forwarded-Host",
    },
  });
}
