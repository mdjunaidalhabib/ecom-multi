import Shop from "../models/Shop.js";
import {
  attachDomainToCoolify,
  checkShopDomainLive,
  restartCoolifyApp,
} from "./coolifyDomainService.js";

/**
 * ✅ Shop Admin Portal-এর আলাদা ডোমেইন (Shop.adminDomain) — অটো সেটআপ
 * storefront ডোমেইন (Shop.domain) থেকে সম্পূর্ণ স্বাধীন — আলাদা field,
 * আলাদা স্ট্যাটাস, আলাদা Verify বাটন।
 *
 * ধাপগুলো (adminDomainStatus):
 *   pending_dns → Admin ডোমেইনের A record এখনো VPS IP-তে পয়েন্ট করেনি
 *   dns_ready   → DNS ঠিক, কিন্তু Coolify API কনফিগার করা নেই (হাতে attach করতে হবে)
 *   failed      → DNS ঠিক, কিন্তু Coolify-তে attach করতে গিয়ে error
 *   attached    → DNS ঠিক, Coolify-র Admin app-এ domain যোগ + restart পাঠানো হয়েছে
 *   live        → Traefik এই host-এর জন্য router পেয়েছে, portal চলছে
 *
 * Super Admin-কে আর হাতে কিছু করতে হয় না — background sweep
 * (autoSetupAdminDomains, server.js থেকে প্রতি ১০ মিনিটে) নিজে থেকেই DNS চেক
 * করে, ready হলে Coolify-তে attach করে, তারপর live হলে স্ট্যাটাস আপডেট করে।
 * Super Admin "Verify" চাপলেও একই ফাংশন সাথে সাথে চলে।
 */

const REATTACH_AFTER_MS = 30 * 60 * 1000; // attach করেও live না হলে ৩০ মিনিট পর আবার চেষ্টা
const SWEEP_BATCH_LIMIT = 50;

export function getShopAdminDomain(shop) {
  return shop?.adminDomain || null;
}

export function resetAdminDomainFields(shop) {
  shop.adminDomainStatus = "pending_dns";
  shop.adminDomainCheckedAt = null;
  shop.adminDomainAttachedAt = null;
}

async function resolvesToServer(hostname, expectedIp) {
  const dns = await import("node:dns/promises");
  try {
    const ips = await dns.resolve4(hostname);
    return { ok: ips.includes(expectedIp), ips };
  } catch {
    return { ok: false, ips: [] };
  }
}

/**
 * একাধিক শপের admin domain একসাথে sync করে — যেগুলো attach করা লাগবে সেগুলো
 * একটাই Coolify PATCH + একটাই restart-এ যায় (প্রতি শপে আলাদা restart হলে
 * admin app বারবার রিস্টার্ট হয়ে সবার জন্য downtime হতো)।
 *
 * শপ document-গুলোতে নতুন মান বসিয়ে দেয় এবং DB-তেও লিখে দেয়।
 * রিটার্ন: Map<shopId, { domain, dnsVerified, resolvedIps, status, coolify }>
 */
export async function syncShopAdminDomains(shops, { force = false } = {}) {
  const results = new Map();
  const expectedIp = process.env.SERVER_IP;
  if (!expectedIp || !shops?.length) return results;

  const now = new Date();
  const toAttach = [];
  // admin domain-এ storefront উত্তর দিচ্ছে — storefront container-এ পুরনো
  // Traefik label থেকে গেছে; শুধু admin app restart করলে ঠিক হয় না
  let misroutedToStorefront = false;

  for (const shop of shops) {
    const domain = getShopAdminDomain(shop);
    if (!domain) continue;

    const result = {
      domain,
      dnsVerified: false,
      resolvedIps: [],
      status: shop.adminDomainStatus || "pending_dns",
      coolify: { attempted: false },
    };
    results.set(String(shop._id), result);

    const dnsCheck = await resolvesToServer(domain, expectedIp);
    result.dnsVerified = dnsCheck.ok;
    result.resolvedIps = dnsCheck.ips;
    shop.adminDomainCheckedAt = now;

    if (!dnsCheck.ok) {
      shop.adminDomainStatus = "pending_dns";
      result.status = "pending_dns";
      continue;
    }

    const live = await checkShopDomainLive(domain, { expectApp: "admin" });
    result.wrongApp = live.wrongApp || null;
    if (live.wrongApp === "storefront") misroutedToStorefront = true;
    if (live.live) {
      shop.adminDomainStatus = "live";
      result.status = "live";
      continue;
    }

    // ⚠️ Traefik-এ পৌঁছানোই যায়নি (coolify-proxy DNS/connection error) —
    // এর মানে domain live না এমন নয়, শুধু চেক করা যায়নি। এই অবস্থায়
    // attach/restart করলে প্রতিটা sweep-এ admin app অকারণে restart হয়ে
    // সবার admin panel crash/down হয়ে যেত — তাই background sweep স্কিপ করে।
    if (!force && live.error && live.status === undefined) {
      continue;
    }

    // attached বা failed — দুই ক্ষেত্রেই শেষ চেষ্টার পর REATTACH_AFTER_MS না
    // পেরোলে আবার চেষ্টা নয় (আগে failed হলে প্রতি ১০ মিনিটে restart হতো)
    const triedRecently =
      ["attached", "failed"].includes(shop.adminDomainStatus) &&
      shop.adminDomainAttachedAt &&
      now - new Date(shop.adminDomainAttachedAt) < REATTACH_AFTER_MS;

    if (force || !triedRecently) {
      toAttach.push(shop);
    } else {
      result.status = shop.adminDomainStatus;
    }
  }

  if (toAttach.length) {
    // ⚠️ COOLIFY_ADMIN_APP_UUID না থাকলে attach করাই যাবে না — আগে
    // `appUuid: undefined` পাঠালে attachDomainToCoolify-র default param
    // (COOLIFY_FRONTEND_APP_UUID) বসে যেত, ফলে admin domain ভুল করে
    // storefront app-এ যুক্ত হয়ে ECMS landing page দেখাত।
    const adminAppUuid = process.env.COOLIFY_ADMIN_APP_UUID;
    const coolify = !adminAppUuid
      ? { attempted: false }
      : await attachDomainToCoolify(null, {
      appUuid: adminAppUuid,
      urls: toAttach.map((shop) => `https://${getShopAdminDomain(shop)}`),
      // background sweep শুধু নতুন domain যোগ হলেই restart করে; একই domain
      // বারবার restart শুধু Super Admin-এর "Verify" (force) চাপলে
      restartIfUnchanged: force,
    });

    for (const shop of toAttach) {
      const result = results.get(String(shop._id));
      result.coolify = coolify;
      if (coolify.attempted && coolify.ok) {
        shop.adminDomainStatus = "attached";
        shop.adminDomainAttachedAt = now;
        result.status = "attached";
      } else {
        // Coolify কনফিগার না থাকলে (dns_ready) বা ব্যর্থ হলে (failed) —
        // পরের sweep আবার চেষ্টা করবে
        shop.adminDomainStatus = coolify.attempted ? "failed" : "dns_ready";
        result.status = shop.adminDomainStatus;
        // শেষ চেষ্টার সময় — backoff-এর জন্য (উপরের triedRecently দেখুন)
        if (coolify.attempted) shop.adminDomainAttachedAt = now;
      }
    }
  }

  // শুধু Super Admin-এর "Verify" (force) — background sweep কখনো storefront
  // restart করে না, নাহলে label custom-edited থাকলে প্রতি ৩০ মিনিটে সব শপের
  // সাইট restart হতো
  if (force && misroutedToStorefront) {
    const restart = await restartCoolifyApp(
      process.env.COOLIFY_FRONTEND_APP_UUID || process.env.COOLIFY_APP_UUID,
    );
    for (const result of results.values()) {
      if (result.wrongApp === "storefront") result.storefrontRestart = restart;
    }
  }

  await Promise.all(
    shops
      .filter((shop) => results.has(String(shop._id)))
      .map((shop) =>
        Shop.updateOne(
          { _id: shop._id },
          {
            $set: {
              adminDomainStatus: shop.adminDomainStatus,
              adminDomainCheckedAt: shop.adminDomainCheckedAt,
              adminDomainAttachedAt: shop.adminDomainAttachedAt ?? null,
            },
          },
        ).setOptions({ skipTenantScope: true }),
      ),
  );

  return results;
}

let sweepRunning = false;

/**
 * Background sweep — Admin ডোমেইন যোগ করা আছে কিন্তু এখনো live না, এমন
 * শপগুলোর admin domain নিজে থেকেই সেটআপ করে।
 */
export async function autoSetupAdminDomains() {
  if (sweepRunning || !process.env.SERVER_IP) return;
  sweepRunning = true;
  try {
    const shops = await Shop.find({
      adminDomain: { $exists: true, $nin: [null, ""] },
      status: { $ne: "suspended" },
      adminDomainStatus: { $ne: "live" },
    })
      .sort({ adminDomainCheckedAt: 1 })
      .limit(SWEEP_BATCH_LIMIT)
      .setOptions({ skipTenantScope: true });

    if (!shops.length) return;

    const results = await syncShopAdminDomains(shops);
    const live = [...results.values()].filter((r) => r.status === "live");
    const attached = [...results.values()].filter(
      (r) => r.status === "attached",
    );
    if (live.length || attached.length) {
      console.log(
        `🔐 Admin domains — live: ${live.length}, attached: ${attached.length}, checked: ${results.size}`,
      );
    }
  } catch (err) {
    console.error("❌ autoSetupAdminDomains error:", err);
  } finally {
    sweepRunning = false;
  }
}
