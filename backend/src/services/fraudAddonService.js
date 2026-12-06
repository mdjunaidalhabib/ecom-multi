import Shop from "../models/Shop.js";
import FraudCheckPackage, { ensureFraudPackagesSeeded } from "../models/FraudCheckPackage.js";
import { getPlanFeatures } from "./planFeatureService.js";

/**
 * ======================================================================
 * 🛡️ FRAUD CHECKER ADD-ON — সাবস্ক্রিপশন, মেয়াদ ও চেক-quota
 * ======================================================================
 * একটা শপ কোন প্যাকেজে চলছে (resolveAddon):
 *   0) শপের মূল Plan-এ "fraudChecker" টিক না থাকলে → Fraud Checker পুরোপুরি
 *      বন্ধ (source: "not_in_plan") — ফ্রি/পেইড কোনোটাই চলবে না, শপ-admin-এ
 *      অপশনই দেখাবে না। (super-admin Plans পেজ থেকে টিক দেয়)
 *   প্ল্যানে টিক থাকলে:
 *   1) পেইড প্যাকেজ — Shop.fraudCheckAddon-এ packageId আছে এবং expiresAt
 *      ভবিষ্যতে → সেটাই (source: "paid")
 *   2) নাহলে ডিফল্ট ভাবে ফ্রি প্যাকেজ (FraudCheckPackage.isDefault, যেমন দিনে
 *      ২টি চেক) — শপে কিছু save হয় না, মেয়াদ নেই (source: "free")। লিমিট শেষ
 *      হলে আপগ্রেড (পেইড প্যাকেজ) করতে বলা হয়।
 *
 * Quota: checkLimit (0 = আনলিমিটেড) প্রতি "উইন্ডো"-তে —
 *   daily   = বাংলাদেশ সময় রাত ১২টা থেকে রাত ১২টা
 *   monthly = startedAt থেকে প্রতি মাসে (১৫ তারিখে শুরু → প্রতি মাসের ১৫ তারিখে রিসেট)
 *   yearly  = startedAt থেকে প্রতি বছরে
 * ফ্রি প্যাকেজে startedAt = শপ তৈরির তারিখ।
 * কাটা হয় atomic ভাবে (findOneAndUpdate + $lt শর্ত) — একসাথে অনেক চেক
 * হলেও লিমিট পার হয় না।
 * ======================================================================
 */

const SHOP_OPTS = { skipTenantScope: true };
const DAY_MS = 86_400_000;
const SHOP_FIELDS = "fraudCheckAddon createdAt plan";

const httpError = (statusCode, code, message) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
};

/* ======================================================
   📅 Date helpers
====================================================== */

function addMonths(date, n) {
  const d = new Date(date);
  const day = d.getDate();
  d.setMonth(d.getMonth() + n);
  // ৩১ জানুয়ারি + ১ মাস → ২৮/২৯ ফেব্রুয়ারি (মার্চে লাফ না দেয়)
  if (d.getDate() < day) d.setDate(0);
  return d;
}

// বাংলাদেশ সময় UTC+6 (DST নেই) — সার্ভার যে টাইমজোনেই চলুক, দৈনিক লিমিট
// বাংলাদেশের রাত ১২টায় রিসেট হবে
const BD_OFFSET_MS = 6 * 60 * 60 * 1000;

function bdDayWindow(now) {
  const dayStart = Math.floor((now.getTime() + BD_OFFSET_MS) / DAY_MS) * DAY_MS - BD_OFFSET_MS;
  return { windowStart: new Date(dayStart), windowEnd: new Date(dayStart + DAY_MS) };
}

/** বর্তমান লিমিট-উইন্ডো: [windowStart, windowEnd) */
export function currentWindow(addon, now = new Date()) {
  if (addon.limitPeriod === "daily") return bdDayWindow(now);

  const start = new Date(addon.startedAt || 0);
  const step = addon.limitPeriod === "yearly" ? 12 : 1;
  if (now <= start) return { windowStart: start, windowEnd: addMonths(start, step) };

  const monthsElapsed =
    (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
  let k = Math.floor(monthsElapsed / step);
  let windowStart = addMonths(start, k * step);
  if (windowStart > now) {
    k -= 1;
    windowStart = addMonths(start, k * step);
  }
  return { windowStart, windowEnd: addMonths(start, (k + 1) * step) };
}

/* ======================================================
   🎁 Default (ফ্রি) প্যাকেজ — প্রতিটা চেকে DB না ছুঁয়ে ছোট cache
====================================================== */

const DEFAULT_CACHE_MS = 60_000;
let defaultCache = { at: 0, pkg: null };

export async function getDefaultPackage() {
  if (Date.now() - defaultCache.at < DEFAULT_CACHE_MS) return defaultCache.pkg;
  await ensureFraudPackagesSeeded();
  const pkg = await FraudCheckPackage.findOne({ isDefault: true }).lean();
  defaultCache = { at: Date.now(), pkg };
  return pkg;
}

/** super-admin ডিফল্ট প্যাকেজ বদলালে/এডিট করলে সাথে সাথে কার্যকর করতে */
export function invalidateDefaultPackageCache() {
  defaultCache = { at: 0, pkg: null };
}

// প্ল্যানে Fraud Checker আছে কিনা — প্ল্যান সংখ্যায় কম, তাই ছোট cache
// (super-admin প্ল্যান এডিট করলে invalidatePlanFraudCache() দিয়ে সাথে সাথে কার্যকর)
const planCache = new Map(); // planKey → { at, allowed }

export async function planIncludesFraudChecker(planKey) {
  const key = String(planKey || "");
  const hit = planCache.get(key);
  if (hit && Date.now() - hit.at < DEFAULT_CACHE_MS) return hit.allowed;
  const features = await getPlanFeatures(key);
  const allowed = Boolean(features?.fraudChecker);
  planCache.set(key, { at: Date.now(), allowed });
  return allowed;
}

/** super-admin প্ল্যান তৈরি/এডিট/ডিলিট করলে */
export function invalidatePlanFraudCache() {
  planCache.clear();
}

/* ======================================================
   🔎 State
====================================================== */

/** পেইড প্যাকেজ চালু আছে কিনা (শুধু Shop.fraudCheckAddon দেখে) */
export function isAddonActive(addon, now = new Date()) {
  return Boolean(
    addon?.packageId && addon?.startedAt && addon?.expiresAt && new Date(addon.expiresAt) > now,
  );
}

/**
 * শপ এখন কোন প্যাকেজে চলছে — প্ল্যানে Fraud Checker না থাকলে not_in_plan;
 * থাকলে পেইড, নাহলে ফ্রি (ফ্রি প্যাকেজই না থাকলে null / expired)।
 * @param {{ fraudCheckAddon?: object, createdAt?: Date, plan?: string }} shop
 */
export async function resolveAddon(shop, now = new Date()) {
  if (!(await planIncludesFraudChecker(shop?.plan))) {
    return { source: "not_in_plan" };
  }

  const paid = shop?.fraudCheckAddon;
  if (isAddonActive(paid, now)) {
    return { ...paid, source: "paid" };
  }

  // আগে পেইড ছিল কিন্তু মেয়াদ শেষ — UI-তে "রিনিউ করুন" দেখানোর জন্য
  const expiredPaid = paid?.packageId
    ? { packageId: paid.packageId, packageName: paid.packageName, expiresAt: paid.expiresAt }
    : null;

  const def = await getDefaultPackage();
  if (!def) {
    return expiredPaid ? { ...paid, source: "expired", expiredPaid } : null;
  }

  return {
    packageId: def._id,
    packageName: def.name,
    checkLimit: def.checkLimit || 0,
    limitPeriod: def.limitPeriod,
    startedAt: shop?.createdAt || new Date(0),
    expiresAt: null, // ফ্রি — মেয়াদ নেই
    usage: paid?.usage || { windowStart: null, count: 0 },
    source: "free",
    expiredPaid,
  };
}

const isResolvedActive = (eff) => eff?.source === "paid" || eff?.source === "free";

/** UI-তে দেখানোর মতো সারাংশ (শপ-admin ও super-admin দুই জায়গাতেই) */
export function summarizeAddon(eff, now = new Date()) {
  if (!eff) return { active: false, planAllowed: true, subscribed: false, source: "none" };
  // প্ল্যানে নেই — শপ-admin-এ Fraud Checker-এর কোনো অপশনই দেখাবে না
  if (eff.source === "not_in_plan") {
    return { active: false, planAllowed: false, subscribed: false, expired: false, source: "not_in_plan" };
  }

  const active = isResolvedActive(eff);
  const win = active ? currentWindow(eff, now) : null;
  const sameWindow =
    win &&
    eff.usage?.windowStart &&
    new Date(eff.usage.windowStart).getTime() === win.windowStart.getTime();
  const used = sameWindow ? eff.usage.count || 0 : 0;
  const unlimited = !eff.checkLimit;
  const isFree = eff.source === "free";

  return {
    active,
    planAllowed: true,
    source: eff.source, // paid | free | expired
    isFree,
    // শপে পেইড প্যাকেজের রেকর্ড আছে (চালু বা মেয়াদ শেষ)
    subscribed: eff.source === "paid" || Boolean(eff.expiredPaid) || eff.source === "expired",
    expired: eff.source === "expired" || Boolean(eff.expiredPaid),
    expiredPaid: eff.expiredPaid || null,
    packageId: eff.packageId,
    packageName: eff.packageName,
    checkLimit: eff.checkLimit || 0,
    unlimited,
    limitPeriod: eff.limitPeriod,
    used,
    remaining: unlimited ? null : Math.max(0, (eff.checkLimit || 0) - used),
    windowStart: win?.windowStart || null,
    windowEnd: win?.windowEnd || null,
    startedAt: isFree ? null : eff.startedAt,
    expiresAt: eff.expiresAt || null,
    daysLeft:
      eff.source === "paid" ? Math.ceil((new Date(eff.expiresAt) - now) / DAY_MS) : null,
  };
}

export async function getShopAddonSummary(shopId) {
  const shop = await Shop.findById(shopId).select(SHOP_FIELDS).setOptions(SHOP_OPTS).lean();
  return summarizeAddon(await resolveAddon(shop));
}

/** শপে এখন fraud check চলবে কিনা (পেইড বা ফ্রি) */
export async function isShopAddonActive(shopId) {
  const shop = await Shop.findById(shopId).select(SHOP_FIELDS).setOptions(SHOP_OPTS).lean();
  return isResolvedActive(await resolveAddon(shop));
}

/* ======================================================
   🎟️ Quota
====================================================== */

export const planNotIncludedError = () =>
  httpError(
    403,
    "PLAN_NOT_INCLUDED",
    "আপনার প্ল্যানে Courier Fraud Checker নেই। এই ফিচার পেতে প্ল্যান আপগ্রেড করুন।",
  );

const periodWord = (p) => (p === "daily" ? "আজকের" : p === "yearly" ? "এই বছরের" : "এই মাসের");

/**
 * একটা চেকের quota কাটে। add-on না থাকলে ADDON_REQUIRED, লিমিট শেষ হলে
 * QUOTA_EXCEEDED (403) throw করে।
 * @returns {{ windowStart: Date, summary: object }}
 */
export async function consumeFraudQuota(shopId) {
  const shop = await Shop.findById(shopId).select(SHOP_FIELDS).setOptions(SHOP_OPTS).lean();
  const eff = await resolveAddon(shop);

  if (eff?.source === "not_in_plan") throw planNotIncludedError();
  if (!isResolvedActive(eff)) {
    throw httpError(
      403,
      "ADDON_REQUIRED",
      eff?.expiredPaid
        ? "Fraud Checker প্যাকেজের মেয়াদ শেষ। চালু রাখতে প্যাকেজ রিনিউ করুন।"
        : "Fraud Checker add-on চালু নেই। ব্যবহার করতে একটি প্যাকেজ নিন।",
    );
  }

  const { windowStart } = currentWindow(eff);

  // উইন্ডো বদলালে কাউন্ট রিসেট — $ne (শুধু $lt না), কারণ পেইড ↔ ফ্রি বদলালে
  // আগের উইন্ডো নতুনটার পরেও শুরু হতে পারে (যেমন আজ দুপুরে পেইড শুরু, পরে
  // বাতিল → ফ্রি-র দৈনিক উইন্ডো আজ রাত ১২টা থেকে)
  await Shop.updateOne(
    { _id: shopId, "fraudCheckAddon.usage.windowStart": { $ne: windowStart } },
    {
      $set: {
        "fraudCheckAddon.usage.windowStart": windowStart,
        "fraudCheckAddon.usage.count": 0,
      },
    },
  ).setOptions(SHOP_OPTS);

  const filter = { _id: shopId, "fraudCheckAddon.usage.windowStart": windowStart };
  if (eff.checkLimit > 0) {
    filter["fraudCheckAddon.usage.count"] = { $lt: eff.checkLimit };
  }

  const updated = await Shop.findOneAndUpdate(
    filter,
    { $inc: { "fraudCheckAddon.usage.count": 1 } },
    { new: true, projection: { fraudCheckAddon: 1 } },
  )
    .setOptions(SHOP_OPTS)
    .lean();

  if (!updated) {
    throw httpError(
      403,
      "QUOTA_EXCEEDED",
      eff.source === "free"
        ? `ফ্রি প্যাকেজে ${periodWord(eff.limitPeriod)} ${eff.checkLimit}টি চেক শেষ। আরও চেক করতে প্যাকেজ আপগ্রেড করুন।`
        : `${periodWord(eff.limitPeriod)} ${eff.checkLimit}টি চেকের লিমিট শেষ। আরও চেক করতে বড় প্যাকেজে আপগ্রেড করুন।`,
    );
  }

  return {
    windowStart,
    summary: summarizeAddon({ ...eff, usage: updated.fraudCheckAddon?.usage }),
  };
}

/** চেক ব্যর্থ হলে (কুরিয়ার ডেটা আসেনি) কাটা quota ফেরত */
export async function refundFraudQuota(shopId, windowStart) {
  if (!shopId || !windowStart) return;
  await Shop.updateOne(
    {
      _id: shopId,
      "fraudCheckAddon.usage.windowStart": windowStart,
      "fraudCheckAddon.usage.count": { $gt: 0 },
    },
    { $inc: { "fraudCheckAddon.usage.count": -1 } },
  )
    .setOptions(SHOP_OPTS)
    .catch((err) => console.error("🛡️ Fraud quota refund failed:", err?.message));
}

/* ======================================================
   🛠️ Super-admin actions — শপে সরাসরি (পেইড) প্যাকেজ মেয়াদসহ চালু/রিনিউ/বাতিল।
   শুধু সেই শপে, যার প্ল্যানে Fraud Checker টিক দেওয়া।
====================================================== */

async function loadShop(shopId) {
  const shop = await Shop.findById(shopId).setOptions(SHOP_OPTS);
  if (!shop) throw httpError(404, "SHOP_NOT_FOUND", "Shop not found");
  return shop;
}

async function loadPackage(packageId) {
  const pkg = await FraudCheckPackage.findById(packageId).lean();
  if (!pkg) throw httpError(404, "PACKAGE_NOT_FOUND", "প্যাকেজ পাওয়া যায়নি");
  return pkg;
}

async function assertPlanAllows(shop) {
  if (!(await planIncludesFraudChecker(shop.plan))) {
    throw httpError(
      400,
      "PLAN_NOT_INCLUDED",
      `এই শপের প্ল্যানে (${shop.plan}) Fraud Checker নেই। আগে Plans পেজ থেকে প্ল্যানে "Fraud Checker" টিক দিন।`,
    );
  }
}

const shopSummary = async (shop) =>
  summarizeAddon(
    await resolveAddon({
      fraudCheckAddon: shop.fraudCheckAddon?.toObject?.() ?? shop.fraudCheckAddon,
      createdAt: shop.createdAt,
      plan: shop.plan,
    }),
  );

/** শপে প্যাকেজ চালু/পরিবর্তন — নতুন করে শুরু হয়, usage রিসেট */
export async function assignPackage(shopId, { packageId, startDate, days, actorName } = {}) {
  const [shop, pkg] = await Promise.all([loadShop(shopId), loadPackage(packageId)]);
  await assertPlanAllows(shop);

  const start = startDate ? new Date(startDate) : new Date();
  if (Number.isNaN(start.getTime())) throw httpError(400, "INVALID_DATE", "শুরুর তারিখ সঠিক নয়");
  const d = Number(days) > 0 ? Math.round(Number(days)) : pkg.billingDays;

  shop.fraudCheckAddon = {
    packageId: pkg._id,
    packageName: pkg.name,
    checkLimit: pkg.checkLimit,
    limitPeriod: pkg.limitPeriod,
    startedAt: start,
    expiresAt: new Date(start.getTime() + d * DAY_MS),
    usage: { windowStart: null, count: 0 },
    assignedByName: actorName || "",
  };
  await shop.save();
  return shopSummary(shop);
}

/**
 * মেয়াদ বাড়ানো। চালু থাকলে বর্তমান মেয়াদের শেষ থেকে যোগ হয় (usage অক্ষত);
 * মেয়াদ শেষ হয়ে গিয়ে থাকলে আজ থেকে নতুন করে শুরু। প্যাকেজটা এখনো থাকলে
 * তার বর্তমান লিমিট নেওয়া হয়।
 */
export async function renewPackage(shopId, { days, actorName } = {}) {
  const shop = await loadShop(shopId);
  await assertPlanAllows(shop);
  const addon = shop.fraudCheckAddon;
  if (!addon?.packageId) throw httpError(400, "NO_ADDON", "এই শপে কোনো পেইড প্যাকেজ নেই");

  const pkg = await FraudCheckPackage.findById(addon.packageId).lean();
  const d = Number(days) > 0 ? Math.round(Number(days)) : pkg?.billingDays || 30;
  const now = new Date();

  if (pkg) {
    addon.packageName = pkg.name;
    addon.checkLimit = pkg.checkLimit;
    addon.limitPeriod = pkg.limitPeriod;
  }

  if (isAddonActive(addon, now)) {
    addon.expiresAt = new Date(new Date(addon.expiresAt).getTime() + d * DAY_MS);
  } else {
    addon.startedAt = now;
    addon.expiresAt = new Date(now.getTime() + d * DAY_MS);
    addon.usage = { windowStart: null, count: 0 };
  }
  if (actorName) addon.assignedByName = actorName;

  await shop.save();
  return shopSummary(shop);
}

/** সরাসরি দেওয়া প্যাকেজ বাতিল — ফ্রি প্যাকেজে ফিরে যায় */
export async function removePackage(shopId) {
  const shop = await loadShop(shopId);
  shop.fraudCheckAddon = {
    packageId: null,
    packageName: "",
    checkLimit: 0,
    limitPeriod: "monthly",
    startedAt: null,
    expiresAt: null,
    usage: { windowStart: null, count: 0 },
    assignedByName: "",
  };
  await shop.save();
  return shopSummary(shop);
}

/**
 * বর্তমান লিমিট-উইন্ডোর (আজকের/এই মাসের/এই বছরের) ব্যবহৃত চেক ০ করে দেয় —
 * পেইড ও ফ্রি দুই ধরনের শপেই। প্যাকেজ/মেয়াদ অক্ষত থাকে।
 */
export async function resetUsage(shopId) {
  const load = () =>
    Shop.findById(shopId).select(SHOP_FIELDS).setOptions(SHOP_OPTS).lean();

  const shop = await load();
  if (!shop) throw httpError(404, "SHOP_NOT_FOUND", "Shop not found");

  const eff = await resolveAddon(shop);
  if (eff?.source === "not_in_plan") {
    throw httpError(
      400,
      "PLAN_NOT_INCLUDED",
      `এই শপের প্ল্যানে (${shop.plan}) Fraud Checker নেই — রিসেট করার মতো কোনো লিমিট নেই।`,
    );
  }
  if (!isResolvedActive(eff)) {
    throw httpError(400, "ADDON_INACTIVE", "এই শপে Fraud Checker চালু নেই — রিসেট করার মতো কোনো লিমিট নেই।");
  }

  const { windowStart } = currentWindow(eff);
  // শুধু usage সাবফিল্ড — ফ্রি শপে (packageId নেই) বাকি fraudCheckAddon অক্ষত থাকে
  await Shop.updateOne(
    { _id: shopId },
    {
      $set: {
        "fraudCheckAddon.usage.windowStart": windowStart,
        "fraudCheckAddon.usage.count": 0,
      },
    },
  ).setOptions(SHOP_OPTS);

  return summarizeAddon(await resolveAddon(await load()));
}

export default {
  currentWindow,
  isAddonActive,
  resolveAddon,
  summarizeAddon,
  getDefaultPackage,
  invalidateDefaultPackageCache,
  invalidatePlanFraudCache,
  planIncludesFraudChecker,
  getShopAddonSummary,
  isShopAddonActive,
  consumeFraudQuota,
  refundFraudQuota,
  assignPackage,
  renewPackage,
  removePackage,
  resetUsage,
};
