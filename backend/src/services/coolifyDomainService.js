// ✅ Coolify/Traefik domain helpers — shop storefront ও shop admin panel দুটোই ব্যবহার করে
// (দেখুন controllers/shop/admin.shop.controller.js ও services/adminDomainService.js)

// ✅ DNS ঠিক থাকলেও ডোমেইনটা হোস্টিং প্যানেলে (Coolify/Traefik) অ্যাপের সাথে
// attach করা না থাকলে সাইট লোড হয় না। backend আর shop-এর ডোমেইন একই
// সার্ভারে থাকায় সরাসরি https://domain এ নিজে-নিজেকে কল করলে hairpin
// NAT-এর কারণে সবসময় ব্যর্থ হয় (এমনকি সাইট বাইরে থেকে ঠিকই লোড হলেও) —
// তাই public internet ঘুরে না গিয়ে সরাসরি একই Docker network-এর Traefik
// কনটেইনারকে (`coolify-proxy`) জিজ্ঞাসা করা হয় এই host-এর জন্য কোনো router
// match করে কিনা (plain HTTP port 80, Host header ম্যানুয়ালি সেট করে —
// force_https থাকায় match করলে 30x redirect আসে, না করলে Traefik-এর
// নিজস্ব catch-all 404 "page not found" আসে)।
//
// ⚠️ শুধু "router match করে কিনা" দেখলে ভুল app-এ route হওয়া ধরা পড়ে না —
// যেমন admin domain storefront container-এর পুরনো Traefik label-এ থেকে গেলে
// এখানে 30x আসে ("লাইভ") কিন্তু ব্যবহারকারী ECMS landing page দেখে। তাই
// expectApp ("admin" | "storefront") দিলে HTTPS দিয়ে আসল app পর্যন্ত গিয়ে
// X-ECMS-App header মিলিয়ে দেখা হয়; ভুল app উত্তর দিলে live:false + wrongApp।
export async function checkShopDomainLive(domain, { expectApp } = {}) {
  const base = await checkRouterMatch(domain);
  if (!base.live || !expectApp) return base;

  const probe = await probeHostApp(domain);
  if (probe.app && probe.app !== expectApp) {
    return { live: false, status: base.status, wrongApp: probe.app };
  }
  return { ...base, app: probe.app || null };
}

/**
 * ✅ probeHostApp — Traefik-এর HTTPS entrypoint দিয়ে host-টা আসলে কোন app-এ
 * পৌঁছায় সেটা বের করে (X-ECMS-App header: "admin" | "storefront")।
 * /favicon.ico নেওয়া হয় কারণ দুই app-এর middleware এটা বাদ রাখে — কোনো
 * redirect/rewrite ছাড়াই সরাসরি উত্তর আসে। header না থাকলে (পুরনো build)
 * app: null — তখন "জানা যায়নি" ধরা হয়, ভুল ধরা হয় না।
 * রিটার্ন: { reached, status?, app, error? }
 */
export async function probeHostApp(host) {
  const https = await import("node:https");
  return new Promise((resolve) => {
    const req = https.request(
      {
        host: "coolify-proxy",
        port: 443,
        path: "/favicon.ico",
        method: "GET",
        servername: host, // SNI — Traefik এটা দিয়েই router/cert বাছে
        headers: { Host: host, "user-agent": "ecms-domain-probe" },
        rejectUnauthorized: false, // cert এখনো issue না হলেও কোন app সেটা জানা দরকার
        timeout: 8000,
      },
      (res) => {
        res.resume();
        const app = String(res.headers["x-ecms-app"] || "").toLowerCase() || null;
        resolve({ reached: true, status: res.statusCode, app });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      resolve({ reached: false, app: null, error: "TIMEOUT" });
    });
    req.on("error", (err) => {
      resolve({ reached: false, app: null, error: err.code || err.message });
    });
    req.end();
  });
}

/**
 * ✅ restartCoolifyApp — Coolify app restart (container recreate + Traefik
 * label refresh)। container-এ পুরনো label থেকে গেলে এটাই ঠিক করে।
 */
export async function restartCoolifyApp(appUuid) {
  const apiUrl = process.env.COOLIFY_API_URL;
  const token = process.env.COOLIFY_API_TOKEN;
  if (!apiUrl || !token || !appUuid) return { attempted: false };
  try {
    const res = await fetch(
      `${apiUrl.replace(/\/+$/, "")}/api/v1/applications/${appUuid}/restart`,
      { method: "POST", headers: { Authorization: `Bearer ${token}` } },
    );
    return {
      attempted: true,
      ok: res.ok,
      ...(res.ok ? {} : { error: `restart HTTP ${res.status}` }),
    };
  } catch (err) {
    const detail = err.cause?.code || err.cause?.message || err.message;
    console.error("❌ restartCoolifyApp error:", err.cause || err);
    return { attempted: true, ok: false, error: detail };
  }
}

async function checkRouterMatch(domain) {
  const http = await import("node:http");
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: "coolify-proxy",
        port: 80,
        path: "/",
        method: "GET",
        headers: { Host: domain },
        timeout: 8000,
      },
      (res) => {
        res.resume();
        resolve({ live: res.statusCode < 400, status: res.statusCode });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      resolve({ live: false, error: "TIMEOUT" });
    });
    req.on("error", (err) => {
      console.error("❌ checkShopDomainLive error:", err);
      resolve({ live: false, error: err.code || err.message });
    });
    req.end();
  });
}

// ✅ DNS verified হওয়ার পরও সাইট লোড না হলে — Coolify API দিয়ে এই ডোমেইনটা
// (apex + www) নিজে থেকেই platform-এর frontend app-এর সাথে attach করার
// চেষ্টা করে, যাতে ৫০০-৬০০ শপের জন্য প্রতিবার Coolify ড্যাশবোর্ডে গিয়ে
// হাতে হাতে domain যোগ করতে না হয়। env var না থাকলে (COOLIFY_API_URL/
// COOLIFY_API_TOKEN/COOLIFY_FRONTEND_APP_UUID) নিঃশব্দে স্কিপ করে — লোকাল dev-এ
// দরকার নেই। বর্তমান fqdn list read করে শুধু নতুন domain টুকু append করে,
// অন্য শপের attach করা domain কখনো মুছে না।
export async function attachDomainToCoolify(
  domain,
  {
    // Storefront (frontend) app — পুরনো নাম COOLIFY_APP_UUID-ও fallback হিসেবে চলে
    appUuid = process.env.COOLIFY_FRONTEND_APP_UUID || process.env.COOLIFY_APP_UUID,
    urls = [`https://${domain}`, `https://www.${domain}`],
    // false দিলে domain list না বদলালে restart পাঠানো হয় না — Admin app-এর
    // background sweep এটা ব্যবহার করে, যাতে একই domain-এর জন্য বারবার
    // restart হয়ে সব শপের admin panel down না হয়।
    restartIfUnchanged = true,
  } = {},
) {
  const apiUrl = process.env.COOLIFY_API_URL;
  const token = process.env.COOLIFY_API_TOKEN;
  if (!apiUrl || !token || !appUuid) return { attempted: false };

  const base = apiUrl.replace(/\/+$/, "");
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  const endpoint = `${base}/api/v1/applications/${appUuid}`;

  try {
    const getRes = await fetch(endpoint, { headers });
    if (!getRes.ok) {
      return {
        attempted: true,
        ok: false,
        error: `Coolify থেকে বর্তমান domain list আনা যায়নি (HTTP ${getRes.status})`,
      };
    }
    const app = await getRes.json();
    const existing = String(app.fqdn || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const wanted = urls;
    const merged = [...existing];
    let changed = false;
    for (const url of wanted) {
      if (!merged.includes(url)) {
        merged.push(url);
        changed = true;
      }
    }

    if (changed) {
      const patchRes = await fetch(endpoint, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ domains: merged.join(",") }),
      });
      if (!patchRes.ok) {
        return {
          attempted: true,
          ok: false,
          error: `Coolify-তে domain attach করা যায়নি (HTTP ${patchRes.status})`,
        };
      }
    }

    // ✅ শুধু domains field আপডেট করলে Coolify "Changes pending" অবস্থায়
    // থেকে যায় — Traefik-এর router/SSL config-এ আসলে বসাতে app restart
    // করা লাগে (rebuild না, শুধু container recreate + label refresh)। এই
    // ফাংশনটা তখনই ডাকা হয় যখন live check ব্যর্থ হয়েছে (verifyShopDomain
    // দেখুন) — তাই domain আগে থেকেই merged list-এ থাকলেও (changed=false,
    // অর্থাৎ কোনো এক আগের চেষ্টায় attach হয়েছিল কিন্তু restart কখনো সফল
    // হয়নি) আবার restart করার চেষ্টা করা হয়, নাহলে সেই শপ চিরকাল "pending"
    // অবস্থাতেই আটকে থাকবে।
    if (!changed && !restartIfUnchanged) {
      return { attempted: true, ok: true, alreadyAttached: true, restarted: false };
    }

    const restartRes = await fetch(`${endpoint}/restart`, {
      method: "POST",
      headers,
    });
    if (!restartRes.ok) {
      return {
        attempted: true,
        ok: false,
        error: `Domain attach হয়েছে কিন্তু app restart করা যায়নি (HTTP ${restartRes.status}) — Coolify-তে গিয়ে ম্যানুয়ালি Restart করুন`,
      };
    }

    return { attempted: true, ok: true, alreadyAttached: !changed };
  } catch (err) {
    // "fetch failed" (undici) নিজে কিছু বলে না — আসল কারণ (DNS, connection
    // refused, TLS, ইত্যাদি) err.cause-এ থাকে, সেটাই লগ ও রেসপন্সে বের করা হয়।
    const detail = err.cause?.code || err.cause?.message || err.message;
    console.error("❌ attachDomainToCoolify error:", err.cause || err);
    return { attempted: true, ok: false, error: detail };
  }
}

/**
 * ✅ getCoolifyAppDomains — একটা Coolify app-এ এখন কোন কোন domain যুক্ত আছে
 * (শুধু পড়ে, কিছু বদলায় না)। Super Admin-এর Domain Health audit ব্যবহার করে।
 * রিটার্ন: { configured, ok, hosts: string[], error? }
 */
export async function getCoolifyAppDomains(appUuid) {
  const apiUrl = process.env.COOLIFY_API_URL;
  const token = process.env.COOLIFY_API_TOKEN;
  if (!apiUrl || !token || !appUuid) {
    return { configured: false, ok: false, hosts: [] };
  }

  const endpoint = `${apiUrl.replace(/\/+$/, "")}/api/v1/applications/${appUuid}`;
  try {
    const res = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      return { configured: true, ok: false, hosts: [], error: `HTTP ${res.status}` };
    }
    const app = await res.json();
    const hosts = [
      ...new Set(
        String(app.fqdn || "")
          .split(",")
          .map(hostOfUrl)
          .filter(Boolean),
      ),
    ];
    return { configured: true, ok: true, hosts };
  } catch (err) {
    const detail = err.cause?.code || err.cause?.message || err.message;
    console.error("❌ getCoolifyAppDomains error:", err.cause || err);
    return { configured: true, ok: false, hosts: [], error: detail };
  }
}

// "https://Admin.Shop.com/" → "admin.shop.com" — Coolify fqdn list-এ http/https,
// trailing slash বা port থাকলেও তুলনা যেন ঠিকঠাক হয়
export function hostOfUrl(url) {
  return String(url || "")
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .split("/")[0]
    .split(":")[0];
}

/**
 * ✅ detachDomainsFromCoolify — শপের domain বদলালে/মুছে ফেললে পুরনো domain
 * Coolify app-এর fqdn list থেকে সরিয়ে দেয় এবং app restart করে, যাতে Traefik
 * পুরনো host-এর router মুছে ফেলে। নাহলে পুরনো domain দিয়ে তখনও সাইট/admin
 * panel খুলতো আর ব্যবহারকারী বিভ্রান্ত হতো। অন্য শপের domain কখনো ছোঁয় না।
 */
export async function detachDomainsFromCoolify(hosts, { appUuid } = {}) {
  const apiUrl = process.env.COOLIFY_API_URL;
  const token = process.env.COOLIFY_API_TOKEN;
  const remove = new Set((hosts || []).map(hostOfUrl).filter(Boolean));
  if (!apiUrl || !token || !appUuid || !remove.size) return { attempted: false };

  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  const endpoint = `${apiUrl.replace(/\/+$/, "")}/api/v1/applications/${appUuid}`;

  try {
    const getRes = await fetch(endpoint, { headers });
    if (!getRes.ok) {
      return { attempted: true, ok: false, error: `HTTP ${getRes.status}` };
    }
    const app = await getRes.json();
    const existing = String(app.fqdn || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const kept = existing.filter((url) => !remove.has(hostOfUrl(url)));
    if (kept.length === existing.length) {
      return { attempted: true, ok: true, changed: false };
    }

    const patchRes = await fetch(endpoint, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ domains: kept.join(",") }),
    });
    if (!patchRes.ok) {
      return { attempted: true, ok: false, error: `HTTP ${patchRes.status}` };
    }

    const restartRes = await fetch(`${endpoint}/restart`, {
      method: "POST",
      headers,
    });
    return {
      attempted: true,
      ok: restartRes.ok,
      changed: true,
      ...(restartRes.ok ? {} : { error: `restart HTTP ${restartRes.status}` }),
    };
  } catch (err) {
    const detail = err.cause?.code || err.cause?.message || err.message;
    console.error("❌ detachDomainsFromCoolify error:", err.cause || err);
    return { attempted: true, ok: false, error: detail };
  }
}
