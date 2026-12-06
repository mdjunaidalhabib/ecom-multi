import express from "express";
import mongoose from "mongoose";
import FraudCheckPackage, { ensureFraudPackagesSeeded } from "../../models/FraudCheckPackage.js";
import Shop from "../../models/Shop.js";
import Plan from "../../models/Plan.js";
import { protect, superAdminOnly } from "../../middlewares/adminAuthMiddleware.js";
import { getFraudCheckStatus } from "../../services/fraudCheckService.js";
import {
  assignPackage,
  invalidateDefaultPackageCache,
  removePackage,
  renewPackage,
  resetUsage,
  resolveAddon,
  summarizeAddon,
} from "../../services/fraudAddonService.js";

/**
 * 🛡️ Fraud Checker Add-on — super-admin routes
 * Mount: /admin/fraud-check-packages (global requireShopContext-এর আগে —
 * /plans-এর মতোই platform-wide, কোনো "active shop" লাগে না)
 *
 *  GET    /meta                     → API কনফিগার আছে কিনা
 *  GET    /                         → সব প্যাকেজ (প্রতিটায় কয়টা শপ চালু; ফ্রি
 *                                     প্যাকেজে = "fraudChecker" প্ল্যানের শপ, পেইড ছাড়া)
 *                                     (সব শপভিত্তিক action শুধু fraudChecker প্ল্যানের শপে)
 *  POST   /                         → প্যাকেজ তৈরি
 *  PATCH  /:id                      → প্যাকেজ এডিট (চলমান সাবস্ক্রিপশন বদলায় না)
 *  DELETE /:id                      → প্যাকেজ ডিলিট (চালু শপ থাকলে ব্লক)
 *  GET    /shops                    → সব শপের add-on অবস্থা
 *  PUT    /shops/:shopId            → শপে প্যাকেজ চালু/পরিবর্তন { packageId, startDate?, days? }
 *  POST   /shops/:shopId/renew      → মেয়াদ বাড়ানো { days? }
 *  POST   /shops/:shopId/reset-usage → বর্তমান উইন্ডোর (আজ/এই মাস/এই বছর) ব্যবহৃত
 *                                     চেক ০ করা (পেইড ও ফ্রি দুটোতেই; প্যাকেজ/মেয়াদ অক্ষত)
 *  DELETE /shops/:shopId            → শপ থেকে add-on বাতিল
 */
const router = express.Router();
router.use(protect, superAdminOnly);

const sendError = (res, err, fallback) => {
  if (err?.code === 11000) {
    return res.status(409).json({ message: "এই নামে একটা প্যাকেজ আগে থেকেই আছে", code: "DUPLICATE_NAME" });
  }
  return res.status(err?.statusCode && err.statusCode < 500 ? err.statusCode : 500).json({
    message: err?.message || fallback,
    code: err?.code || null,
  });
};

const validId = (id) => mongoose.isValidObjectId(id);

function parsePackageInput(body = {}, { partial = false } = {}) {
  const out = {};
  const errors = [];

  if (!partial || body.name !== undefined) {
    const name = String(body.name || "").trim();
    if (!name) errors.push("প্যাকেজের নাম দিন");
    out.name = name.slice(0, 80);
  }
  if (body.description !== undefined) out.description = String(body.description || "").trim().slice(0, 300);

  const num = (key, { min = 0, int = true } = {}) => {
    if (body[key] === undefined) return;
    const n = Number(body[key]);
    if (!Number.isFinite(n) || n < min) {
      errors.push(`${key} সঠিক নয়`);
      return;
    }
    out[key] = int ? Math.round(n) : n;
  };
  num("price");
  num("originalPrice");
  num("billingDays", { min: 1 });
  num("checkLimit");
  num("order");

  if (body.limitPeriod !== undefined) {
    if (!["daily", "monthly", "yearly"].includes(body.limitPeriod)) {
      errors.push("limitPeriod daily/monthly/yearly হতে হবে");
    }
    else out.limitPeriod = body.limitPeriod;
  }
  if (body.isVisible !== undefined) out.isVisible = Boolean(body.isVisible);
  if (body.isPopular !== undefined) out.isPopular = Boolean(body.isPopular);
  if (body.isDefault !== undefined) out.isDefault = Boolean(body.isDefault);

  return { data: out, errors };
}

// একটাই ডিফল্ট — এটা ডিফল্ট হলে বাকিগুলো থেকে সরানো; যেকোনো এডিটে cache
// মুছে দেওয়া হয় যাতে ফ্রি লিমিট বদলালে সাথে সাথে সব শপে কার্যকর হয়
async function keepSingleDefault(pkg) {
  if (pkg?.isDefault) {
    await FraudCheckPackage.updateMany({ _id: { $ne: pkg._id }, isDefault: true }, { isDefault: false });
  }
  invalidateDefaultPackageCache();
}

router.get("/meta", (req, res) => {
  res.json(getFraudCheckStatus());
});

router.get("/", async (req, res) => {
  try {
    await ensureFraudPackagesSeeded();
    const now = new Date();
    const [packages, activeCounts, freePlanKeys] = await Promise.all([
      FraudCheckPackage.find().sort({ order: 1, createdAt: 1 }).lean(),
      Shop.aggregate([
        {
          $match: {
            "fraudCheckAddon.packageId": { $ne: null },
            "fraudCheckAddon.expiresAt": { $gt: new Date() },
          },
        },
        { $group: { _id: "$fraudCheckAddon.packageId", count: { $sum: 1 } } },
      ]).option({ skipTenantScope: true }),
      Plan.distinct("key", { "features.fraudChecker": true }),
    ]);
    const countMap = new Map(activeCounts.map((c) => [String(c._id), c.count]));

    // প্ল্যানের মাধ্যমে ফ্রি পাচ্ছে = ফ্রি-প্ল্যানে আছে এবং কোনো চালু সরাসরি প্যাকেজ নেই
    const viaPlan = freePlanKeys.length
      ? await Shop.countDocuments({
          plan: { $in: freePlanKeys },
          $nor: [{ "fraudCheckAddon.packageId": { $ne: null }, "fraudCheckAddon.expiresAt": { $gt: now } }],
        }).setOptions({ skipTenantScope: true })
      : 0;
    res.json(
      packages.map((p) => ({
        ...p,
        // ফ্রি প্যাকেজ: প্ল্যানের মাধ্যমে + সরাসরি দেওয়া — দুটো মিলিয়ে
        activeShops: (countMap.get(String(p._id)) || 0) + (p.isDefault ? viaPlan : 0),
        viaPlanShops: p.isDefault ? viaPlan : 0,
      })),
    );
  } catch (err) {
    sendError(res, err, "প্যাকেজ লোড করা যায়নি");
  }
});

router.post("/", async (req, res) => {
  try {
    const { data, errors } = parsePackageInput(req.body);
    if (errors.length) return res.status(400).json({ message: errors.join(", ") });
    const pkg = await FraudCheckPackage.create(data);
    await keepSingleDefault(pkg);
    res.status(201).json(pkg);
  } catch (err) {
    sendError(res, err, "প্যাকেজ তৈরি করা যায়নি");
  }
});

router.patch("/:id", async (req, res) => {
  try {
    if (!validId(req.params.id)) return res.status(400).json({ message: "Invalid id" });
    const { data, errors } = parsePackageInput(req.body, { partial: true });
    if (errors.length) return res.status(400).json({ message: errors.join(", ") });
    const pkg = await FraudCheckPackage.findByIdAndUpdate(req.params.id, data, {
      new: true,
      runValidators: true,
    });
    if (!pkg) return res.status(404).json({ message: "প্যাকেজ পাওয়া যায়নি" });
    await keepSingleDefault(pkg);
    res.json(pkg);
  } catch (err) {
    sendError(res, err, "প্যাকেজ আপডেট করা যায়নি");
  }
});

router.delete("/:id", async (req, res) => {
  try {
    if (!validId(req.params.id)) return res.status(400).json({ message: "Invalid id" });
    const inUse = await Shop.countDocuments({
      "fraudCheckAddon.packageId": req.params.id,
      "fraudCheckAddon.expiresAt": { $gt: new Date() },
    }).setOptions({ skipTenantScope: true });
    if (inUse > 0) {
      return res.status(409).json({
        message: `${inUse}টি শপে এই প্যাকেজ চালু আছে। আগে সেগুলো অন্য প্যাকেজে সরান বা বাতিল করুন, অথবা প্যাকেজটি Hidden করে দিন।`,
      });
    }
    const deleted = await FraudCheckPackage.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ message: "প্যাকেজ পাওয়া যায়নি" });
    invalidateDefaultPackageCache();
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, "প্যাকেজ ডিলিট করা যায়নি");
  }
});

/* ===================== শপভিত্তিক ===================== */

router.get("/shops", async (req, res) => {
  try {
    const shops = await Shop.find()
      .select("name slug domain status plan fraudCheckAddon fraudCheckAutoCheck createdAt")
      .setOptions({ skipTenantScope: true })
      .sort({ createdAt: -1 })
      .lean();
    const rows = await Promise.all(
      shops.map(async (s) => ({
        _id: s._id,
        name: s.name,
        slug: s.slug,
        domain: s.domain || "",
        status: s.status,
        plan: s.plan,
        addon: summarizeAddon(await resolveAddon(s)),
        assignedByName: s.fraudCheckAddon?.assignedByName || "",
        autoCheck: Boolean(s.fraudCheckAutoCheck),
      })),
    );
    res.json(rows);
  } catch (err) {
    sendError(res, err, "শপ লোড করা যায়নি");
  }
});

router.put("/shops/:shopId", async (req, res) => {
  try {
    if (!validId(req.params.shopId) || !validId(req.body?.packageId)) {
      return res.status(400).json({ message: "শপ ও প্যাকেজ সিলেক্ট করুন" });
    }
    const addon = await assignPackage(req.params.shopId, {
      packageId: req.body.packageId,
      startDate: req.body.startDate || null,
      days: req.body.days,
      actorName: req.admin?.name || "Super Admin",
    });
    res.json({ ok: true, addon });
  } catch (err) {
    sendError(res, err, "প্যাকেজ চালু করা যায়নি");
  }
});

router.post("/shops/:shopId/renew", async (req, res) => {
  try {
    if (!validId(req.params.shopId)) return res.status(400).json({ message: "Invalid shop id" });
    const addon = await renewPackage(req.params.shopId, {
      days: req.body?.days,
      actorName: req.admin?.name || "Super Admin",
    });
    res.json({ ok: true, addon });
  } catch (err) {
    sendError(res, err, "রিনিউ করা যায়নি");
  }
});

router.post("/shops/:shopId/reset-usage", async (req, res) => {
  try {
    if (!validId(req.params.shopId)) return res.status(400).json({ message: "Invalid shop id" });
    const addon = await resetUsage(req.params.shopId);
    res.json({ ok: true, addon });
  } catch (err) {
    sendError(res, err, "লিমিট রিসেট করা যায়নি");
  }
});

router.delete("/shops/:shopId", async (req, res) => {
  try {
    if (!validId(req.params.shopId)) return res.status(400).json({ message: "Invalid shop id" });
    const addon = await removePackage(req.params.shopId);
    res.json({ ok: true, addon });
  } catch (err) {
    sendError(res, err, "বাতিল করা যায়নি");
  }
});


export default router;
