/**
 * ✅ Migration: Courier Fraud Checker add-on-এর seed প্যাকেজ
 *
 * প্যাকেজের তালিকা একটাই জায়গায়: src/models/FraudCheckPackage.js →
 * SEED_FRAUD_PACKAGES (Plan.js-এর SEED_PLANS-এর মতো)। নতুন/খালি DB-তে app
 * নিজেই প্রথমবার seed করে (ensureFraudPackagesSeeded) — এই স্ক্রিপ্ট লাগে
 * চলমান DB-তে, যেখানে কিছু প্যাকেজ আগে থেকেই আছে:
 *
 *   1. SEED-এর যে প্যাকেজ নামে মিলিয়ে নেই, শুধু সেটাই তৈরি করে ($setOnInsert)
 *      — super-admin এডিট করে থাকলে দাম/লিমিট বদলায় না
 *   2. কোনো ফ্রি (isDefault) প্যাকেজ না থাকলে "Free"-কে ফ্রি প্যাকেজ করে —
 *      যে প্ল্যানে "fraudChecker" টিক দেওয়া, সেই শপগুলো এটা পায়
 *   3. name-এর unique index তৈরি করে
 *
 *   Free ✦ফ্রি        ফ্রি            প্রতিদিন ২টি চেক (প্ল্যানভিত্তিক)
 *   Basic             ৳২৯৯/মাস        প্রতিদিন ২০টি চেক
 *   Pro ⭐            ৳৫৯৯/মাস        প্রতিদিন ৭০টি চেক
 *   Business          ৳৯৯৯/মাস        আনলিমিটেড চেক
 *   Pro (বাৎসরিক)     ৳৫৯৯৯/বছর       প্রতিদিন ৭০টি চেক    (আগের দাম ৳৭১৮৮)
 *
 * চালানোর নিয়ম (backend/ ফোল্ডার থেকে):
 *   node migrations/seedFraudCheckPackages.js
 *
 * প্রোডাকশন DB এর বিপরীতে (repo root থেকে):
 *   npm run with-tunnel -- node migrations/seedFraudCheckPackages.js
 *
 * ⚠️ নিরাপদে বারবার চালানো যায় (idempotent)।
 */

import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../src/lib/db.js";
import FraudCheckPackage, { SEED_FRAUD_PACKAGES } from "../src/models/FraudCheckPackage.js";

dotenv.config();

async function run() {
  await connectDB();
  console.log("========== SEED FRAUD CHECK PACKAGES ==========");

  for (const pkg of SEED_FRAUD_PACKAGES) {
    // ডিফল্ট ফ্ল্যাগ এখানে বসানো হয় না — নিচে আলাদাভাবে (একটাই ডিফল্ট রাখতে)
    const { isDefault, ...fields } = pkg;
    const res = await FraudCheckPackage.updateOne(
      { name: pkg.name },
      { $setOnInsert: { isVisible: true, isPopular: false, originalPrice: 0, isDefault: false, ...fields } },
      { upsert: true },
    );
    console.log(res.upsertedCount ? `  ✅ তৈরি হয়েছে: ${pkg.name}` : `  ⏭️  আগে থেকেই আছে: ${pkg.name}`);
  }

  const existingDefault = await FraudCheckPackage.findOne({ isDefault: true }).lean();
  if (existingDefault) {
    console.log(`  ⏭️  ডিফল্ট প্যাকেজ আগে থেকেই আছে: ${existingDefault.name}`);
  } else {
    const seedDefault = SEED_FRAUD_PACKAGES.find((p) => p.isDefault);
    const res = await FraudCheckPackage.updateOne({ name: seedDefault.name }, { isDefault: true });
    console.log(
      res.modifiedCount
        ? `  ✅ ফ্রি প্যাকেজ করা হয়েছে: ${seedDefault.name} (প্ল্যানে "Fraud Checker ফ্রি" টিক দিলে সেই শপগুলো পাবে)`
        : `  ⚠️  "${seedDefault.name}" পাওয়া যায়নি — ডিফল্ট সেট হয়নি`,
    );
  }

  await FraudCheckPackage.createIndexes();

  const all = await FraudCheckPackage.find().sort({ order: 1 }).lean();
  console.log("\nবর্তমান প্যাকেজ:");
  for (const p of all) {
    const limit = p.checkLimit ? `${p.checkLimit}/${p.limitPeriod}` : `unlimited/${p.limitPeriod}`;
    console.log(`  - ${p.name}: ৳${p.price} · ${limit}${p.isDefault ? " · ✦ডিফল্ট" : ""}`);
  }
}

run()
  .catch((err) => {
    console.error("❌ Migration failed:", err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
