/**
 * ✅ Migration: DB-তে থাকা পুরনো R2 ছবির URL (`https://pub-<hash>.r2.dev/...`)
 *    → নতুন CDN custom domain (R2_PUBLIC_URL, যেমন https://ecms-img.hikmahit.com)
 *
 * কেন: `pub-…r2.dev` ঠিকানা Cloudflare-এর rate-limited development URL — ভিড়ে
 * কিছু ছবি আটকে যায়, আর কোনো CDN cache নেই। নতুন upload এখন R2_PUBLIC_URL
 * (custom domain) দিয়ে হয়, কিন্তু পুরনো সব product/category/slider/logo/...
 * ছবির URL DB-তে এখনো r2.dev-এরই। এই স্ক্রিপ্ট সেগুলো একবারে বদলে দেয় —
 * ফলে admin panel, storefront, invoice — সব জায়গায় ছবি CDN থেকে আসে, এবং
 * এরপর R2 bucket-এর "Public Development URL" নিরাপদে Disable করা যায়।
 *
 * কী করে: প্রতিটা collection-এর প্রতিটা document-এর ভেতরের সব string (nested
 * object/array সহ) দেখে, r2.dev origin থাকলে শুধু সেই অংশটা নতুন origin
 * দিয়ে বদলায়। ফাইলের path/key অপরিবর্তিত — শুধু domain বদলায়, তাই R2-তে
 * কিছু কপি/মুভ করতে হয় না।
 *
 * চালানোর নিয়ম (backend/ ফোল্ডার থেকে, R2_PUBLIC_URL নতুন domain-এ সেট থাকতে হবে):
 *   node migrations/rewriteR2PublicUrl.js            ← শুধু দেখাবে (dry-run), কিছু লিখবে না
 *   node migrations/rewriteR2PublicUrl.js --apply    ← সত্যিই DB আপডেট করবে
 *
 * ⚠️ চালানোর আগে DB-র backup নিন। স্ক্রিপ্টটা idempotent — বারবার চালালে
 *    দ্বিতীয়বার আর কিছু বদলানোর থাকে না।
 */

import dotenv from "dotenv";
import mongoose from "mongoose";

dotenv.config();

const APPLY = process.argv.includes("--apply");
const R2_DEV_ORIGIN_RE = /https?:\/\/pub-[a-z0-9]+\.r2\.dev(?=\/)/gi;
const NEW_ORIGIN = (process.env.R2_PUBLIC_URL || "").trim().replace(/\/+$/, "");
const BATCH_SIZE = 500;

const isTraversable = (v) =>
  v !== null &&
  typeof v === "object" &&
  !v._bsontype && // ObjectId, Decimal128, Long, ...
  !(v instanceof Date) &&
  !(v instanceof RegExp) &&
  !Buffer.isBuffer(v);

// value-র ভেতরের সব string-এ r2.dev origin বদলায়। { value, changed } ফেরত দেয়।
const rewrite = (value) => {
  if (typeof value === "string") {
    R2_DEV_ORIGIN_RE.lastIndex = 0;
    if (!R2_DEV_ORIGIN_RE.test(value)) return { value, changed: false };
    R2_DEV_ORIGIN_RE.lastIndex = 0;
    return { value: value.replace(R2_DEV_ORIGIN_RE, NEW_ORIGIN), changed: true };
  }
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((item) => {
      const r = rewrite(item);
      if (r.changed) changed = true;
      return r.value;
    });
    return { value: changed ? out : value, changed };
  }
  if (isTraversable(value)) {
    let changed = false;
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const r = rewrite(v);
      if (r.changed) changed = true;
      out[k] = r.value;
    }
    return { value: changed ? out : value, changed };
  }
  return { value, changed: false };
};

const run = async () => {
  if (!NEW_ORIGIN || /\.r2\.dev$/i.test(NEW_ORIGIN) || !/^https:\/\//i.test(NEW_ORIGIN)) {
    console.error(
      `❌ R2_PUBLIC_URL নতুন CDN domain-এ সেট করা নেই (এখন: "${NEW_ORIGIN || "খালি"}").\n` +
        "   .env-এ R2_PUBLIC_URL=https://<your-cdn-domain> দিয়ে আবার চালান।"
    );
    process.exit(1);
  }

  try {
    await mongoose.connect(process.env.MONGO_URI, { dbName: process.env.DB_NAME });
    const db = mongoose.connection.db;
    console.log(`✅ DB connected (${db.databaseName})`);
    console.log(`ℹ️ r2.dev → ${NEW_ORIGIN}   [${APPLY ? "APPLY — DB আপডেট হবে" : "DRY-RUN — কিছু লেখা হবে না"}]\n`);

    const collections = (await db.listCollections({}, { nameOnly: true }).toArray())
      .map((c) => c.name)
      .filter((name) => !name.startsWith("system."))
      .sort();

    let totalDocs = 0;
    let totalFields = 0;

    for (const name of collections) {
      const coll = db.collection(name);
      const cursor = coll.find({});
      let ops = [];
      let docCount = 0;
      let sample = null;

      for await (const doc of cursor) {
        const $set = {};
        for (const [field, val] of Object.entries(doc)) {
          if (field === "_id") continue;
          const r = rewrite(val);
          if (r.changed) $set[field] = r.value;
        }
        const fields = Object.keys($set);
        if (!fields.length) continue;

        docCount += 1;
        totalFields += fields.length;
        if (!sample) sample = { _id: doc._id, fields };
        ops.push({ updateOne: { filter: { _id: doc._id }, update: { $set } } });

        if (APPLY && ops.length >= BATCH_SIZE) {
          // eslint-disable-next-line no-await-in-loop
          await coll.bulkWrite(ops, { ordered: false });
          ops = [];
        }
      }

      if (APPLY && ops.length) await coll.bulkWrite(ops, { ordered: false });

      if (docCount) {
        totalDocs += docCount;
        console.log(
          `  • ${name}: ${docCount}টা document  (যেমন _id ${sample._id} → ${sample.fields.join(", ")})`
        );
      }
    }

    console.log(
      `\n${APPLY ? "✅ আপডেট হয়েছে" : "🔎 আপডেট হবে"}: মোট ${totalDocs}টা document, ${totalFields}টা field।`
    );
    if (!APPLY && totalDocs) {
      console.log("   সত্যিই বদলাতে: node migrations/rewriteR2PublicUrl.js --apply");
    }
  } catch (err) {
    console.error("❌ Migration failed:", err);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

run();
