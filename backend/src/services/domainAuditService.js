import Shop from "../models/Shop.js";
import {
  attachDomainToCoolify,
  detachDomainsFromCoolify,
  getCoolifyAppDomains,
  probeHostApp,
  restartCoolifyApp,
} from "./coolifyDomainService.js";
import { invalidateShopCache } from "../tenancy/publicShopResolver.js";

/**
 * ✅ Domain Health audit — Coolify-র দুই app (storefront + admin)-এ যুক্ত
 * domain লিস্ট DB-র সাথে মিলিয়ে দেখে কোনটা ভুল জায়গায় আছে।
 *
 * কেন: admin domain ভুল করে storefront app-এ attach হলে সেই admin URL-এ
 * ECMS landing page খুলত (storefront কোনো শপ খুঁজে না পেয়ে landing দেখায়)।
 * DB-তে status "live" দেখালেও Traefik আসলে ভুল app-এ পাঠাচ্ছিল।
 *
 * Issue type:
 *  - admin_on_frontend   → শপের adminDomain storefront app-এ আছে (মূল সমস্যা)
 *  - storefront_on_admin → শপের storefront domain admin app-এ আছে
 *  - missing_admin       → adminDomain DB-তে আছে, admin app-এ নেই
 *  - orphan_frontend     → storefront app-এ এমন domain যা কোনো শপের নয়
 *  - orphan_admin        → admin app-এ এমন domain যা কোনো শপের নয়
 *  - admin_misrouted     → Coolify config ঠিক, কিন্তু আসলে storefront উত্তর দিচ্ছে
 *  - storefront_misrouted→ Coolify config ঠিক, কিন্তু আসলে admin app উত্তর দিচ্ছে
 *
 * শেষ দুটো ধরা হয় সত্যিকারের request পাঠিয়ে (X-ECMS-App header) — Coolify-র
 * DB-তে domain ঠিক app-এ থাকলেও চলমান container-এ পুরনো Traefik label থেকে
 * যেতে পারে (restart না হওয়া বা custom label), তখন শুধু config দেখে
 * "সব ঠিক" দেখাত অথচ admin URL-এ landing page খুলত।
 *
 * Platform-এর নিজের host (PLATFORM_DOMAIN, SHOP_ADMIN_URL ইত্যাদি) ও
 * wildcard entry "protected" — এগুলো কখনো সরানোর অপশন দেওয়া হয় না।
 */

function normalize(host) {
  return String(host || "")
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .split("/")[0]
    .split(":")[0];
}

function hostOfEnvUrl(value) {
  if (!value) return "";
  try {
    return normalize(new URL(value).host);
  } catch {
    return normalize(value);
  }
}

function getFrontendAppUuid() {
  return process.env.COOLIFY_FRONTEND_APP_UUID || process.env.COOLIFY_APP_UUID;
}

function getAdminAppUuid() {
  return process.env.COOLIFY_ADMIN_APP_UUID;
}

/** platform-এর নিজের host — audit এগুলো কখনো সরাতে দেয় না */
function getProtectedHosts() {
  const hosts = new Set();
  const add = (h) => {
    const host = normalize(h);
    if (!host) return;
    hosts.add(host);
    hosts.add(host.startsWith("www.") ? host.slice(4) : `www.${host}`);
  };

  add(process.env.PLATFORM_DOMAIN);
  add(process.env.DEFAULT_SHOP_DOMAIN);
  add(hostOfEnvUrl(process.env.PLATFORM_PUBLIC_URL));
  add(hostOfEnvUrl(process.env.SHOP_ADMIN_URL));
  add(hostOfEnvUrl(process.env.SUPER_ADMIN_URL));
  for (const list of [
    process.env.ADMIN_PLATFORM_HOSTS,
    // অতিরিক্ত যেকোনো host (যেমন api.ecms.com) যা কখনো সরানো যাবে না
    process.env.COOLIFY_PROTECTED_HOSTS,
  ]) {
    for (const h of String(list || "").split(",")) add(h);
  }
  return hosts;
}

function isProtected(host, protectedHosts) {
  if (host.includes("*")) return true; // wildcard entry
  if (protectedHosts.has(host)) return true;
  const wildcardBase = normalize(process.env.ADMIN_WILDCARD_DOMAIN).replace(
    /^\*\./,
    "",
  );
  return !!wildcardBase && (host === wildcardBase || host.endsWith(`.${wildcardBase}`));
}

const PROBE_CONCURRENCY = 6;

/** host list একসাথে (সীমিত concurrency-তে) probe করে — Map<host, probe> */
async function probeHosts(hosts) {
  const results = new Map();
  const queue = [...hosts];
  const worker = async () => {
    while (queue.length) {
      const host = queue.shift();
      results.set(host, await probeHostApp(host));
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(PROBE_CONCURRENCY, queue.length) }, worker),
  );
  return results;
}

function shopRef(shop) {
  return shop ? { id: String(shop._id), name: shop.name, slug: shop.slug } : null;
}

export async function runDomainAudit() {
  const frontendUuid = getFrontendAppUuid();
  const adminUuid = getAdminAppUuid();

  const [frontend, admin, shops] = await Promise.all([
    getCoolifyAppDomains(frontendUuid),
    getCoolifyAppDomains(adminUuid),
    Shop.find({
      $or: [
        { domain: { $exists: true, $nin: [null, ""] } },
        { adminDomain: { $exists: true, $nin: [null, ""] } },
      ],
    })
      .select("name slug domain adminDomain adminDomainStatus status")
      .lean()
      .setOptions({ skipTenantScope: true }),
  ]);

  const storefrontMap = new Map(); // host → shop
  const adminMap = new Map(); // host → shop
  for (const shop of shops) {
    if (shop.domain) {
      const d = normalize(shop.domain);
      storefrontMap.set(d, shop);
      storefrontMap.set(`www.${d}`, shop);
    }
    if (shop.adminDomain) adminMap.set(normalize(shop.adminDomain), shop);
  }

  const protectedHosts = getProtectedHosts();
  const issues = [];
  const frontendSet = new Set(frontend.hosts);
  const adminSet = new Set(admin.hosts);

  if (frontend.ok) {
    for (const host of frontend.hosts) {
      if (storefrontMap.has(host) || isProtected(host, protectedHosts)) continue;
      if (adminMap.has(host)) {
        issues.push({
          type: "admin_on_frontend",
          host,
          shop: shopRef(adminMap.get(host)),
        });
      } else {
        issues.push({ type: "orphan_frontend", host, shop: null });
      }
    }
  }

  if (admin.ok) {
    for (const host of admin.hosts) {
      if (adminMap.has(host) || isProtected(host, protectedHosts)) continue;
      if (storefrontMap.has(host)) {
        issues.push({
          type: "storefront_on_admin",
          host,
          shop: shopRef(storefrontMap.get(host)),
        });
      } else {
        issues.push({ type: "orphan_admin", host, shop: null });
      }
    }

    for (const [host, shop] of adminMap) {
      // DNS এখনো ঠিক হয়নি এমন শপ বাদ — ওগুলো background sweep নিজেই সামলায়
      if (adminSet.has(host) || shop.adminDomainStatus === "pending_dns") continue;
      if (shop.status === "suspended") continue;
      // admin_on_frontend হলে সেই issue-এর fix-ই admin app-এ যোগ করে দেয়
      if (frontendSet.has(host)) continue;
      issues.push({ type: "missing_admin", host, shop: shopRef(shop) });
    }
  }

  // ✅ আসল routing — config ঠিক আছে এমন host-গুলোতে সত্যিই কোন app উত্তর দেয়
  const expected = new Map(); // host → "admin" | "storefront"
  if (admin.ok) {
    for (const [host, shop] of adminMap) {
      if (adminSet.has(host) && !frontendSet.has(host) && shop.status !== "suspended") {
        expected.set(host, "admin");
      }
    }
  }
  if (frontend.ok) {
    for (const shop of shops) {
      const host = shop.domain && normalize(shop.domain);
      // www.* storefront middleware-এ redirect হয় — apex দেখাই যথেষ্ট
      if (host && frontendSet.has(host) && !adminSet.has(host) && shop.status !== "suspended") {
        expected.set(host, "storefront");
      }
    }
  }

  const probes = await probeHosts([...expected.keys()]);
  const routing = { checked: probes.size, verified: 0, unknown: 0, unreachable: 0 };
  const routes = {};
  for (const [host, probe] of probes) {
    const want = expected.get(host);
    routes[host] = { expected: want, actual: probe.app, status: probe.status ?? null };
    if (!probe.reached) {
      routing.unreachable++;
    } else if (!probe.app) {
      routing.unknown++; // app পুরনো build (header নেই) বা Traefik 404
    } else if (probe.app === want) {
      routing.verified++;
    } else {
      issues.push({
        type: want === "admin" ? "admin_misrouted" : "storefront_misrouted",
        host,
        shop: shopRef(want === "admin" ? adminMap.get(host) : storefrontMap.get(host)),
        actual: probe.app,
      });
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    routing,
    routes,
    apps: {
      frontend: {
        configured: frontend.configured,
        ok: frontend.ok,
        error: frontend.error,
        count: frontend.hosts.length,
        hosts: frontend.hosts,
      },
      admin: {
        configured: admin.configured,
        ok: admin.ok,
        error: admin.error,
        count: admin.hosts.length,
        hosts: admin.hosts,
      },
    },
    protectedHosts: [...protectedHosts].sort(),
    issues,
  };
}

/**
 * ✅ নির্বাচিত issue-গুলো ঠিক করে। ক্লায়েন্ট শুধু { type, host } পাঠায় —
 * সার্ভার নতুন করে audit চালিয়ে মিলিয়ে দেখে, তাই audit-এ নেই এমন কোনো
 * host (যেমন platform-এর নিজের domain) কখনো সরানো যায় না।
 */
export async function fixDomainIssues(input = []) {
  const requested = Array.isArray(input) ? input.slice(0, 200) : [];
  const audit = await runDomainAudit();
  const key = (i) => `${i.type}|${i.host}`;
  const wanted = new Set(
    requested.map((r) =>
      key({ type: r?.type, host: normalize(r?.host) }),
    ),
  );
  const selected = audit.issues.filter((i) => wanted.has(key(i)));

  const removeFromFrontend = [];
  const removeFromAdmin = [];
  const attachToAdmin = [];
  const attachToFrontend = [];
  // misrouted — config ঠিক, শুধু দুই app restart করে Traefik label refresh
  const misroutedAdmin = [];
  let restartBoth = false;

  for (const issue of selected) {
    switch (issue.type) {
      case "admin_on_frontend":
        removeFromFrontend.push(issue.host);
        attachToAdmin.push(issue.host);
        break;
      case "storefront_on_admin":
        removeFromAdmin.push(issue.host);
        attachToFrontend.push(issue.host);
        break;
      case "missing_admin":
        attachToAdmin.push(issue.host);
        break;
      case "orphan_frontend":
        removeFromFrontend.push(issue.host);
        break;
      case "orphan_admin":
        removeFromAdmin.push(issue.host);
        break;
      case "admin_misrouted":
        misroutedAdmin.push(issue.host);
        restartBoth = true;
        break;
      case "storefront_misrouted":
        restartBoth = true;
        break;
    }
  }

  const steps = {};
  if (removeFromFrontend.length) {
    steps.removeFromFrontend = await detachDomainsFromCoolify(removeFromFrontend, {
      appUuid: getFrontendAppUuid(),
    });
  }
  if (removeFromAdmin.length) {
    steps.removeFromAdmin = await detachDomainsFromCoolify(removeFromAdmin, {
      appUuid: getAdminAppUuid(),
    });
  }
  if (attachToAdmin.length) {
    const adminUuid = getAdminAppUuid();
    steps.attachToAdmin = adminUuid
      ? await attachDomainToCoolify(null, {
          appUuid: adminUuid,
          urls: attachToAdmin.map((h) => `https://${h}`),
          restartIfUnchanged: false,
        })
      : {
          attempted: false,
          error: "COOLIFY_ADMIN_APP_UUID সেট করা নেই",
        };
  }
  if (attachToFrontend.length) {
    steps.attachToFrontend = await attachDomainToCoolify(null, {
      appUuid: getFrontendAppUuid(),
      urls: attachToFrontend.map((h) => `https://${h}`),
      restartIfUnchanged: false,
    });
  }

  // উপরের detach/attach ধাপ যে app restart করেছে সেটা আবার restart নয়
  if (restartBoth) {
    if (!steps.removeFromFrontend?.changed && !steps.attachToFrontend?.ok) {
      steps.restartFrontend = await restartCoolifyApp(getFrontendAppUuid());
    }
    if (!steps.removeFromAdmin?.changed && !steps.attachToAdmin?.ok) {
      steps.restartAdmin = getAdminAppUuid()
        ? await restartCoolifyApp(getAdminAppUuid())
        : { attempted: false, error: "COOLIFY_ADMIN_APP_UUID সেট করা নেই" };
    }
  }
  if (misroutedAdmin.length && steps.restartFrontend?.ok !== false) {
    // "live" থেকে "attached" — background sweep app-aware check দিয়ে আবার যাচাই করবে
    await Shop.updateMany(
      { adminDomain: { $in: misroutedAdmin } },
      { $set: { adminDomainStatus: "attached", adminDomainAttachedAt: new Date() } },
    ).setOptions({ skipTenantScope: true });
    for (const host of misroutedAdmin) invalidateShopCache({ adminDomain: host });
  }

  // admin app-এ নতুন করে যুক্ত হলে শপের status "attached" — background sweep
  // Traefik router পেলে নিজেই "live" করে দেবে
  if (steps.attachToAdmin?.ok) {
    const now = new Date();
    await Shop.updateMany(
      { adminDomain: { $in: attachToAdmin } },
      { $set: { adminDomainStatus: "attached", adminDomainAttachedAt: now } },
    ).setOptions({ skipTenantScope: true });
    for (const host of attachToAdmin) invalidateShopCache({ adminDomain: host });
  }

  const failed = Object.entries(steps)
    .filter(([, r]) => r && (!r.attempted || !r.ok))
    .map(([step, r]) => ({ step, error: r.error || "Coolify কনফিগার করা নেই" }));

  return {
    fixed: selected.map((i) => ({ type: i.type, host: i.host })),
    skipped: requested.length - selected.length,
    steps,
    failed,
  };
}
