/**
 * ✅ Migration: Fraud Checker প্যাকেজের চেক লিমিট মাসিক → দৈনিক
 *
 *   Basic            মাসে ৫০০   → প্রতিদিন ২০
 *   Pro              মাসে ২০০০  → প্রতিদিন ৭০
 *   Pro (বাৎসরিক)    মাসে ২০০০  → প্রতিদিন ৭০
 *   Business         আনলিমিটেড (period শুধু daily করা হয়, লিমিট বদলায় না)
 *
 * শুধু সেই প্যাকেজই বদলায় যেটা এখনো seed-এর আসল মানে আছে — super-admin
 * হাতে এডিট করে থাকলে সেটা ছোঁয়া হয় না।
 *
 * যেসব শপে এই প্যাকেজ ইতিমধ্যে চালু আছে, তাদের snapshot-ও একই নিয়মে
 * দৈনিক করে দেওয়া হয় (নইলে রিনিউ পর্যন্ত পুরনো মাসিক লিমিটে চলত)।
 *
 * চালানোর নিয়ম (backend/ ফোল্ডার থেকে):
 *   node migrations/setFraudPackagesDailyLimit.js
 *
 * ⚠️ নিরাপদে বারবার চালানো যায় (idempotent)।
 */

import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../src/lib/db.js";
import FraudCheckPackage from "../src/models/FraudCheckPackage.js";
import Shop from "../src/models/Shop.js";

dotenv.config();

const CHANGES = [
  { name: "Basic", from: { checkLimit: 500, limitPeriod: "monthly" }, to: { checkLimit: 20, limitPeriod: "daily" } },
  { name: "Pro", from: { checkLimit: 2000, limitPeriod: "monthly" }, to: { checkLimit: 70, limitPeriod: "daily" } },
  {
    name: "Pro (বাৎসরিক)",
    from: { checkLimit: 2000, limitPeriod: "monthly" },
    to: { checkLimit: 70, limitPeriod: "daily" },
  },
  { name: "Business", from: { checkLimit: 0, limitPeriod: "monthly" }, to: { checkLimit: 0, limitPeriod: "daily" } },
];

const DESCRIPTIONS = {
  Basic: "ছোট শপের জন্য — প্রতিদিন ২০টি অর্ডার চেক",
  Pro: "বাড়ন্ত শপের জন্য — প্রতিদিন ৭০টি অর্ডার চেক",
  "Pro (বাৎসরিক)": "Pro প্যাকেজ এক বছরের জন্য — প্রতিদিন ৭০টি চেক, ২ মাসের দাম সাশ্রয়",
};

const SHOP_OPTS = { skipTenantScope: true };

async function run() {
  await connectDB();
  console.log("========== FRAUD PACKAGES → DAILY LIMIT ==========");

  for (const c of CHANGES) {
    const pkg = await FraudCheckPackage.findOne({ name: c.name, ...c.from });
    if (!pkg) {
      console.log(`  ⏭️  ${c.name}: আগেই বদলানো / হাতে এডিট করা — ছোঁয়া হয়নি`);
      continue;
    }

    pkg.checkLimit = c.to.checkLimit;
    pkg.limitPeriod = c.to.limitPeriod;
    if (DESCRIPTIONS[c.name]) pkg.description = DESCRIPTIONS[c.name];
    await pkg.save();

    // চালু থাকা শপের snapshot — usage রিসেট (নতুন দৈনিক উইন্ডো থেকে গোনা শুরু)
    const shopRes = await Shop.updateMany(
      { "fraudCheckAddon.packageId": pkg._id, "fraudCheckAddon.limitPeriod": c.from.limitPeriod },
      {
        $set: {
          "fraudCheckAddon.checkLimit": c.to.checkLimit,
          "fraudCheckAddon.limitPeriod": c.to.limitPeriod,
          "fraudCheckAddon.usage.windowStart": null,
          "fraudCheckAddon.usage.count": 0,
        },
      },
    ).setOptions(SHOP_OPTS);

    console.log(
      `  ✅ ${c.name}: ${c.to.checkLimit ? `প্রতিদিন ${c.to.checkLimit}টি` : "আনলিমিটেড (daily)"} · শপ আপডেট: ${shopRes.modifiedCount}`,
    );
  }

  const all = await FraudCheckPackage.find().sort({ order: 1 }).lean();
  console.log("\nবর্তমান প্যাকেজ:");
  for (const p of all) {
    console.log(`  - ${p.name}: ${p.checkLimit ? `${p.checkLimit}/${p.limitPeriod}` : `unlimited/${p.limitPeriod}`}`);
  }
}

run()
  .catch((err) => {
    console.error("❌ Migration failed:", err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
