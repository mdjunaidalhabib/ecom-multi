import mongoose from "mongoose";

/**
 * ✅ FraudCheckCache — কুরিয়ার ডেলিভারি হিস্ট্রির (fraud check) cache
 *
 * কুরিয়ার-এগ্রিগেটর API থেকে আসা ডেটা একটা ফোন নাম্বারের — কোনো
 * নির্দিষ্ট শপের না। তাই এটা ইচ্ছাকৃতভাবে platform-wide (tenantPlugin
 * ছাড়া): একই কাস্টমার দুই শপে অর্ডার করলে API একবারই কল হয়, quota বাঁচে।
 *
 * ⚠️ এখানে শুধু কুরিয়ারের aggregate সংখ্যা থাকে (total/success/cancel) —
 * কোনো শপের অর্ডার/কাস্টমারের নাম-ঠিকানা এখানে রাখা হয় না, তাই এক শপের
 * ডেটা অন্য শপে লিক হয় না। শপের নিজস্ব হিস্ট্রি সবসময় live query হয়
 * (দেখুন services/fraudCheckService.js → getShopHistory)।
 */
const courierRowSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    name: { type: String, default: "" },
    logo: { type: String, default: "" },
    total: { type: Number, default: 0 },
    success: { type: Number, default: 0 },
    cancelled: { type: Number, default: 0 },
    ratio: { type: Number, default: 0 },
    // কিছু কুরিয়ার (যেমন SteadFast) সঠিক সংখ্যা না দিয়ে শুধু সফলতার হার +
    // আনুমানিক পার্সেল রেঞ্জ ("3", "11-20") দেয় — তখন total/success/cancelled 0,
    // ratio = কুরিয়ারের দেওয়া হার, approx = রেঞ্জ থেকে আনুমানিক পার্সেল সংখ্যা
    rateOnly: { type: Boolean, default: false },
    parcelRange: { type: String, default: "" },
    approx: { type: Number, default: 0 },
  },
  { _id: false },
);

const fraudCheckCacheSchema = new mongoose.Schema(
  {
    // normalized: 01XXXXXXXXX
    phone: { type: String, required: true, unique: true },
    provider: { type: String, required: true },
    // parser version — এর চেয়ে পুরনো এন্ট্রি "নেই" ধরা হয় (আবার API থেকে আনা হয়)।
    // দেখুন services/fraudCheckService.js → CACHE_VERSION
    v: { type: Number, default: 1 },

    summary: {
      total: { type: Number, default: 0 },
      success: { type: Number, default: 0 },
      cancelled: { type: Number, default: 0 },
      // সঠিক সংখ্যা + rate-only কুরিয়ারের আনুমানিক পার্সেল মিলিয়ে ওজনসহ হার
      ratio: { type: Number, default: 0 },
      // total + rate-only কুরিয়ারের আনুমানিক পার্সেল
      approxTotal: { type: Number, default: 0 },
    },
    couriers: { type: [courierRowSchema], default: [] },

    // BD Courier-এ মার্চেন্টদের দেওয়া ফ্রড রিপোর্ট (নাম্বার-ভিত্তিক, platform-wide)
    reports: {
      type: [
        new mongoose.Schema(
          {
            id: { type: String, default: "" },
            name: { type: String, default: "" },
            details: { type: String, default: "" },
            createdAt: { type: Date, default: null },
            courierName: { type: String, default: "" },
            courierLogo: { type: String, default: "" },
          },
          { _id: false },
        ),
      ],
      default: [],
    },

    // BD Courier-এর নিজের মতামত — level: low|medium|high (rawLevel: তাদের শব্দ, যেমন "safe")
    verdict: {
      level: { type: String, default: null },
      rawLevel: { type: String, default: "" },
      label: { type: String, default: "" },
      action: { type: String, default: "" },
      color: { type: String, default: "" },
      reasons: { type: [String], default: [] },
    },

    fetchedAt: { type: Date, required: true },
    // MongoDB TTL — পুরনো এন্ট্রি নিজে থেকেই মুছে যায় (freshness আলাদা,
    // সেটা service-এ FRAUD_CHECK_CACHE_HOURS দিয়ে ঠিক হয়)
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

fraudCheckCacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const FraudCheckCache =
  mongoose.models.FraudCheckCache ||
  mongoose.model("FraudCheckCache", fraudCheckCacheSchema);

export default FraudCheckCache;
