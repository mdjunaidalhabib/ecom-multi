/**
 * ✅ Migration: থিমের key/baseLayout নাম বদল
 *
 *   classic → opencart   (সুপার অ্যাডমিনে "OpenCart")
 *   terra   → shopstart  (সুপার অ্যাডমিনে "ShopStart")
 *   firstcart অপরিবর্তিত
 *
 * যা আপডেট হয়:
 *   - Theme.key          (শুধু সিস্টেম থিম, যেগুলোর key পুরনো নামে আছে)
 *   - Theme.baseLayout   (সব থিম — কাস্টম প্রিসেটসহ)
 *   - Plan.theme
 *   - Shop.branding.theme
 *
 * Theme.key মডেলে immutable, তাই native collection দিয়ে আপডেট করা হয়।
 *
 * চালানোর নিয়ম (backend/ ফোল্ডার থেকে):
 *   node migrations/renameThemeKeys.js
 *
 * প্রোডাকশন DB এর বিপরীতে (repo root থেকে):
 *   npm run with-tunnel -- node migrations/renameThemeKeys.js
 *
 * ⚠️ নিরাপদে বারবার চালানো যায় (idempotent)। ফ্রন্টএন্ড পুরনো নামও চেনে
 * (frontend/lib/themeKeys.js), তাই ডিপ্লয় আর migration যেকোনো ক্রমে হতে পারে।
 */

import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../src/lib/db.js";
import Theme from "../src/models/Theme.js";
import Plan from "../src/models/Plan.js";
import Shop from "../src/models/Shop.js";

dotenv.config();

const RENAMES = { classic: "opencart", terra: "shopstart" };

async function run() {
  await connectDB();

  console.log("========== RENAME THEME KEYS ==========");

  for (const [oldKey, newKey] of Object.entries(RENAMES)) {
    // নতুন key আগে থেকেই থাকলে (যেমন আংশিক রান) key বদলাতে গেলে duplicate হবে — স্কিপ
    const clash = await Theme.collection.findOne({ key: newKey });
    const oldDoc = await Theme.collection.findOne({ key: oldKey });
    if (oldDoc && !clash) {
      await Theme.collection.updateOne({ _id: oldDoc._id }, { $set: { key: newKey } });
      console.log(`✅ Theme.key "${oldKey}" → "${newKey}"`);
    } else if (oldDoc && clash) {
      console.log(`🟡 Theme "${newKey}" আগে থেকেই আছে — "${oldKey}" key স্কিপ, হাতে দেখুন।`);
    }

    const l = await Theme.collection.updateMany(
      { baseLayout: oldKey },
      { $set: { baseLayout: newKey } },
    );
    if (l.modifiedCount) console.log(`✅ Theme.baseLayout "${oldKey}" → "${newKey}": ${l.modifiedCount}টি`);

    const p = await Plan.collection.updateMany({ theme: oldKey }, { $set: { theme: newKey } });
    if (p.modifiedCount) console.log(`✅ Plan.theme "${oldKey}" → "${newKey}": ${p.modifiedCount}টি`);

    const s = await Shop.collection.updateMany(
      { "branding.theme": oldKey },
      { $set: { "branding.theme": newKey } },
    );
    if (s.modifiedCount) console.log(`✅ Shop.branding.theme "${oldKey}" → "${newKey}": ${s.modifiedCount}টি`);
  }

  console.log("========== DONE ✅ ==========");
  await mongoose.disconnect();
  process.exit(0);
}

run().catch(async (err) => {
  console.error("❌ Migration ব্যর্থ হয়েছে:", err);
  await mongoose.disconnect();
  process.exit(1);
});
