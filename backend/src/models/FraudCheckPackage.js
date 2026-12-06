import mongoose from "mongoose";

/**
 * 🛡️ FraudCheckPackage — Courier Fraud Checker add-on প্যাকেজ ক্যাটালগ
 *
 * মূল subscription Plan (Starter/Business...) থেকে সম্পূর্ণ আলাদা — যেকোনো
 * plan-এর শপ এই add-on আলাদাভাবে নিতে পারে। Super-admin প্যাকেজ তৈরি/এডিট
 * করে এবং শপে assign করে (Shop.fraudCheckAddon-এ snapshot হয়)।
 * Platform-wide, তাই tenantPlugin নেই (Plan.js-এর মতোই)।
 */
const fraudCheckPackageSchema = new mongoose.Schema(
  {
    // unique — seed একাধিকবার/একসাথে চললেও ডুপ্লিকেট হবে না
    name: { type: String, required: true, trim: true, maxlength: 80, unique: true },
    description: { type: String, trim: true, maxlength: 300, default: "" },

    price: { type: Number, default: 0, min: 0 },
    originalPrice: { type: Number, default: 0, min: 0 },
    // প্যাকেজের মেয়াদ (দিনে): ৩০ = মাসিক, ৩৬৫ = বাৎসরিক, অথবা custom
    billingDays: { type: Number, default: 30, min: 1 },

    // কতগুলো চেক করা যাবে — 0 = আনলিমিটেড
    checkLimit: { type: Number, default: 500, min: 0 },
    // লিমিট কবে রিসেট হবে: daily = প্রতিদিন রাত ১২টায় (বাংলাদেশ সময়),
    // monthly/yearly = শপে প্যাকেজ চালুর তারিখ থেকে প্রতি মাসে/বছরে
    limitPeriod: { type: String, enum: ["daily", "monthly", "yearly"], default: "monthly" },

    // false = শপ-admin-এর প্যাকেজ লিস্টে দেখাবে না (super-admin সবসময় দেখে)
    isVisible: { type: Boolean, default: true },
    isPopular: { type: Boolean, default: false },
    order: { type: Number, default: 0 },

    // ✅ ফ্রি প্যাকেজ — যেসব মূল Plan-এ "fraudChecker" টিক দেওয়া, সেই প্ল্যানের
    // শপ (সরাসরি কোনো পেইড প্যাকেজ চালু না থাকলে) এটা ডিফল্ট পায়, মেয়াদ ছাড়া।
    // প্ল্যানে টিক না থাকলে Fraud Checker-ই নেই (দেখুন
    // fraudAddonService.resolveAddon)। একসাথে একটাই ফ্রি প্যাকেজ।
    isDefault: { type: Boolean, default: false },
  },
  { timestamps: true },
);

fraudCheckPackageSchema.index({ order: 1, createdAt: 1 });

const FraudCheckPackage =
  mongoose.models.FraudCheckPackage ||
  mongoose.model("FraudCheckPackage", fraudCheckPackageSchema);

export default FraudCheckPackage;

/* ======================================================
   🌱 SEED DATA
   Plan.js-এর SEED_PLANS-এর মতোই — collection খালি থাকলে প্রথমবার এই
   প্যাকেজগুলো দিয়ে seed হয় (ensureFraudPackagesSeeded)। সব লিমিট দৈনিক,
   বাংলাদেশ সময় রাত ১২টায় রিসেট। Free = ফ্রি প্যাকেজ (isDefault) — যে
   প্ল্যানে "fraudChecker" চালু, সেই শপগুলো পায়।
   পরে super-admin দাম/লিমিট এডিট করলে সেটাই থাকে — seed আর চলে না।
====================================================== */
export const SEED_FRAUD_PACKAGES = [
  {
    name: "Free",
    description: "ফ্রি — প্রতিদিন ২টি অর্ডার চেক",
    price: 0,
    originalPrice: 0,
    billingDays: 365,
    checkLimit: 2,
    limitPeriod: "daily",
    isDefault: true,
    order: 0,
  },
  {
    name: "Basic",
    description: "ছোট শপের জন্য — প্রতিদিন ২০টি অর্ডার চেক",
    price: 299,
    billingDays: 30,
    checkLimit: 20,
    limitPeriod: "daily",
    order: 1,
  },
  {
    name: "Pro",
    description: "বাড়ন্ত শপের জন্য — প্রতিদিন ৭০টি অর্ডার চেক",
    price: 599,
    billingDays: 30,
    checkLimit: 70,
    limitPeriod: "daily",
    isPopular: true,
    order: 2,
  },
  {
    name: "Business",
    description: "বড় শপের জন্য — যত খুশি চেক",
    price: 999,
    billingDays: 30,
    checkLimit: 0, // আনলিমিটেড
    limitPeriod: "daily",
    order: 3,
  },
  {
    name: "Pro (বাৎসরিক)",
    description: "Pro প্যাকেজ এক বছরের জন্য — প্রতিদিন ৭০টি চেক, ২ মাসের দাম সাশ্রয়",
    price: 5999,
    originalPrice: 7188,
    billingDays: 365,
    checkLimit: 70,
    limitPeriod: "daily",
    order: 4,
  },
];

let seedChecked = false;

/** collection খালি থাকলে seed করে (প্রতি প্রসেসে একবারই DB চেক হয়) */
export async function ensureFraudPackagesSeeded() {
  if (seedChecked) return;
  const count = await FraudCheckPackage.estimatedDocumentCount();
  if (count === 0) {
    try {
      await FraudCheckPackage.insertMany(SEED_FRAUD_PACKAGES, { ordered: true });
    } catch (err) {
      // একাধিক প্রসেস একসাথে seed করলে duplicate হতে পারে — অন্যটা জিতেছে, সমস্যা নেই
      if (err?.code !== 11000) throw err;
    }
  }
  seedChecked = true;
}
