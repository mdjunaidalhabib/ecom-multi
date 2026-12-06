import express from "express";
import mongoose from "mongoose";
import Order from "../../models/Order.js";
import FraudCheckPackage from "../../models/FraudCheckPackage.js";
import Shop from "../../models/Shop.js";
import {
  checkOrder,
  checkPhoneForShop,
  getFraudCheckStatus,
} from "../../services/fraudCheckService.js";
import { getShopAddonSummary, planNotIncludedError } from "../../services/fraudAddonService.js";

/**
 * 🛡️ Courier Fraud Check — শপ-admin routes
 * Mount: /admin/fraud-check  (protect + requireShopContext + requirePermission("orders"))
 *
 *  GET  /status                 → এই শপের add-on অবস্থা (পেইড/ফ্রি, মেয়াদ, কত চেক বাকি)
 *                                 + আপগ্রেডের জন্য পেইড প্যাকেজ লিস্ট (ফ্রি-তে থাকলে)
 *  GET  /?phone=01XXXXXXXXX     → যেকোনো নাম্বার চেক (১টা চেক কাটে)       [add-on লাগবে]
 *  POST /orders/:id             → অর্ডারের কাস্টমার চেক + snapshot সেভ    [add-on লাগবে]
 *       body: { refresh?: boolean }
 *  PATCH /settings              → { autoCheck: boolean } নতুন অর্ডারে অটো-চেক চালু/বন্ধ
 *                                 (orders-এর edit পারমিশন লাগে — PATCH = edit)
 */
const router = express.Router();

const sendError = (res, err, fallback) =>
  res.status(err?.statusCode && err.statusCode < 500 ? err.statusCode : 500).json({
    ok: false,
    error: err?.message || fallback,
    code: err?.code || null,
  });

// ✅ Add-on gate — প্ল্যানে Fraud Checker না থাকলে PLAN_NOT_INCLUDED; থাকলেও
// পেইড/ফ্রি কোনো প্যাকেজ চালু না থাকলে ADDON_REQUIRED (code দিয়ে, যাতে UI
// সঠিক মেসেজ/আপগ্রেড অপশন দেখাতে পারে)
async function requireFraudAddon(req, res, next) {
  try {
    const addon = await getShopAddonSummary(req.shopId);
    if (addon.planAllowed === false) return sendError(res, planNotIncludedError());
    if (!addon.active) {
      return res.status(403).json({
        ok: false,
        code: "ADDON_REQUIRED",
        error: addon.expired
          ? "Fraud Checker প্যাকেজের মেয়াদ শেষ। চালু রাখতে প্যাকেজ রিনিউ করুন।"
          : "Fraud Checker add-on চালু নেই। ব্যবহার করতে একটি প্যাকেজ নিন।",
      });
    }
    next();
  } catch (err) {
    sendError(res, err, "Server error");
  }
}

router.get("/status", async (req, res) => {
  try {
    const [addon, shop] = await Promise.all([
      getShopAddonSummary(req.shopId),
      Shop.findById(req.shopId).select("fraudCheckAutoCheck").setOptions({ skipTenantScope: true }).lean(),
    ]);
    const { providerName, courierEnabled, autoCheck: autoCheckAllowed } = getFraudCheckStatus();

    // প্ল্যানে নেই বা পেইড চালু থাকলে লিস্ট লাগে না। নাহলে (ফ্রি-তে / মেয়াদ
    // শেষ) আপগ্রেডের জন্য পেইড প্যাকেজগুলো
    const packages =
      addon.planAllowed === false || (addon.active && !addon.isFree)
        ? []
        : await FraudCheckPackage.find({ isVisible: true, isDefault: { $ne: true } })
          .select("name description price originalPrice billingDays checkLimit limitPeriod isPopular")
          .sort({ order: 1, createdAt: 1 })
          .lean();

    res.json({
      ok: true,
      addon,
      providerName,
      courierEnabled,
      packages,
      // শপের নিজের সেটিং (ডিফল্ট বন্ধ) + প্ল্যাটফর্ম master switch
      autoCheck: Boolean(shop?.fraudCheckAutoCheck),
      autoCheckAllowed,
    });
  } catch (err) {
    sendError(res, err, "Status লোড করা যায়নি");
  }
});

router.get("/", requireFraudAddon, async (req, res) => {
  try {
    const { report, charged } = await checkPhoneForShop(req.shopId, req.query.phone, {
      refresh: req.query.refresh === "1" || req.query.refresh === "true",
    });
    const addon = await getShopAddonSummary(req.shopId);
    res.json({ ok: true, report, charged, addon });
  } catch (err) {
    if (err?.statusCode !== 403) console.error("🛡️ Fraud check (phone) failed:", err?.message);
    sendError(res, err, "Fraud check করা যায়নি");
  }
});

router.post("/orders/:id", requireFraudAddon, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ ok: false, error: "Invalid order id" });
    }

    const order = await Order.findById(req.params.id)
      .select("shopId billing.phone saleChannel fraudCheck")
      .lean();
    if (!order) {
      return res.status(404).json({ ok: false, error: "Order not found" });
    }

    const { report, snapshot, charged } = await checkOrder(order, {
      refresh: Boolean(req.body?.refresh),
    });
    const addon = await getShopAddonSummary(req.shopId);
    res.json({ ok: true, report, fraudCheck: snapshot, charged, addon });
  } catch (err) {
    if (err?.statusCode !== 403) console.error("🛡️ Fraud check (order) failed:", err?.message);
    sendError(res, err, "Fraud check করা যায়নি");
  }
});

router.patch("/settings", async (req, res) => {
  try {
    const addon = await getShopAddonSummary(req.shopId);
    if (addon.planAllowed === false) return sendError(res, planNotIncludedError());
    if (typeof req.body?.autoCheck !== "boolean") {
      return res.status(400).json({ ok: false, error: "autoCheck true/false দিন" });
    }
    await Shop.updateOne(
      { _id: req.shopId },
      { $set: { fraudCheckAutoCheck: req.body.autoCheck } },
    ).setOptions({ skipTenantScope: true });
    res.json({ ok: true, autoCheck: req.body.autoCheck });
  } catch (err) {
    sendError(res, err, "সেটিংস সেভ করা যায়নি");
  }
});

export default router;
