/**
 * ✅ Migration: প্ল্যানে "fraudChecker" ফিচার যোগ
 *
 * Plan.features.fraudChecker = এই প্ল্যানের শপ Courier Fraud Checker পাবে কিনা
 * (টিক থাকলে ডিফল্ট ফ্রি প্যাকেজ চালু, লিমিট শেষে আপগ্রেড; না থাকলে কিছুই না)।
 *
 * প্রতিটা প্ল্যানে, যেখানে features.fraudChecker এখনো সেট হয়নি:
 *   1. আগের "fraudCheckFree" ফিল্ড থাকলে সেটার মানই নেওয়া হয়
 *   2. নাহলে SEED_PLANS-এর মান (Plan.js) — Starter: বন্ধ, বাকি সব: চালু
 *   3. seed-এ নেই এমন (super-admin-এর বানানো) প্ল্যান: বন্ধ
 * তারপর পুরনো "fraudCheckFree" ফিল্ড মুছে ফেলা হয়।
 *
 * super-admin আগেই টিক দিয়ে/তুলে থাকলে (fraudChecker সেট আছে) সেটা ছোঁয়া হয় না।
 *
 * চালানোর নিয়ম (backend/ ফোল্ডার থেকে):
 *   node migrations/addPlanFraudCheckerFeature.js
 *
 * ⚠️ নিরাপদে বারবার চালানো যায় (idempotent)।
 */

import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../src/lib/db.js";
import Plan, { SEED_PLANS } from "../src/models/Plan.js";

dotenv.config();

async function run() {
  await connectDB();
  console.log("========== PLAN → fraudChecker FEATURE ==========");

  const seedValue = new Map(SEED_PLANS.map((p) => [p.key, Boolean(p.features?.fraudChecker)]));
  // lean — schema থেকে বাদ পড়া পুরনো fraudCheckFree ফিল্ডও দেখা যায়
  const plans = await Plan.find().sort({ order: 1 }).lean();

  for (const plan of plans) {
    const f = plan.features || {};
    const legacy = f.fraudCheckFree;

    if (typeof f.fraudChecker === "boolean") {
      console.log(`  ⏭️  ${plan.key}: আগেই সেট (${f.fraudChecker ? "চালু" : "বন্ধ"}) — ছোঁয়া হয়নি`);
    } else {
      const value =
        typeof legacy === "boolean" ? legacy : seedValue.has(plan.key) ? seedValue.get(plan.key) : false;
      await Plan.updateOne({ _id: plan._id }, { $set: { "features.fraudChecker": value } });
      const why = typeof legacy === "boolean" ? "আগের fraudCheckFree থেকে" : seedValue.has(plan.key) ? "seed থেকে" : "নতুন প্ল্যান — ডিফল্ট";
      console.log(`  ✅ ${plan.key}: Fraud Checker ${value ? "চালু" : "বন্ধ"} (${why})`);
    }

    if (legacy !== undefined) {
      await Plan.updateOne({ _id: plan._id }, { $unset: { "features.fraudCheckFree": "" } });
    }
  }

  const all = await Plan.find().sort({ order: 1 }).lean();
  console.log("\nবর্তমান অবস্থা:");
  for (const p of all) console.log(`  - ${p.key}: fraudChecker = ${Boolean(p.features?.fraudChecker)}`);
}

run()
  .catch((err) => {
    console.error("❌ Migration failed:", err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
