import { findShopByAdminDomain, findShopBySlug } from "./publicShopResolver.js";

/**
 * ✅ Shop Admin Portal-এর "আলাদা ডোমেইন" সিস্টেম
 *
 * Admin panel একটাই Next.js app, কিন্তু প্রতিটা শপ নিজের আলাদা host থেকে
 * সেটা খুলতে পারে — host দেখেই বোঝা যায় কোন শপের portal:
 *
 *  1. শপের নিজস্ব Admin ডোমেইন (Shop.adminDomain) — storefront ডোমেইন থেকে
 *     আলাদা, super-admin আলাদাভাবে যোগ করে (যেমন admin.shop1.com বা
 *     panel.mybrand.com)। DNS ঠিক হলে অটোমেটিক Coolify-তে attach হয়
 *     (দেখুন services/adminDomainService.js)।
 *  2. `<slug>.<ADMIN_WILDCARD_DOMAIN>` — ঐচ্ছিক; env-এ যেমন
 *     ADMIN_WILDCARD_DOMAIN=admin.ecms.com দিলে mystore.admin.ecms.com →
 *     slug "mystore"-এর শপ। কাস্টম ডোমেইন ছাড়া শপগুলোও এতে নিজে থেকেই
 *     আলাদা admin URL পায় (wildcard DNS + wildcard SSL একবার সেট করতে হয়)।
 *
 * Admin app-এর API proxy ব্রাউজারের আসল Host `x-admin-host` হেডারে পাঠায়।
 * এটা ক্লায়েন্ট স্পুফ করলেও কোনো ক্ষতি নেই — এই lookup শুধু অ্যাক্সেস
 * আরো *সংকুচিত* করে (নিজের assigned শপের বাইরে কখনো কিছু খোলে না)।
 */

export function normalizeHost(rawHost = "") {
  return String(rawHost)
    .split(",")[0]
    .trim()
    .toLowerCase()
    .split(":")[0]
    .replace(/^www\./, "");
}

function getWildcardBase() {
  return normalizeHost(process.env.ADMIN_WILDCARD_DOMAIN || "").replace(
    /^\*\./,
    "",
  );
}

export function getAdminHostFromReq(req) {
  return normalizeHost(req.headers["x-admin-host"] || "");
}

/**
 * host → শপ (না মিললে null)। Platform-এর নিজের shared admin host-এ
 * (যেমন admin.ecms.com) কোনো শপ বাঁধা থাকে না, তাই null আসে আর আগের মতোই
 * সব assigned শপ + শপ-সুইচার কাজ করে।
 */
export async function resolveShopForAdminHost(rawHost) {
  const host = normalizeHost(rawHost);
  if (!host || host === "localhost" || /^[\d.]+$/.test(host)) return null;

  const wildcardBase = getWildcardBase();
  if (wildcardBase && host.endsWith(`.${wildcardBase}`)) {
    const slug = host.slice(0, -(wildcardBase.length + 1));
    if (slug && !slug.includes(".")) {
      return (await findShopBySlug(slug)) || null;
    }
  }

  return (await findShopByAdminDomain(host)) || null;
}

export const RETIRED_ADMIN_HOST_RESPONSE = {
  success: false,
  errorType: "ADMIN_HOST_RETIRED",
  message:
    "এই admin ঠিকানাটি আর ব্যবহার করা হয় না। আপনার শপের নতুন admin লিংক থেকে লগইন করুন।",
};

/** Platform-এর নিজের shared admin host-গুলো (SHOP_ADMIN_URL + ADMIN_PLATFORM_HOSTS) */
function getPlatformAdminHosts() {
  const hosts = new Set();
  const shared = process.env.SHOP_ADMIN_URL;
  if (shared) {
    try {
      hosts.add(normalizeHost(new URL(shared).host));
    } catch {
      // ভুল ফরম্যাটের URL — উপেক্ষা
    }
  }
  for (const h of String(process.env.ADMIN_PLATFORM_HOSTS || "").split(",")) {
    const host = normalizeHost(h);
    if (host) hosts.add(host);
  }
  return hosts;
}

/**
 * ✅ এই host কি বৈধ admin portal ঠিকানা? — platform-এর shared admin host,
 * কোনো শপের বর্তমান adminDomain, বা wildcard subdomain হলে true।
 *
 * কেন: Coolify/Traefik থেকে domain সরানো বা বদলানোর পরও (restart না হওয়া
 * পর্যন্ত, কিংবা পুরনো router থেকে গেলে) পুরনো domain দিয়ে admin panel খুলত
 * আর ব্যবহারকারী বিভ্রান্ত হতো। এখন DB-ই সত্যের উৎস — DB-তে নেই এমন host-এ
 * portal কাজ করে না।
 *
 * localhost/IP (dev) এবং host হেডার না থাকলে (super-admin app ইত্যাদি)
 * সবসময় true। SHOP_ADMIN_URL / ADMIN_PLATFORM_HOSTS কোনোটাই সেট না থাকলেও
 * true — তখন কোনটা platform host সেটা জানা নেই, তাই কাউকে আটকানো হয় না।
 */
export async function isRecognizedAdminHost(rawHost) {
  const host = normalizeHost(rawHost);
  if (!host || host === "localhost" || /^[\d.]+$/.test(host)) return true;

  const platformHosts = getPlatformAdminHosts();
  if (!platformHosts.size) return true;
  if (platformHosts.has(host)) return true;

  return !!(await resolveShopForAdminHost(host));
}

export async function resolveShopForAdminRequest(req) {
  return resolveShopForAdminHost(getAdminHostFromReq(req));
}

/** super-admin UI / provisioning-এর জন্য শপের admin portal URL */
export function getShopAdminUrl(shop) {
  if (!shop) return "";
  if (shop.adminDomain && shop.adminDomainStatus === "live") {
    return `https://${shop.adminDomain}`;
  }
  const wildcardBase = getWildcardBase();
  if (wildcardBase && shop.slug) return `https://${shop.slug}.${wildcardBase}`;
  const shared = (process.env.SHOP_ADMIN_URL || "").replace(/\/+$/, "");
  return shared && shop.slug ? `${shared}/login?shop=${shop.slug}` : "";
}
