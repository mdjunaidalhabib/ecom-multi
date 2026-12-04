import Navbar, {
  NAVBAR_BRAND_NAME_PLACEHOLDER,
} from "../../src/models/Navbar.js";
import Plan from "../../src/models/Plan.js";
import Theme from "../../src/models/Theme.js";
import { findShopBySlug } from "../../src/tenancy/publicShopResolver.js";
import {
  isRecognizedAdminHost,
  normalizeHost,
  resolveShopForAdminHost,
} from "../../src/tenancy/adminHostResolver.js";
import { cacheGet, cacheSet } from "../../src/lib/simpleCache.js";
import { isPlanExpired } from "../../src/utils/planExpiry.js";
import { buildSuspendedShopResponse } from "../../src/utils/adminShopAccess.js";

const BRANDING_CACHE_PREFIX = "admin-portal-branding:";
const BRANDING_CACHE_TTL_MS = 60 * 1000;
const DEFAULT_ACCENT = "#f75605";
const HEX_COLOR = /^#(?:[0-9a-f]{3}){1,2}$/i;

async function buildBranding(shop) {
  const cacheKey = BRANDING_CACHE_PREFIX + String(shop._id);
  const cached = cacheGet(cacheKey);
  if (cached !== undefined) return cached;

  const navbar = await Navbar.findOne({ shopId: shop._id })
    .select("brand.name brand.logo brand.favicon brand.pwaIcon192 brand.pwaIcon512")
    .setOptions({ skipTenantScope: true })
    .lean();

  const navbarName = navbar?.brand?.name?.trim();
  const name =
    navbarName && navbarName !== NAVBAR_BRAND_NAME_PLACEHOLDER
      ? navbarName
      : shop.name;

  // শপের storefront theme-এর primary রং — login page-ও সেই ব্র্যান্ড রঙে সাজে
  let accent = "";
  try {
    const themeKey =
      shop.branding?.theme ||
      (await Plan.findOne({ key: shop.plan }).select("theme").lean())?.theme;
    if (themeKey) {
      const theme = await Theme.findOne({ key: themeKey })
        .select("colors.primary")
        .lean();
      accent = theme?.colors?.primary || "";
    }
  } catch {
    accent = "";
  }
  if (!HEX_COLOR.test(accent)) accent = DEFAULT_ACCENT;

  // ✅ login page-এর "ওয়েবসাইট দেখুন" লিংকের জন্য — শুধু verified ও live
  // custom domain পাঠানো হয়; নাহলে frontend slug-based URL বানায়
  const domainLive =
    !!shop.domain &&
    shop.domainStatus === "verified" &&
    shop.domainLiveStatus === "live";

  const branding = {
    slug: shop.slug,
    ...(domainLive
      ? { domain: shop.domain, domainStatus: "verified", domainLiveStatus: "live" }
      : {}),
    name,
    logo: navbar?.brand?.logo || shop.branding?.logo || "",
    favicon: navbar?.brand?.favicon || "",
    // ✅ logo আপলোডের সময় বানানো square PWA আইকন — admin অ্যাপ ইনস্টল
    // করলে হোম স্ক্রিন/ডেস্কটপে শপের নিজস্ব আইকন দেখায়
    pwaIcon192: navbar?.brand?.pwaIcon192 || "",
    pwaIcon512: navbar?.brand?.pwaIcon512 || "",
    accent,
  };
  cacheSet(cacheKey, branding, BRANDING_CACHE_TTL_MS);
  return branding;
}

/* -------------------------------------------------------
   GET /admin-portal/branding — Public
   Shop Admin login page-এ শপের নাম/লোগো/ব্র্যান্ড রং দেখানোর জন্য।
   শপ বের হয় admin portal-এর host থেকে (x-admin-host: admin.<domain> বা
   <slug>.<ADMIN_WILDCARD_DOMAIN>), না মিললে shared admin URL-এ
   `?shop=<slug>` দিয়েও চাওয়া যায়। শপ না মিললে { shop: null } —
   তখন login page platform-এর generic রূপে দেখায়।
------------------------------------------------------- */
export const getAdminPortalBranding = async (req, res) => {
  try {
    const host = normalizeHost(req.headers["x-admin-host"] || "");

    res.set("Cache-Control", "no-store");

    // ✅ সরানো/বদলানো পুরনো admin domain — login page "ঠিকানা বদলেছে" দেখায়
    if (!(await isRecognizedAdminHost(host))) {
      return res.json({ shop: null, locked: false, retired: true });
    }

    let shop = await resolveShopForAdminHost(host);
    const locked = !!shop;

    if (!shop && req.query.shop) {
      const slug = String(req.query.shop).toLowerCase().trim();
      if (/^[a-z0-9-]{1,80}$/.test(slug)) shop = await findShopBySlug(slug);
    }

    res.set("Cache-Control", "no-store");

    if (!shop) return res.json({ shop: null, locked: false });

    // ✅ শপ suspended / মেয়াদ শেষ হলে login page প্রথম থেকেই নোটিশ দেখায়
    // (branding cache-এ রাখা হয় না, তাই status বদলালে সাথে সাথেই প্রতিফলিত)
    const blocked = shop.status === "suspended" || isPlanExpired(shop);

    return res.json({
      shop: await buildBranding(shop),
      locked,
      suspension: blocked ? buildSuspendedShopResponse(shop) : null,
    });
  } catch (err) {
    console.error("❌ getAdminPortalBranding error:", err);
    return res.status(200).json({ shop: null, locked: false });
  }
};

/* -------------------------------------------------------
   GET /admin-portal/host-status — Public
   x-admin-host বৈধ admin portal ঠিকানা কিনা (platform host, শপের বর্তমান
   adminDomain বা wildcard subdomain)। Admin app-এর proxy এটা দেখে পুরনো/
   সরানো domain-এ পুরো সাইট বন্ধ করে আর cookie মুছে লগআউট করে।
------------------------------------------------------- */
export const getAdminPortalHostStatus = async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const host = normalizeHost(req.headers["x-admin-host"] || "");
    return res.json({ recognized: await isRecognizedAdminHost(host) });
  } catch (err) {
    console.error("❌ getAdminPortalHostStatus error:", err);
    // DB সমস্যায় বৈধ ব্যবহারকারীদের আটকানো যাবে না
    return res.json({ recognized: true });
  }
};
