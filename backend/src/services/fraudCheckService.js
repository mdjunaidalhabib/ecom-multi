import Order from "../models/Order.js";
import Shop from "../models/Shop.js";
import FraudCheckCache from "../models/FraudCheckCache.js";
import { consumeFraudQuota, refundFraudQuota } from "./fraudAddonService.js";

/**
 * ======================================================================
 * 🛡️ COURIER FRAUD CHECKER
 * ======================================================================
 * একটা ফোন নাম্বারের ঝুঁকি দুইটা উৎস মিলিয়ে হিসাব হয়:
 *
 *  1) কুরিয়ার হিস্ট্রি (platform-wide) — কুরিয়ার-এগ্রিগেটর API থেকে
 *     (Steadfast/Pathao/RedX/... সব কুরিয়ারে এই নাম্বারে মোট কত পার্সেল,
 *     কতগুলো ডেলিভার্ড, কতগুলো ফেরত/ক্যানসেল)। ফলাফল FraudCheckCache-এ
 *     cache থাকে, তাই একই নাম্বার বারবার চেক করলে API quota খরচ হয় না।
 *
 *  2) এই শপের নিজস্ব হিস্ট্রি — এই নাম্বারে এই শপে আগে কয়টা অর্ডার
 *     delivered, কয়টা কুরিয়ার থেকে ফেরত এসেছে, এখন কয়টা চলমান।
 *     এটা সবসময় live query (cache হয় না, অন্য শপের সাথে শেয়ার হয় না)।
 *
 * কুরিয়ার API কনফিগার করা না থাকলে বা ফেল করলে শুধু শপের হিস্ট্রি দিয়েই
 * রিপোর্ট দেওয়া হয় (partial: true) — অর্ডার ফ্লো কখনো আটকায় না।
 *
 * ENV:
 *   FRAUD_CHECK_PROVIDER     = bdcourier (ডিফল্ট)
 *   BDCOURIER_API_KEY        = BD Courier ড্যাশবোর্ড থেকে পাওয়া API key
 *   BDCOURIER_API_URL        = ঐচ্ছিক, ডিফল্ট https://api.bdcourier.com/courier-check
 *   FRAUD_CHECK_CACHE_HOURS  = কত ঘন্টা পর্যন্ত cache "fresh" ধরা হবে (ডিফল্ট 12)
 *   FRAUD_AUTO_CHECK         = "false" দিলে সব শপে অটো-চেক বন্ধ (master switch)।
 *                              চালু থাকলেও প্রতিটা শপে অটো-চেক ডিফল্ট বন্ধ —
 *                              শপ admin নিজে চালু করে (Shop.fraudCheckAutoCheck)
 * ======================================================================
 */

const DEFAULT_BDCOURIER_URL = "https://api.bdcourier.com/courier-check";
const REQUEST_TIMEOUT_MS = 12_000;
const CACHE_RETENTION_DAYS = 7;
// parser বদলালে বাড়ান — পুরনো version-এর cache "নেই" ধরে আবার API থেকে আনা হয়
// (v2: SteadFast-এর rate-only ডেটা — আগে এগুলো 0 হিসেবে সেভ হতো;
//  v3: BD Courier-এর ফ্রড রিপোর্ট + risk verdict + তাদের নিজের success ratio)
const CACHE_VERSION = 3;
// "Refresh" বারবার চাপলে quota যাতে শেষ না হয় — এর চেয়ে নতুন cache থাকলে সেটাই ফেরত
const REFRESH_COOLDOWN_MS = 5 * 60 * 1000;

const LEVEL_THRESHOLDS = { low: 80, medium: 50 }; // score ≥80 low, ≥50 medium, বাকি high

/* ======================================================
   📞 Phone helpers
====================================================== */

/**
 * যেকোনো ফরম্যাট (+880 1712-345678, 8801712345678, 01712 345678) →
 * "01712345678"। বৈধ বাংলাদেশি মোবাইল নাম্বার না হলে null।
 */
export function normalizeBdPhone(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("880")) digits = digits.slice(2);
  else if (digits.startsWith("88")) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith("1")) digits = `0${digits}`;
  return /^01[3-9]\d{8}$/.test(digits) ? digits : null;
}

/**
 * billing.phone ইউজার যেভাবে টাইপ করেছে সেভাবেই সেভ থাকে (স্পেস/ড্যাশ/+880
 * সহ), তাই শেষের ১০ ডিজিট দিয়ে ম্যাচ করা হয় — মাঝে যেকোনো non-digit চলবে।
 */
function phoneMatchRegex(normalized) {
  const last10 = normalized.slice(-10);
  return new RegExp(`${last10.split("").join("\\D*")}\\D*$`);
}

/* ======================================================
   ⚙️ Config
====================================================== */

function getProviderKey() {
  return String(process.env.FRAUD_CHECK_PROVIDER || "bdcourier")
    .trim()
    .toLowerCase();
}

function cacheFreshMs() {
  const hours = Number(process.env.FRAUD_CHECK_CACHE_HOURS);
  return (Number.isFinite(hours) && hours > 0 ? hours : 12) * 60 * 60 * 1000;
}

export function isCourierCheckEnabled() {
  const provider = PROVIDERS[getProviderKey()];
  return Boolean(provider?.isConfigured());
}

export function isAutoCheckEnabled() {
  return String(process.env.FRAUD_AUTO_CHECK || "true").toLowerCase() !== "false";
}

export function getFraudCheckStatus() {
  const key = getProviderKey();
  return {
    provider: key,
    providerName: PROVIDERS[key]?.name || key,
    courierEnabled: isCourierCheckEnabled(),
    autoCheck: isAutoCheckEnabled(),
    cacheHours: cacheFreshMs() / 3_600_000,
  };
}

/* ======================================================
   🔢 Small utils
====================================================== */

const toNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

const pickNum = (obj, keys) => {
  for (const k of keys) {
    if (obj?.[k] !== undefined && obj?.[k] !== null && obj?.[k] !== "") {
      return toNum(obj[k]);
    }
  }
  return 0;
};

const ratioOf = (success, total) =>
  total > 0 ? Math.round((success / total) * 1000) / 10 : 0;

class FraudProviderError extends Error {
  constructor(message, code, statusCode) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

/* ======================================================
   🔌 PROVIDERS
   প্রতিটা provider একই normalized shape ফেরত দেয়:
   { summary: {total, success, cancelled, ratio},
     couriers: [{key, name, logo, total, success, cancelled, ratio}] }
   নতুন provider যোগ করতে শুধু এই object-এ একটা entry যোগ করুন।
====================================================== */

const PROVIDERS = {
  bdcourier: {
    name: "BD Courier",
    isConfigured: () => Boolean(String(process.env.BDCOURIER_API_KEY || "").trim()),
    fetch: fetchFromBdCourier,
  },
};

async function fetchFromBdCourier(phone) {
  const apiKey = String(process.env.BDCOURIER_API_KEY || "").trim();
  const url = new URL(process.env.BDCOURIER_API_URL || DEFAULT_BDCOURIER_URL);
  url.searchParams.set("phone", phone);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let resp;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ phone }),
      signal: controller.signal,
    });
  } catch (err) {
    throw new FraudProviderError(
      err?.name === "AbortError"
        ? "কুরিয়ার সার্ভার সময়মতো সাড়া দেয়নি"
        : "কুরিয়ার সার্ভারে কানেক্ট করা যায়নি",
      "PROVIDER_UNREACHABLE",
    );
  } finally {
    clearTimeout(timer);
  }

  const raw = await resp.text();
  let body = null;
  try {
    body = JSON.parse(raw);
  } catch {
    // নিচে handle হবে
  }

  if (resp.status === 401 || resp.status === 403) {
    throw new FraudProviderError("Fraud check API key সঠিক নয় বা মেয়াদ শেষ", "PROVIDER_AUTH", resp.status);
  }
  if (resp.status === 429) {
    throw new FraudProviderError("Fraud check API-এর লিমিট শেষ, কিছুক্ষণ পর চেষ্টা করুন", "PROVIDER_RATE_LIMIT", 429);
  }
  if (!resp.ok || !body) {
    throw new FraudProviderError(
      body?.message || body?.error || `Fraud check API error (HTTP ${resp.status})`,
      "PROVIDER_ERROR",
      resp.status,
    );
  }
  if (String(body.status || "").toLowerCase() === "error" || body.success === false) {
    throw new FraudProviderError(body.message || body.error || "Fraud check API error", "PROVIDER_ERROR");
  }

  return parseCourierAggregate(body);
}

/**
 * এগ্রিগেটর রেসপন্সের shape ভার্সনভেদে একটু আলাদা হয় (courierData / data,
 * total_parcel / total ইত্যাদি) — তাই defensive ভাবে parse করা হয়।
 */
function parseCourierAggregate(body) {
  const root =
    body?.courierData ||
    body?.data?.courierData ||
    (body?.data && typeof body.data === "object" ? body.data : null) ||
    body;

  const TOTAL = ["total_parcel", "total_parcels", "total", "total_order"];
  const SUCCESS = ["success_parcel", "success_parcels", "success", "delivered", "delivered_parcel"];
  const CANCEL = ["cancelled_parcel", "canceled_parcel", "cancelled_parcels", "cancel", "cancelled", "returned"];
  const RATIO = ["success_ratio", "success_rate", "ratio"];

  const couriers = [];
  let summaryRaw = null;

  for (const [key, val] of Object.entries(root || {})) {
    if (!val || typeof val !== "object" || Array.isArray(val)) continue;
    if (key.toLowerCase() === "summary") {
      summaryRaw = val;
      continue;
    }
    const total = pickNum(val, TOTAL);
    const success = pickNum(val, SUCCESS);
    const cancelled = pickNum(val, CANCEL);
    // কোনো সংখ্যাসূচক ফিল্ডই নেই এমন object (meta ইত্যাদি) বাদ
    if (!TOTAL.concat(SUCCESS, CANCEL).some((k) => k in val)) continue;

    // SteadFast এখন শুধু সফলতার হার + আনুমানিক রেঞ্জ দেয় (rate_only: true,
    // parcel_range: "3", total_parcel: 0)। সঠিক সংখ্যা থাকলে সেটাই নেওয়া হয়।
    const parcelRange = String(val.parcel_range ?? "").trim();
    const rateRatio = Math.min(100, pickNum(val, RATIO));
    let approx = 0;
    if (val.rate_only === true && total === 0) {
      approx = rangeLowerBound(parcelRange);
      // রেঞ্জ না দিয়ে শুধু হার দিলে অন্তত ১টা পার্সেল ধরা হয়
      if (!approx && !parcelRange && rateRatio > 0) approx = 1;
    }
    const rateOnly = approx > 0;

    couriers.push({
      key,
      name: String(val.name || key),
      logo: typeof val.logo === "string" ? val.logo : "",
      total,
      success,
      cancelled,
      ratio: rateOnly ? rateRatio : ratioOf(success, total),
      rateOnly,
      parcelRange: rateOnly ? parcelRange : "",
      approx,
    });
  }

  couriers.sort((a, b) => Math.max(b.total, b.approx) - Math.max(a.total, a.approx));

  const summed = couriers.reduce(
    (acc, c) => ({
      total: acc.total + c.total,
      success: acc.success + c.success,
      cancelled: acc.cancelled + c.cancelled,
    }),
    { total: 0, success: 0, cancelled: 0 },
  );

  const summary = summaryRaw
    ? {
        total: pickNum(summaryRaw, TOTAL),
        success: pickNum(summaryRaw, SUCCESS),
        cancelled: pickNum(summaryRaw, CANCEL),
      }
    : summed;

  // rate-only কুরিয়ারের হার তার আনুমানিক পার্সেল সংখ্যা দিয়ে ওজন করে যোগ —
  // যেমন Pathao 5/6 + SteadFast ~3 @100% → (5 + 3) / (6 + 3)
  const rateOnly = couriers.filter((c) => c.rateOnly);
  const approxExtra = rateOnly.reduce((n, c) => n + c.approx, 0);
  const approxSuccess = rateOnly.reduce((n, c) => n + (c.ratio / 100) * c.approx, 0);
  summary.approxTotal = summary.total + approxExtra;
  // BD Courier নিজে যে সফলতার হার দেখায় (bdcourier.com-এর সাথে মিলবে) — না
  // থাকলে নিজেরা হিসাব (সঠিক সংখ্যা + rate-only হার, ওজনসহ)
  const apiRatio =
    summaryRaw && RATIO.some((k) => k in summaryRaw) ? Math.min(100, pickNum(summaryRaw, RATIO)) : null;
  summary.ratio =
    apiRatio !== null && summary.approxTotal > 0
      ? apiRatio
      : ratioOf(summary.success + approxSuccess, summary.approxTotal);

  return {
    summary,
    couriers,
    reports: parseReports(body?.reports ?? body?.data?.reports),
    verdict: parseVerdict(body?.risk_verdict ?? body?.data?.risk_verdict),
  };
}

/** মার্চেন্টদের দেওয়া ফ্রড রিপোর্ট — শুধু দেখানোর জন্য দরকারি ফিল্ড */
function parseReports(list) {
  if (!Array.isArray(list)) return [];
  const str = (v, max) => String(v ?? "").trim().slice(0, max);
  return list
    .filter((r) => r && typeof r === "object")
    .slice(0, 50)
    .map((r) => {
      const created = r.created_at || r.createdAt ? new Date(r.created_at || r.createdAt) : null;
      return {
        id: str(r.id, 64),
        name: str(r.name, 120),
        details: str(r.details, 1000),
        createdAt: created && !Number.isNaN(created.getTime()) ? created : null,
        courierName: str(r.courierName || r.courier_name, 60),
        courierLogo: typeof r.courierLogo === "string" ? r.courierLogo : "",
      };
    });
}

/** BD Courier-এর নিজের মতামত (safe / caution / risky ...) → low/medium/high */
function parseVerdict(v) {
  if (!v || typeof v !== "object") return null;
  const raw = String(v.level || "").trim().toLowerCase();
  const level = /safe|low|good|trusted/.test(raw)
    ? "low"
    : /risk|high|danger|fraud|bad|block/.test(raw)
      ? "high"
      : /caution|medium|moderate|warn|average/.test(raw)
        ? "medium"
        : null;
  return {
    level,
    rawLevel: raw,
    label: String(v.label || "").slice(0, 60),
    action: String(v.action || "").slice(0, 120),
    color: String(v.color || "").slice(0, 20),
    reasons: Array.isArray(v.reasons) ? v.reasons.map((r) => String(r).slice(0, 200)).slice(0, 10) : [],
  };
}

/** "3" → 3, "11-20" → 11, "50+" → 50, "" → 0 */
function rangeLowerBound(range) {
  const m = String(range || "").match(/\d+/);
  return m ? toNum(m[0]) : 0;
}

/* ======================================================
   🗄️ Courier history (cache-first)
====================================================== */

const inFlight = new Map();

const isCurrentCache = (doc) => Boolean(doc) && (doc.v || 1) >= CACHE_VERSION;

async function getCourierHistory(phone, { refresh = false, cacheOnly = false } = {}) {
  const providerKey = getProviderKey();
  const provider = PROVIDERS[providerKey];

  if (!provider) {
    return { data: null, error: `অজানা fraud check provider: ${providerKey}`, code: "PROVIDER_UNKNOWN" };
  }
  if (!provider.isConfigured()) {
    return { data: null, error: null, code: "NOT_CONFIGURED" };
  }

  const cached = await FraudCheckCache.findOne({ phone, provider: providerKey }).lean();

  // আগে চেক করা রিপোর্ট আবার দেখা (quota কাটা হয়নি) — API কল না করে
  // সেভ করা ডেটাই, যত পুরনোই হোক। নতুন ডেটা চাইলে "আবার চেক" (refresh)।
  // পুরনো version-এর cache "নেই" ধরা হয় — তখন checkOrder অর্ডারের সেভ করা
  // snapshot দেখায় (চেক কাটা হয় না)
  if (cacheOnly) {
    return isCurrentCache(cached)
      ? { data: shapeCache(cached), fromCache: true }
      : { data: null, error: null, code: "NO_CACHE" };
  }

  const age = cached ? Date.now() - new Date(cached.fetchedAt).getTime() : Infinity;
  const useCache =
    isCurrentCache(cached) && (refresh ? age < REFRESH_COOLDOWN_MS : age < cacheFreshMs());

  if (useCache) {
    return { data: shapeCache(cached), fromCache: true };
  }

  // একই নাম্বার একসাথে কয়েকবার চেক হলে (bulk/auto+manual) API একবারই কল হবে
  const flightKey = `${providerKey}:${phone}`;
  if (!inFlight.has(flightKey)) {
    inFlight.set(
      flightKey,
      (async () => {
        const result = await provider.fetch(phone);
        const fetchedAt = new Date();
        const doc = await FraudCheckCache.findOneAndUpdate(
          { phone },
          {
            phone,
            provider: providerKey,
            v: CACHE_VERSION,
            summary: result.summary,
            couriers: result.couriers,
            reports: result.reports,
            verdict: result.verdict,
            fetchedAt,
            expiresAt: new Date(fetchedAt.getTime() + CACHE_RETENTION_DAYS * 86_400_000),
          },
          { upsert: true, new: true, setDefaultsOnInsert: true },
        ).lean();
        return shapeCache(doc);
      })().finally(() => inFlight.delete(flightKey)),
    );
  }

  try {
    const data = await inFlight.get(flightKey);
    return { data, fromCache: false };
  } catch (err) {
    console.error("🛡️ Fraud check provider error:", err?.code, err?.message);
    // API ফেল করলে পুরনো (stale) cache থাকলে সেটাই দেখাও, সাথে warning
    if (cached) {
      return {
        data: shapeCache(cached),
        fromCache: true,
        stale: true,
        error: err?.message || "Fraud check API error",
        code: err?.code || "PROVIDER_ERROR",
      };
    }
    return { data: null, error: err?.message || "Fraud check API error", code: err?.code || "PROVIDER_ERROR" };
  }
}

function shapeCache(doc) {
  return {
    provider: doc.provider,
    providerName: PROVIDERS[doc.provider]?.name || doc.provider,
    summary: {
      total: doc.summary?.total || 0,
      success: doc.summary?.success || 0,
      cancelled: doc.summary?.cancelled || 0,
      ratio: doc.summary?.ratio || 0,
      approxTotal: doc.summary?.approxTotal ?? doc.summary?.total ?? 0,
    },
    couriers: (doc.couriers || []).map(
      ({ key, name, logo, total, success, cancelled, ratio, rateOnly, parcelRange, approx }) => ({
        key,
        name,
        logo,
        total,
        success,
        cancelled,
        ratio,
        rateOnly: Boolean(rateOnly),
        parcelRange: parcelRange || "",
        approx: approx || 0,
      }),
    ),
    reports: (doc.reports || []).map(({ id, name, details, createdAt, courierName, courierLogo }) => ({
      id,
      name,
      details,
      createdAt,
      courierName,
      courierLogo,
    })),
    verdict: doc.verdict?.label || doc.verdict?.level || doc.verdict?.rawLevel
      ? {
          level: doc.verdict.level || null,
          rawLevel: doc.verdict.rawLevel || "",
          label: doc.verdict.label || "",
          action: doc.verdict.action || "",
          color: doc.verdict.color || "",
          reasons: doc.verdict.reasons || [],
        }
      : null,
    fetchedAt: doc.fetchedAt,
  };
}

/* ======================================================
   🏪 এই শপের নিজস্ব হিস্ট্রি
====================================================== */

async function getShopHistory(phone, { shopId, excludeOrderId } = {}) {
  const filter = { "billing.phone": { $regex: phoneMatchRegex(phone) } };
  if (shopId) filter.shopId = shopId;
  if (excludeOrderId) filter._id = { $ne: excludeOrderId };

  const orders = await Order.find(filter)
    .select("status orderNumber total createdAt courier.trackingId")
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();

  const stats = {
    totalOrders: orders.length,
    delivered: 0,
    // কুরিয়ারে পাঠানোর পর ফেরত/ক্যানসেল (কাস্টমার রিসিভ করেনি) + returned
    refused: 0,
    // কুরিয়ারে যাওয়ার আগেই ক্যানসেল (স্টক নেই, কাস্টমার ফোন ধরেনি ইত্যাদি)
    cancelledBeforeShip: 0,
    // এখনো চলমান (pending/confirmed/shipped) — একই নাম্বারে ডুপ্লিকেট অর্ডারের সংকেত
    active: 0,
    recent: [],
  };

  for (const o of orders) {
    if (o.status === "delivered") stats.delivered += 1;
    else if (o.status === "returned") stats.refused += 1;
    else if (o.status === "cancelled") {
      if (o.courier?.trackingId) stats.refused += 1;
      else stats.cancelledBeforeShip += 1;
    } else stats.active += 1;
  }

  stats.recent = orders.slice(0, 5).map((o) => ({
    _id: o._id,
    orderNumber: o.orderNumber,
    status: o.status,
    total: o.total,
    createdAt: o.createdAt,
  }));

  return stats;
}

/* ======================================================
   🧮 Risk scoring
====================================================== */

export function computeRisk({ courier, shop }) {
  const reasons = [];
  const cTotal = courier?.summary?.total || 0;
  const cSuccess = courier?.summary?.success || 0;
  const cCancelled = courier?.summary?.cancelled || 0;
  // সঠিক সংখ্যা + শুধু-হার-দেওয়া কুরিয়ারের (SteadFast) আনুমানিক পার্সেল
  const cApprox = Math.max(cTotal, courier?.summary?.approxTotal || 0);
  const rateOnly = (courier?.couriers || []).filter((c) => c.rateOnly && c.approx > 0);
  const shopFinished = (shop?.delivered || 0) + (shop?.refused || 0);
  const fraudReports = courier?.reports?.length || 0;
  const verdict = courier?.verdict || null;

  if (!cApprox && !shopFinished && !fraudReports) {
    reasons.push("কোনো কুরিয়ার বা অর্ডার হিস্ট্রি পাওয়া যায়নি — নতুন কাস্টমার");
    if (shop?.active > 0) {
      reasons.push(`এই নাম্বারে আরও ${shop.active}টি অর্ডার চলমান আছে`);
    }
    return { level: "new", score: null, confidence: "none", reasons };
  }

  // ভিত্তি: BD Courier-এর নিজের success ratio (bdcourier.com-এ যা দেখায়) —
  // শপের হিস্ট্রি দিয়ে স্কোর বদলানো হয় না, যাতে তাদের সাথে মেলে; শপের খারাপ
  // অভিজ্ঞতা শুধু level বাড়ায় (নিচে)। কুরিয়ার ডেটা না থাকলে শপের অনুপাত।
  const cRatio =
    courier?.summary?.ratio ?? (cTotal > 0 ? (cSuccess / cTotal) * 100 : 0);
  let score =
    cApprox > 0 ? cRatio : shopFinished > 0 ? (shop.delivered / shopFinished) * 100 : 0;

  if (cTotal > 0) {
    reasons.push(
      `কুরিয়ারে মোট ${cTotal}টি পার্সেল — ${cSuccess}টি ডেলিভার্ড, ${cCancelled}টি ফেরত/ক্যানসেল`,
    );
  }
  for (const c of rateOnly) {
    reasons.push(
      `${c.name}-এ আনুমানিক ${c.parcelRange || c.approx}টি পার্সেল, সফলতার হার ${Math.round(c.ratio)}% (${c.name} সঠিক সংখ্যা জানায় না, শুধু হার)`,
    );
  }

  if (fraudReports > 0) {
    reasons.push(`মার্চেন্টরা এই নাম্বারে ${fraudReports}টি ফ্রড রিপোর্ট করেছে`);
  }
  for (const r of verdict?.reasons || []) {
    reasons.push(`BD Courier: ${r}`);
  }

  if (shop.delivered > 0) {
    reasons.push(`এই শপে আগে ${shop.delivered}টি অর্ডার সফলভাবে ডেলিভার্ড`);
  }
  if (shop.refused > 0) {
    reasons.push(`এই শপের ${shop.refused}টি অর্ডার কুরিয়ার থেকে ফেরত এসেছে`);
  }
  if (shop.active > 0) {
    reasons.push(`এই নাম্বারে আরও ${shop.active}টি অর্ডার চলমান আছে — ডুপ্লিকেট কিনা দেখে নিন`);
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  // level: BD Courier-এর মতামত থাকলে সেটাই (তাদের সাথে মিলবে), নাহলে স্কোর থেকে
  const RANK = { low: 0, medium: 1, high: 2 };
  let level =
    (cApprox > 0 || fraudReports > 0) && verdict?.level
      ? verdict.level
      : score >= LEVEL_THRESHOLDS.low
        ? "low"
        : score >= LEVEL_THRESHOLDS.medium
          ? "medium"
          : "high";
  const atLeast = (lvl) => {
    if (RANK[lvl] > RANK[level]) level = lvl;
  };

  // ফ্রড রিপোর্ট আছে — অন্তত সতর্কতা; ৩টা বা বেশি হলে উচ্চ ঝুঁকি
  if (fraudReports >= 3) atLeast("high");
  else if (fraudReports > 0) atLeast("medium");

  // এই শপের নিজের খারাপ অভিজ্ঞতা — শুধু level বাড়ায়, কমায় না
  if (shop.refused >= 2 && shop.delivered === 0) {
    atLeast("high");
    reasons.push("এই শপে একাধিকবার পার্সেল রিসিভ করেনি, একটাও নেয়নি");
  } else if (shop.refused > shop.delivered) {
    atLeast("medium");
  }

  const dataPoints = cApprox + shopFinished + fraudReports;
  const confidence = dataPoints >= 10 ? "high" : dataPoints >= 3 ? "medium" : "low";
  if (confidence === "low") {
    reasons.push("হিস্ট্রি খুব কম — ফলাফল পুরোপুরি নির্ভরযোগ্য না");
  }

  return { level, score, confidence, reasons };
}

/* ======================================================
   🚀 Public API
====================================================== */

/**
 * একটা ফোন নাম্বারের পূর্ণ fraud রিপোর্ট।
 * @param {string} rawPhone
 * @param {{refresh?: boolean, shopId?: string, excludeOrderId?: string}} opts
 */
export async function checkPhone(rawPhone, opts = {}) {
  const phone = normalizeBdPhone(rawPhone);
  if (!phone) {
    const err = new Error("সঠিক বাংলাদেশি মোবাইল নাম্বার নয় (01XXXXXXXXX)");
    err.statusCode = 400;
    err.code = "INVALID_PHONE";
    throw err;
  }

  const [courierResult, shop] = await Promise.all([
    getCourierHistory(phone, { refresh: opts.refresh, cacheOnly: opts.cacheOnly }),
    getShopHistory(phone, { shopId: opts.shopId, excludeOrderId: opts.excludeOrderId }),
  ]);

  const courier = courierResult.data;
  const risk = computeRisk({ courier, shop });

  return {
    phone,
    risk,
    courier,
    courierStatus: {
      enabled: courierResult.code !== "NOT_CONFIGURED",
      fromCache: Boolean(courierResult.fromCache),
      stale: Boolean(courierResult.stale),
      error: courierResult.error || null,
      code: courierResult.code || null,
    },
    shop,
    partial: !courier,
    checkedAt: new Date(),
  };
}

function snapshotFromReport(report) {
  return {
    level: report.risk.level,
    score: report.risk.score,
    courierTotal: report.courier?.summary?.total || 0,
    courierSuccess: report.courier?.summary?.success || 0,
    courierCancelled: report.courier?.summary?.cancelled || 0,
    courierApprox: report.courier?.summary?.approxTotal || 0,
    courierRatio: report.courier?.summary?.ratio || 0,
    courierReports: report.courier?.reports?.length || 0,
    shopDelivered: report.shop.delivered,
    shopCancelled: report.shop.refused,
    partial: report.partial,
    checkedAt: report.checkedAt,
  };
}

/** cache নেই — অর্ডারের snapshot থেকে আগের চেকের সারাংশ (কুরিয়ারভিত্তিক বিস্তারিত ছাড়া) */
function reportFromSnapshot(report, snap) {
  const total = snap.courierTotal || 0;
  const hasCourier = Boolean(total || snap.courierApprox || snap.courierReports);
  const courier = hasCourier
      ? {
          provider: getProviderKey(),
          providerName: PROVIDERS[getProviderKey()]?.name || getProviderKey(),
          summary: {
            total,
            success: snap.courierSuccess || 0,
            cancelled: snap.courierCancelled || 0,
            ratio: snap.courierRatio || ratioOf(snap.courierSuccess || 0, total),
            approxTotal: Math.max(total, snap.courierApprox || 0),
          },
          couriers: [],
          reports: [],
          verdict: null,
          fetchedAt: snap.checkedAt,
        }
      : null;
  const risk = computeRisk({ courier, shop: report.shop });
  if (snap.courierReports > 0) {
    risk.reasons.unshift(`মার্চেন্টরা এই নাম্বারে ${snap.courierReports}টি ফ্রড রিপোর্ট করেছিল`);
  }
  return {
    ...report,
    // level/score আগের চেকের মতোই (তখন BD Courier-এর মতামতসহ হিসাব হয়েছিল)
    risk: { ...risk, level: snap.level || risk.level, score: snap.score ?? risk.score },
    courier,
    courierStatus: { ...report.courierStatus, fromCache: true, fromSnapshot: true, code: null },
    partial: !hasCourier,
  };
}

/**
 * কুরিয়ার ডেটা সফলভাবে পাওয়া না গেলে (API key নেই / API ফেল / শুধু পুরনো
 * ডেটা) চেকটা গোনা হয় না — শপ যেটার জন্য টাকা দিয়েছে সেটা পায়নি।
 */
function courierCheckSucceeded(report) {
  return Boolean(report.courier) && !report.courierStatus.error;
}

/**
 * অর্ডারের কাস্টমার নাম্বার চেক করে রিপোর্ট ফেরত দেয় + অর্ডারে snapshot সেভ করে।
 *
 * Quota নিয়ম (Fraud Checker add-on, দেখুন fraudAddonService.js):
 *  - অর্ডারটা প্রথমবার চেক / "আবার চেক" (refresh) → ১টা চেক কাটা হয়
 *  - আগে চেক করা অর্ডারের রিপোর্ট আবার খোলা → ফ্রি, সেভ করা কুরিয়ার ডেটা
 *    দেখায় (API কল হয় না)
 *  - কুরিয়ার ডেটা না এলে কাটা চেক ফেরত যায়
 * add-on না থাকলে / লিমিট শেষ হলে fraudAddonService-এর 403 error throw হয়।
 *
 * একই অর্ডারের চেক একসাথে দুইবার এলে (React StrictMode-এ effect দুইবার চলে,
 * ডাবল-ক্লিক, অটো-চেক + ম্যানুয়াল) দুইটাই order.fraudCheck খালি দেখত আর
 * দুইবার quota কাটত — তাই চলমান চেকটার ফলাফলই দ্বিতীয়জনকে দেওয়া হয়।
 */
const orderChecksInFlight = new Map();

export function checkOrder(order, opts = {}) {
  const key = `${order?._id}:${opts.refresh ? "refresh" : "check"}`;
  const running = orderChecksInFlight.get(key);
  if (running) return running;
  const p = runOrderCheck(order, opts).finally(() => orderChecksInFlight.delete(key));
  orderChecksInFlight.set(key, p);
  return p;
}

async function runOrderCheck(order, opts = {}) {
  const phone = normalizeBdPhone(order?.billing?.phone);
  const prev = order?.fraudCheck;
  const alreadyChecked = Boolean(prev?.checkedAt);
  // আগের চেকে কুরিয়ার ডেটা আসেনি (API বন্ধ/ফেল — তখন চেক ফেরত দেওয়া হয়েছিল)
  // → আবার খুললে আসল চেক। কুরিয়ার ডেটা পেয়ে থাকলে আবার খোলা সবসময় ফ্রি,
  // cache মুছে গেলেও (লিমিট শেষ হলেও আগের রিপোর্ট দেখা যাবে)।
  const prevHadNoCourierData = alreadyChecked && prev.partial && isCourierCheckEnabled();
  const isNewCheck = Boolean(opts.refresh) || !alreadyChecked || prevHadNoCourierData;

  let quota = null;
  if (isNewCheck && phone) {
    quota = await consumeFraudQuota(order.shopId);
  }

  let report;
  try {
    report = await checkPhone(order?.billing?.phone, {
      refresh: Boolean(opts.refresh),
      cacheOnly: !isNewCheck,
      shopId: order.shopId,
      excludeOrderId: order._id,
    });
  } catch (err) {
    if (quota) await refundFraudQuota(order.shopId, quota.windowStart);
    throw err;
  }

  // আগে চেক করা, কিন্তু cache মুছে গেছে (৭ দিন পর) — অর্ডারে সেভ করা snapshot
  // থেকেই আগের ফলাফল দেখানো হয়; snapshot-টা বদলানো হয় না
  if (!isNewCheck && !report.courier) {
    return { report: reportFromSnapshot(report, prev), snapshot: prev, charged: false };
  }

  // "আবার চেক" চাপলেও cooldown-এর ভেতরে থাকলে নতুন ডেটা আসে না (cache-ই
  // ফেরত) — একই ডেটার জন্য দ্বিতীয়বার চেক কাটা হবে না
  const sameDataAgain = Boolean(opts.refresh) && alreadyChecked && report.courierStatus.fromCache;
  const charged = Boolean(quota) && courierCheckSucceeded(report) && !sameDataAgain;
  if (quota && !charged) await refundFraudQuota(order.shopId, quota.windowStart);

  const snapshot = snapshotFromReport(report);
  await Order.updateOne(
    { _id: order._id, shopId: order.shopId },
    { $set: { fraudCheck: snapshot } },
    { timestamps: false },
  );

  return { report, snapshot, charged };
}

/**
 * অর্ডার ছাড়া যেকোনো নাম্বার চেক (যেমন Create Order ফর্ম থেকে) — প্রতিবার
 * ১টা চেক কাটে, কুরিয়ার ডেটা না এলে ফেরত।
 */
export async function checkPhoneForShop(shopId, rawPhone, opts = {}) {
  if (!normalizeBdPhone(rawPhone)) {
    // quota কাটার আগেই invalid নাম্বার আটকানো
    return checkPhone(rawPhone);
  }
  const quota = await consumeFraudQuota(shopId);
  let report;
  try {
    report = await checkPhone(rawPhone, { refresh: Boolean(opts.refresh), shopId });
  } catch (err) {
    await refundFraudQuota(shopId, quota.windowStart);
    throw err;
  }
  const charged = courierCheckSucceeded(report);
  if (!charged) await refundFraudQuota(shopId, quota.windowStart);
  return { report, charged };
}

const SILENT_ADDON_CODES = new Set(["PLAN_NOT_INCLUDED", "ADDON_REQUIRED", "QUOTA_EXCEEDED"]);

/**
 * নতুন অর্ডার তৈরির পর ব্যাকগ্রাউন্ডে চেক — রেসপন্স আটকায় না, এরর হলে
 * শুধু লগ হয়। চুপচাপ কিছুই করে না যদি: শপ অটো-চেক চালু না করে থাকে
 * (ডিফল্ট বন্ধ — Shop.fraudCheckAutoCheck), অফলাইন সেল / বৈধ নাম্বার নেই,
 * Fraud Checker add-on নেই, বা লিমিট শেষ।
 */
export function scheduleOrderFraudCheck(order) {
  if (!isAutoCheckEnabled()) return;
  if (!order?._id || !order?.shopId) return;
  if (order.saleChannel && order.saleChannel !== "online") return;
  if (!normalizeBdPhone(order.billing?.phone)) return;

  setImmediate(async () => {
    try {
      const shop = await Shop.findById(order.shopId)
        .select("fraudCheckAutoCheck")
        .setOptions({ skipTenantScope: true })
        .lean();
      if (!shop?.fraudCheckAutoCheck) return;

      await checkOrder(order);
    } catch (err) {
      if (SILENT_ADDON_CODES.has(err?.code)) return;
      console.error("🛡️ Auto fraud check failed:", order._id?.toString(), err?.message);
    }
  });
}

export default {
  normalizeBdPhone,
  checkPhone,
  checkOrder,
  checkPhoneForShop,
  computeRisk,
  scheduleOrderFraudCheck,
  getFraudCheckStatus,
  isCourierCheckEnabled,
};
