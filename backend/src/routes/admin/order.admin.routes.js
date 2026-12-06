import express from "express";
import Order from "../../models/Order.js";
import { scheduleOrderFraudCheck } from "../../services/fraudCheckService.js";
import StockMovement from "../../models/StockMovement.js";
import { moveToTrash } from "../../../utils/trash/trash.helpers.js";
import { releasePromoUsage } from "../../services/promoService.js";
import {
  updateInventoryForItems,
  updateInventoryForItem,
  recordStockMovements,
} from "../../services/inventoryService.js";
import {
  LOCKED_STATUSES,
  STOCK_RELEASED_STATUSES,
  UNDO_WINDOW_MS,
  actorFromAdmin,
  assertTransitionAllowed,
  buildHistoryEntry,
  canRevert,
  buildEditHistoryEntry,
  changeOrderStatus,
  isOwnerAdmin,
  markManualCourier,
  updateManualCourier,
  returnOrder,
  revertOrderStatus,
  sendOrderStatusError,
} from "../../services/orderStatusService.js";

const router = express.Router();

/**
 * ================================
 * 🗑 DELETE GUARD
 * ================================
 * যে অর্ডারের stock এখনো অর্ডারে আটকে আছে (pending/confirmed/shipped) বা
 * যেটা বিক্রির রেকর্ড (delivered), সেটা সরাসরি delete করলে stock/promo
 * ফেরত যায় না আর হিসাব গরমিল হয়। তাই আগে Cancel/Return করতে হবে —
 * তাতে stock ও promo নিয়মমতো ফেরত যায়, তারপর delete।
 */
function deleteBlockReason(order) {
  if (STOCK_RELEASED_STATUSES.includes(order.status)) return null;
  if (order.status === "delivered") {
    return "Delivered অর্ডার বিক্রির রেকর্ড, তাই delete করা যাবে না। পণ্য ফেরত এলে Return করুন।";
  }
  return "এই অর্ডারের stock এখনো আটকে আছে। আগে অর্ডারটি Cancel করুন (stock ও promo ফেরত যাবে), তারপর Delete করুন।";
}

/**
 * ================================
 * 🔒 PAYMENT VERIFICATION HOLD
 * ================================
 * Manual/mobile-banking payments (bKash/Nagad/etc.) must be verified
 * (accepted or rejected) by admin from the Payments > Pending queue
 * before the order is allowed to move forward in the status flow.
 * COD orders are exempt — cash is collected on delivery, so payment
 * is naturally settled later and shouldn't block dispatch.
 */
function needsPaymentVerification(order) {
  return (
    order?.paymentMethod &&
    order.paymentMethod !== "cod" &&
    order.paymentStatus === "pending"
  );
}

const PAYMENT_HOLD_MESSAGE =
  "এই অর্ডারের Payment এখনো verify করা হয়নি। Payments > Pending Verification থেকে আগে Accept/Reject করুন, তারপর order status পরিবর্তন করা যাবে।";

/**
 * ================================
 * 🏭 WHOLESALE HELPERS
 * ================================
 * Wholesale অর্ডারে বাকি (due) আলাদা সংরক্ষণ হয় না, সবসময় হিসাব হয়:
 *   due = max(0, total - paidAmount)
 * paymentStatus এখানে derived — due == 0 হলে "paid", নাহলে "pending"।
 */
const SALE_CHANNELS = ["online", "offline", "wholesale"];
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const wholesaleDue = (total, paid) =>
  Math.max(0, round2(Number(total || 0) - Number(paid || 0)));
const wholesalePaymentStatus = (total, paid) =>
  wholesaleDue(total, paid) <= 0 ? "paid" : "pending";

/**
 * ================================
 * GET all orders
 * ================================
 */
/**
 * ================================
 * ✅ CREATE order (ADMIN)
 * POST /admin/orders
 * ================================
 */
import Product from "../../models/Product.js"; // ✅ add (আপনার product model path ঠিক করে দিবেন)

router.post("/", async (req, res) => {
  try {
    const {
      items = [],
      deliveryCharge = 120,
      discount = 0,
      billing = {},
      promoCode = null,
      userId = null,

      paymentMethod = "cod",
      paymentStatus = "pending",
      status = "pending",

      // ✅ NEW: createdBy fields
      createdBy = "admin",
      createdByName = "Admin",
      createdById = null,

      // ✅ NEW: sale channel — "online" (delivery order), "offline" (in-store sale)
      // বা "wholesale" (পাইকারি, বাকি ট্র্যাক হয়)
      saleChannel = "online",

      // ✅ Wholesale: অর্ডারের সময়ই কত টাকা নগদ/আগাম পেলেন (বাকিটা due)
      paidAmount = 0,
    } = req.body;

    if (!SALE_CHANNELS.includes(saleChannel)) {
      return res.status(400).json({ error: "Invalid sale channel" });
    }
    const isWholesale = saleChannel === "wholesale";

    // ✅ Validate billing —
    //  - "online": name, phone, address বাধ্যতামূলক
    //  - "wholesale": name, phone, address সব ঐচ্ছিক
    //  - "offline": সব ঐচ্ছিক
    if (saleChannel === "online") {
      if (
        !billing?.name?.trim() ||
        !billing?.phone?.trim() ||
        !billing?.address?.trim()
      ) {
        return res
          .status(400)
          .json({ error: "Billing name, phone & address are required" });
      }
    }
    // wholesale: name/phone/address সব ঐচ্ছিক

    // ✅ Validate items basic
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "At least 1 item is required" });
    }

    // ✅ Resolve products from DB (safe)
    const productIds = items.map((it) => String(it.productId));
    const products = await Product.find({ _id: { $in: productIds } });

    const productMap = new Map();
    products.forEach((p) => productMap.set(String(p._id), p));

    const finalItems = [];
    let subtotal = 0;

    for (const it of items) {
      const pid = String(it.productId || "");
      const qty = Number(it.qty || 0);
      const color = it.color ? String(it.color) : null;

      if (!pid || qty <= 0) continue;

      const p = productMap.get(pid);
      if (!p) continue;

      // ✅ color variant match
      const variant =
        color && Array.isArray(p.colors)
          ? p.colors.find(
              (c) =>
                String(c?.name || "")
                  .trim()
                  .toLowerCase() === String(color).trim().toLowerCase()
            )
          : null;

      // ✅ variant সিলেক্ট থাকলে variant এর নিজস্ব price ব্যবহার হবে
      // (customer checkout-এর buildPricedOrderItemsFromDB-এর মতোই), শুধু
      // base product price না — নাহলে ভিন্ন দামের color variant অর্ডার করলেও
      // ভুল দাম বসত
      const price = Number(variant?.price ?? p.price ?? 0);
      const name = p.name || "Product";
      const image =
        variant?.images?.[0] ||
        p.image ||
        (Array.isArray(p.images) ? p.images[0] : null) ||
        null;

      subtotal += price * qty;

      finalItems.push({
        productId: pid,
        name,
        price,
        qty,
        image,
        color: variant?.name || color || null,
        stock: variant?.stock ?? p.stock ?? 0,
      });
    }

    if (!finalItems.length) {
      return res.status(400).json({ error: "No valid items found" });
    }

    // ✅ Wholesale-এ ডেলিভারি চার্জ নেই (পাইকারি হিসাব আলাদা ও পরিষ্কার রাখতে)
    const effectiveDelivery = isWholesale ? 0 : deliveryCharge;

    const total = Math.max(
      0,
      Number(subtotal) +
        Number(effectiveDelivery || 0) -
        Number(discount || 0)
    );

    // ✅ Wholesale পেমেন্ট হিসাব: paid [0..total] এর মধ্যে বাঁধা থাকে।
    // অর্ডার-লেভেল paymentMethod সবসময় "cod" রাখা হয় — যাতে bKash/Nagad
    // "Pending Verification" queue ও status hold-এ আটকে না যায়। কোন
    // মাধ্যমে কত টাকা এল সেটা payments[] লগে থাকে।
    let wholesaleFields = {};
    let effectivePaymentMethod = paymentMethod;
    let effectivePaymentStatus = paymentStatus;
    if (isWholesale) {
      const paid = Math.min(
        total,
        Math.max(0, round2(Number(paidAmount) || 0))
      );
      const actor = actorFromAdmin(req.admin);
      effectivePaymentMethod = "cod";
      effectivePaymentStatus = wholesalePaymentStatus(total, paid);
      wholesaleFields = {
        paidAmount: paid,
        payments:
          paid > 0
            ? [
                {
                  amount: paid,
                  method:
                    !paymentMethod || paymentMethod === "cod"
                      ? "cash"
                      : String(paymentMethod),
                  note: "অর্ডারের সময় পরিশোধ",
                  at: new Date(),
                  byName: actor.name,
                  byId: actor.id,
                },
              ]
            : [],
      };
    }

    const created = await Order.create({
      items: finalItems,
      subtotal,
      deliveryCharge: effectiveDelivery,
      discount,
      total,

      billing: {
        name: billing?.name?.trim() || "",
        phone: billing?.phone?.trim() || "",
        address: billing?.address?.trim() || "",
        note: billing?.note?.trim() || "",
      },

      promoCode,
      userId,
      paymentMethod: effectivePaymentMethod,
      paymentStatus: effectivePaymentStatus,
      status,

      // ✅ IMPORTANT: Save createdBy
      createdBy,
      createdByName,
      createdById,

      saleChannel,
      ...wholesaleFields,

      statusHistory: [
        buildHistoryEntry({
          from: null,
          to: status,
          action: "create",
          actor: actorFromAdmin(req.admin),
        }),
      ],
    });

    // 🏭 Wholesale-এ নাম না দিলে ডিফল্ট নাম বসে: "Wholesale <orderNumber>"
    // (orderNumber সেভের সময় তৈরি হয়, তাই create-এর পরে বসানো হচ্ছে)
    if (isWholesale && !created.billing?.name?.trim()) {
      created.set("billing.name", `Wholesale ${created.orderNumber}`);
      await created.save();
    }

    /* ✅✅ STRICT INVENTORY UPDATE
       - Validates real stock and decrements stock/sold, same as
         customer checkout. If any item doesn't have enough stock,
         the order is rolled back (not silently created).
       - Cancelled হিসেবে তৈরি অর্ডার stock আটকায় না (নাহলে stock কাটা
         অবস্থায় আটকে থাকত, কারণ cancel-এর restock কখনো চলত না)।
    */
    try {
      if (!STOCK_RELEASED_STATUSES.includes(status)) {
        await updateInventoryForItems(finalItems, "decrease", {
          reason: "order",
          order: created,
          actor: actorFromAdmin(req.admin),
        });
      }
    } catch (stockErr) {
      console.error("❌ Stock/Sold Update Error (admin order):", stockErr);

      await Order.findByIdAndDelete(created._id);

      return res.status(400).json({
        error:
          stockErr?.message || "Stock not available / Inventory update failed",
      });
    }

    // 🛡️ কাস্টমারের কুরিয়ার হিস্ট্রি ব্যাকগ্রাউন্ডে চেক (শুধু online অর্ডারে)
    scheduleOrderFraudCheck(created);

    res.status(201).json(created);
  } catch (err) {
    console.error("❌ Failed to create order:", err);

    let message = err?.message || "Order create করা যায়নি।";

    if (err?.code === 11000) {
      message =
        "এই Order Number-এ আগে থেকেই একটি অর্ডার আছে। পুরনো অর্ডারটি Delete করুন, অথবা Settings → Order Number-এ গিয়ে সঠিক Serial নাম্বার বসান — তারপর আবার Create Order করুন।";
    } else if (err?.name === "ValidationError") {
      const firstError = Object.values(err.errors || {})[0];
      message = firstError?.message
        ? `ডেটা ভ্যালিড না: ${firstError.message}`
        : "কিছু তথ্য সঠিকভাবে দেওয়া হয়নি। ফর্মটি আবার চেক করুন।";
    }

    res.status(400).json({ error: message });
  }
});


router.get("/", async (req, res) => {
  try {
    const filter = {};

    if (req.query.userId) filter.userId = req.query.userId;
    if (req.query.status) filter.status = req.query.status;
    if (req.query.paymentStatus) filter.paymentStatus = req.query.paymentStatus;
    if (req.query.saleChannel) filter.saleChannel = req.query.saleChannel;

    // ✅ Wholesale "বাকি আছে" ফিল্টার — due > 0 এবং cancelled/returned না
    if (req.query.dueOnly === "true") {
      filter.saleChannel = "wholesale";
      filter.status = filter.status || { $nin: ["cancelled", "returned"] };
      filter.$expr = {
        $gt: [{ $subtract: ["$total", { $ifNull: ["$paidAmount", 0] }] }, 0],
      };
    }

    // ✅ SEARCH — সব পেজ মিলিয়ে (শুধু বর্তমান পেজের ২০টার মধ্যে না) খোঁজে,
    // Admin panel এর সার্চ বক্সের একই নিয়ম মেনে:
    //  - Order ID (orderNumber): exact match (নাহলে "4" দিলে 40/41/42... চলে আসত)
    //  - নাম: partial/substring match
    //  - ফোন: partial match, কমপক্ষে ৫ ডিজিট না দিলে ম্যাচ করবে না
    const rawSearch = String(req.query.search || "").trim();
    if (rawSearch) {
      const escaped = rawSearch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const orConditions = [{ "billing.name": { $regex: escaped, $options: "i" } }];

      const asNumber = Number(rawSearch);
      if (Number.isFinite(asNumber)) {
        orConditions.push({ orderNumber: asNumber });
      }

      if (rawSearch.length >= 5) {
        orConditions.push({ "billing.phone": { $regex: escaped, $options: "i" } });
      }

      filter.$or = orConditions;
    }

    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(parseInt(req.query.limit) || 50, 5000); // cap max page size (dashboard needs full data for accurate totals)
    const skip = (page - 1) * limit;

    const [orders, total] = await Promise.all([
      Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Order.countDocuments(filter),
    ]);

    res.json({
      orders,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    console.error("❌ Failed to fetch orders:", err);
    res.status(500).json({
      error: "Failed to fetch orders",
      details: err.message,
    });
  }
});

/**
 * ================================
 * 📊 DASHBOARD STATS
 * ================================
 * আগে dashboard `/admin/orders?limit=5000` দিয়ে পুরো অর্ডার ডকুমেন্ট
 * (items/billing/history সহ) ব্রাউজারে এনে সেখানে হিসাব করত — কয়েক MB
 * পেলোড, আর ৫০০০-এর বেশি অর্ডার হলে total ভুল। এখন সব হিসাব MongoDB-তে
 * একটা $facet aggregation-এ হয়, শুধু ছোট ফলাফল পাঠানো হয়।
 * (tenantPlugin pipeline-এর শুরুতে নিজেই shopId $match বসায়।)
 *
 * ?tz=Asia/Dhaka — মাসভিত্তিক bucket ব্রাউজারের টাইমজোন অনুযায়ী (আগে
 * ক্লায়েন্ট local time দিয়ে মাস ধরত, সেই আচরণ বজায় রাখতে)।
 */
const VALID_TZ = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$|^[+-]\d{2}:\d{2}$/;

router.get("/dashboard-stats", async (req, res) => {
  try {
    const rawTz = String(req.query.tz || "");
    const timezone = VALID_TZ.test(rawTz) ? rawTz : "Asia/Dhaka";

    // গত ১২ মাস + নিরাপত্তার জন্য ১ মাস বেশি (টাইমজোন সীমানা) — trend/chart এর জন্য
    const now = new Date();
    const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12, 1));

    const deliveredOnly = { status: "delivered" };
    const notCancelledOrReturned = { status: { $nin: ["cancelled", "returned"] } };
    // wholesale: paid = min(total, max(0, paidAmount)), due = max(0, total - paid)
    const paidExpr = {
      $min: [{ $ifNull: ["$total", 0] }, { $max: [0, { $ifNull: ["$paidAmount", 0] }] }],
    };

    const [agg] = await Order.aggregate([
      {
        $facet: {
          byStatus: [
            {
              $group: {
                _id: { $ifNull: ["$status", "pending"] },
                count: { $sum: 1 },
                amount: { $sum: { $ifNull: ["$total", 0] } },
              },
            },
          ],
          byChannel: [
            {
              $group: {
                _id: {
                  $cond: [
                    { $in: ["$saleChannel", ["offline", "wholesale"]] },
                    "$saleChannel",
                    "online",
                  ],
                },
                orders: { $sum: 1 },
                sales: {
                  $sum: {
                    $cond: [{ $eq: ["$status", "delivered"] }, { $ifNull: ["$total", 0] }, 0],
                  },
                },
              },
            },
          ],
          delivered: [
            { $match: deliveredOnly },
            {
              $group: {
                _id: null,
                totalSales: { $sum: { $ifNull: ["$total", 0] } },
                totalProductSales: {
                  $sum: {
                    $subtract: [{ $ifNull: ["$subtotal", 0] }, { $ifNull: ["$discount", 0] }],
                  },
                },
                totalDeliveryCharge: { $sum: { $ifNull: ["$deliveryCharge", 0] } },
                totalQuantitySold: { $sum: { $sum: "$items.qty" } },
              },
            },
          ],
          topProducts: [
            { $match: deliveredOnly },
            { $unwind: "$items" },
            {
              $group: {
                _id: "$items.productId",
                name: { $first: "$items.name" },
                qty: { $sum: { $ifNull: ["$items.qty", 0] } },
                revenue: {
                  $sum: {
                    $multiply: [
                      { $ifNull: ["$items.price", 0] },
                      { $ifNull: ["$items.qty", 0] },
                    ],
                  },
                },
              },
            },
            { $sort: { qty: -1 } },
            { $limit: 5 },
          ],
          monthly: [
            { $match: { createdAt: { $gte: since } } },
            {
              $group: {
                _id: {
                  $dateToString: { format: "%Y-%m", date: "$createdAt", timezone },
                },
                orders: { $sum: 1 },
                delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
                sales: {
                  $sum: {
                    $cond: [{ $eq: ["$status", "delivered"] }, { $ifNull: ["$total", 0] }, 0],
                  },
                },
                wsales: {
                  $sum: {
                    $cond: [
                      {
                        $and: [
                          { $eq: ["$status", "delivered"] },
                          { $eq: ["$saleChannel", "wholesale"] },
                        ],
                      },
                      { $ifNull: ["$total", 0] },
                      0,
                    ],
                  },
                },
              },
            },
          ],
          wholesaleCount: [{ $match: { saleChannel: "wholesale" } }, { $count: "n" }],
          wholesaleParties: [
            { $match: { saleChannel: "wholesale", ...notCancelledOrReturned } },
            { $addFields: { _paid: paidExpr } },
            {
              $addFields: {
                _due: { $max: [0, { $subtract: [{ $ifNull: ["$total", 0] }, "$_paid"] }] },
              },
            },
            // নতুন অর্ডার আগে — $first যেন পার্টির সর্বশেষ নাম/ফোন নেয়
            { $sort: { createdAt: -1 } },
            {
              // বাকি নেই এমন অর্ডারও paid হিসাবে যোগ হয় — তাই সব active অর্ডার
              // একটা "party key" দিয়ে গ্রুপ, পরে due>0 ফিল্টার।
              // key = phone || name || __order_<id> (JS-এর মতো খালি string-ও বাদ)
              $group: {
                _id: {
                  $cond: [
                    { $gt: ["$_due", 0] },
                    {
                      $switch: {
                        branches: [
                          {
                            case: { $gt: [{ $strLenCP: { $ifNull: ["$billing.phone", ""] } }, 0] },
                            then: "$billing.phone",
                          },
                          {
                            case: { $gt: [{ $strLenCP: { $ifNull: ["$billing.name", ""] } }, 0] },
                            then: "$billing.name",
                          },
                        ],
                        default: { $concat: ["__order_", { $toString: "$_id" }] },
                      },
                    },
                    "__no_due__",
                  ],
                },
                name: { $first: "$billing.name" },
                phone: { $first: "$billing.phone" },
                orderNumber: { $first: "$orderNumber" },
                paid: { $sum: "$_paid" },
                due: { $sum: "$_due" },
                orders: { $sum: { $cond: [{ $gt: ["$_due", 0] }, 1, 0] } },
              },
            },
            { $sort: { due: -1 } },
          ],
        },
      },
    ]);

    const recentOrders = await Order.find({})
      .sort({ createdAt: -1 })
      .limit(6)
      .select("orderNumber status billing.name total createdAt")
      .lean();

    // ---- ফলাফল ক্লায়েন্টের আগের state-শেপে সাজানো ----
    const statusStats = {};
    let totalOrders = 0;
    for (const row of agg.byStatus) {
      statusStats[row._id] = { count: row.count, amount: row.amount };
      totalOrders += row.count;
    }

    const channelStats = {
      online: { orders: 0, sales: 0 },
      offline: { orders: 0, sales: 0 },
      wholesale: { orders: 0, sales: 0 },
    };
    for (const row of agg.byChannel) {
      channelStats[row._id] = { orders: row.orders, sales: row.sales };
    }

    const d = agg.delivered[0] || {};

    let wPaid = 0;
    let wDue = 0;
    let wDueOrders = 0;
    const parties = [];
    for (const row of agg.wholesaleParties) {
      wPaid += row.paid;
      wDue += row.due;
      wDueOrders += row.orders;
      if (row._id === "__no_due__" || row.due <= 0) continue;
      parties.push({
        key: row._id,
        name: row.name || `Wholesale ${row.orderNumber ?? ""}`.trim(),
        phone: row.phone || "",
        due: row.due,
        orders: row.orders,
      });
    }

    res.json({
      timezone,
      stats: {
        totalOrders,
        totalSales: d.totalSales || 0,
        totalProductSales: d.totalProductSales || 0,
        totalDeliveryCharge: d.totalDeliveryCharge || 0,
        cancelledAmount: statusStats.cancelled?.amount || 0,
      },
      totalQuantitySold: d.totalQuantitySold || 0,
      statusStats,
      channelStats,
      topProducts: agg.topProducts.map((p) => ({
        name: p.name,
        qty: p.qty,
        revenue: p.revenue,
      })),
      monthly: agg.monthly.map((m) => ({
        month: m._id,
        orders: m.orders,
        delivered: m.delivered,
        sales: m.sales,
        wsales: m.wsales,
      })),
      wholesale: {
        orders: agg.wholesaleCount[0]?.n || 0,
        paid: wPaid,
        due: wDue,
        dueOrders: wDueOrders,
        topParties: parties,
      },
      recentOrders,
    });
  } catch (err) {
    console.error("❌ Failed to fetch dashboard stats:", err);
    res.status(500).json({
      error: "Failed to fetch dashboard stats",
      details: err.message,
    });
  }
});

/**
 * ================================
 * ORDER COUNTS (for tab badges — accurate totals across ALL pages,
 * not just the currently loaded page)
 * ================================
 * - total / bySaleChannel: always unfiltered (so the channel pills
 *   themselves stay accurate regardless of which one is active)
 * - filteredTotal / byStatus: scoped to ?saleChannel= if provided, so
 *   the status tabs reflect counts within the active channel filter
 */
router.get("/counts", async (req, res) => {
  try {
    const saleChannel = req.query.saleChannel || undefined;
    const channelFilter = saleChannel ? { saleChannel } : {};

    const [statusAgg, channelAgg, total, filteredTotal] = await Promise.all([
      Order.aggregate([
        { $match: channelFilter },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      Order.aggregate([
        { $group: { _id: "$saleChannel", count: { $sum: 1 } } },
      ]),
      Order.countDocuments({}),
      Order.countDocuments(channelFilter),
    ]);

    const byStatus = {};
    statusAgg.forEach((row) => {
      if (row._id) byStatus[row._id] = row.count;
    });

    const bySaleChannel = { online: 0, offline: 0, wholesale: 0 };
    channelAgg.forEach((row) => {
      const key =
        row._id === "offline" || row._id === "wholesale" ? row._id : "online";
      bySaleChannel[key] += row.count;
    });

    res.json({ total, bySaleChannel, filteredTotal, byStatus });
  } catch (err) {
    console.error("❌ Failed to fetch order counts:", err);
    res.status(500).json({
      error: "Failed to fetch order counts",
      details: err.message,
    });
  }
});

/**
 * ================================
 * 🔥 BULK STATUS UPDATE (ADMIN)
 * ================================
 * body: { ids: [], status, cancelReason? }
 */
router.put("/bulk/status", async (req, res) => {
  try {
    const { ids, status, cancelReason } = req.body;

    if (!Array.isArray(ids) || !status) {
      return res.status(400).json({ error: "Invalid payload" });
    }

    const orders = await Order.find({ _id: { $in: ids } });

    const result = {
      updated: [],
      skipped: [],
      paymentHold: [],
      errors: [],
    };

    const actor = actorFromAdmin(req.admin);

    for (const o of orders) {
      try {
        if (LOCKED_STATUSES.includes(o.status)) {
          result.skipped.push(o._id);
          continue;
        }

        // 🔒 Payment not verified yet — hold, unless admin is cancelling
        if (needsPaymentVerification(o) && status !== "cancelled") {
          result.paymentHold.push(o._id);
          continue;
        }

        try {
          assertTransitionAllowed(o.status, status);
        } catch {
          result.skipped.push(o._id);
          continue;
        }

        const { order: updated } = await changeOrderStatus(o, status, {
          actor,
          reason:
            status === "cancelled"
              ? cancelReason?.trim() || "Cancelled by admin"
              : "",
        });

        result.updated.push(updated._id);
      } catch (e) {
        result.errors.push({ id: o._id, error: e.message });
      }
    }

    if (result.paymentHold.length && !result.updated.length) {
      return res.status(400).json({
        ...result,
        error: `${result.paymentHold.length} টি অর্ডারের Payment এখনো verify করা হয়নি। Payments > Pending Verification থেকে আগে Accept/Reject করুন।`,
      });
    }

    res.json(result);
  } catch (err) {
    console.error("❌ Bulk status update failed:", err);
    res.status(500).json({
      error: "Bulk update failed",
      details: err.message,
    });
  }
});

/**
 * ================================
 * 🔥 BULK DELETE (ADMIN)
 * ================================
 * body: { ids: [] }
 */
router.post("/bulk/delete", async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids)) {
      return res.status(400).json({ error: "Invalid payload" });
    }

    // ✅ hard-delete এর বদলে Trash এ move — 3 দিন পর auto-purge হবে
    const found = await Order.find({ _id: { $in: ids } });
    const orders = found.filter((o) => !deleteBlockReason(o));
    const blocked = found.length - orders.length;

    if (!orders.length && blocked) {
      return res.status(400).json({
        error: `${blocked} টি অর্ডার delete করা যায়নি — শুধু Cancelled বা Returned অর্ডার delete করা যায়। আগে Cancel করুন।`,
        deletedCount: 0,
        blocked,
      });
    }

    for (const o of orders) {
      if (o.promo?.promoId) {
        try {
          await releasePromoUsage({
            promoId: o.promo.promoId,
            orderId: o._id,
          });
        } catch (promoReleaseErr) {
          console.error(
            "❌ Failed to release promo usage on delete:",
            promoReleaseErr,
          );
        }
      }
      await moveToTrash("Order", o);
    }

    res.json({ deletedCount: orders.length, blocked });
  } catch (err) {
    console.error("❌ Bulk delete failed:", err);
    res.status(500).json({
      error: "Bulk delete failed",
      details: err.message,
    });
  }
});

/**
 * ================================
 * GET single order
 * ================================
 */
router.get("/:id", async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ error: "Order not found" });

    res.json(order);
  } catch (err) {
    console.error("❌ Error fetching order:", err);
    res.status(500).json({
      error: "Failed to fetch order",
      details: err.message,
    });
  }
});

/**
 * ================================
 * 🕘 ORDER HISTORY (status log + stock ledger)
 * GET /admin/orders/:id/history
 * ================================
 * revert: এই admin এখন Undo/Reopen করতে পারবে কিনা, আর করলে কোন status-এ
 * যাবে — UI বাটন দেখানো/লুকানোর জন্য (আসল চেক PATCH /revert-এ আবার হয়)।
 */
router.get("/:id/history", async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ error: "Order not found" });

    const stockMovements = await StockMovement.find({ orderId: order._id })
      .sort({ createdAt: 1 })
      .lean();

    const { allowed, target, lastEntry } = canRevert(order, req.admin);

    res.json({
      orderId: order._id,
      orderNumber: order.orderNumber,
      status: order.status,
      statusHistory: order.statusHistory || [],
      returnInfo: order.returnInfo || null,
      stockMovements,
      revert: {
        allowed,
        target,
        lastChangeAt: lastEntry?.at || null,
        undoWindowMinutes: UNDO_WINDOW_MS / 60000,
      },
    });
  } catch (err) {
    console.error("❌ Error fetching order history:", err);
    res.status(500).json({
      error: "Failed to fetch order history",
      details: err.message,
    });
  }
});

/**
 * ================================
 * ↩️ UNDO / REOPEN / REVERT
 * PATCH /admin/orders/:id/revert   body: { reason }
 * ================================
 * অর্ডারকে আগের status-এ ফেরত নেয় — stock/promo আপনা-আপনি উল্টে যায়।
 * Staff: শুধু নিজের পরিবর্তন UNDO_WINDOW_MS এর মধ্যে। Owner: যেকোনো সময়।
 */
router.patch("/:id/revert", async (req, res) => {
  try {
    const { order, warnings } = await revertOrderStatus(req.params.id, {
      admin: req.admin,
      reason: req.body?.reason,
    });
    res.json({ order, warnings });
  } catch (err) {
    sendOrderStatusError(res, err, "Revert failed");
  }
});

/**
 * ================================
 * 📦 RETURN (delivered → returned)
 * PATCH /admin/orders/:id/return   body: { reason, refundAmount? }
 * ================================
 */
router.patch("/:id/return", async (req, res) => {
  try {
    const { order, warnings } = await returnOrder(req.params.id, {
      admin: req.admin,
      reason: req.body?.reason,
      refundAmount: req.body?.refundAmount,
    });
    res.json({ order, warnings });
  } catch (err) {
    sendOrderStatusError(res, err, "Return failed");
  }
});

/**
 * ================================
 * 🚚 MANUAL COURIER (confirmed → shipped, কুরিয়ার API ছাড়া)
 * PATCH /admin/orders/:id/manual-courier  (প্রথমবার = এন্ট্রি, পরে = এডিট)
 * body: { provider, trackingId, codAmount?, note? }
 * ================================
 */
router.patch("/:id/manual-courier", async (req, res) => {
  try {
    const current = await Order.findById(req.params.id);
    if (!current) return res.status(404).json({ error: "Order not found" });

    // ✅ আগেই ম্যানুয়াল এন্ট্রি হয়ে থাকলে এটা এডিট (আসল ID বসানো/কুরিয়ার বদল)
    const isEdit = Boolean(current.courier?.manual);

    if (!isEdit && needsPaymentVerification(current)) {
      return res
        .status(400)
        .json({ error: PAYMENT_HOLD_MESSAGE, code: "PAYMENT_VERIFICATION_REQUIRED" });
    }

    const run = isEdit ? updateManualCourier : markManualCourier;
    const { order, warnings } = await run(current, {
      admin: req.admin,
      provider: req.body?.provider,
      trackingId: req.body?.trackingId,
      codAmount: req.body?.codAmount,
      note: req.body?.note,
    });
    res.json({ order, warnings });
  } catch (err) {
    sendOrderStatusError(res, err, "Manual courier entry failed");
  }
});

/**
 * ================================
 * ✏️ EDIT SUMMARY (History-র জন্য)
 * ================================
 * আগের অর্ডার (current) আর নতুন updateData তুলনা করে বাংলায় লাইন-বাই-লাইন
 * সারাংশ বানায়। কিছু না বদলালে ফাঁকা array ফেরত দেয়।
 */
function describeOrderEdit(current, updateData) {
  const lines = [];
  const show = (v) => (v === undefined || v === null || v === "" ? "(ফাঁকা)" : v);
  const diff = (label, from, to) => {
    if (to === undefined) return;
    if (String(from ?? "") !== String(to ?? "")) {
      lines.push(`${label}: ${show(from)} → ${show(to)}`);
    }
  };

  if (updateData.billing) {
    diff("নাম", current.billing?.name, updateData.billing.name);
    diff("ফোন", current.billing?.phone, updateData.billing.phone);
    diff("ঠিকানা", current.billing?.address, updateData.billing.address);
    diff("নোট", current.billing?.note, updateData.billing.note);
  }
  diff("Tracking ID", current.trackingId, updateData.trackingId);
  diff("Payment Method", current.paymentMethod, updateData.paymentMethod);
  diff("Payment Status", current.paymentStatus, updateData.paymentStatus);
  diff("Cancel Reason", current.cancelReason, updateData.cancelReason);
  diff("Delivery Charge", current.deliveryCharge, updateData.deliveryCharge);
  diff("Discount", current.discount, updateData.discount);

  if (Array.isArray(updateData.items)) {
    updateData.items.forEach((it, idx) => {
      const before = current.items?.[idx];
      if (before && Number(before.qty) !== Number(it.qty)) {
        lines.push(`Qty (${it.name || "Item"}): ${before.qty} → ${it.qty}`);
      }
    });
  }

  // total আলাদা এন্ট্রি দরকার নেই, কিন্তু কিছু বদলালে নতুন total জানা কাজে লাগে
  if (lines.length && updateData.total !== undefined) {
    diff("Total", current.total, updateData.total);
  }
  return lines;
}

/**
 * ================================
 * UPDATE order (ADMIN)
 * ================================
 */
router.put("/:id", async (req, res) => {
  try {
    const current = await Order.findById(req.params.id);
    if (!current) return res.status(404).json({ error: "Order not found" });

    // 🔒 Locked order guard — শুধু staff-এর জন্য। শপ owner (role: admin /
    // superadmin) Delivered/Cancelled/Returned অর্ডারও এডিট করতে পারবে।
    // এটা নিচের items/stock adjustment ব্লকের আগেই চেক হয়।
    const ownerEdit = isOwnerAdmin(req.admin);
    const isLocked = LOCKED_STATUSES.includes(current.status);
    if (
      isLocked &&
      !ownerEdit &&
      Object.keys(req.body).some((k) => k !== "status")
    ) {
      return res.status(400).json({
        error:
          "Delivered/Cancelled/Returned অর্ডার শুধু শপ owner/admin এডিট করতে পারবে। ভুল হলে History থেকে Undo/Reopen করুন।",
      });
    }

    // ✅ Status পরিবর্তন থাকলে সেটা আগেই যাচাই — নাহলে নিচে qty/stock বদলে
    // যাওয়ার পর status invalid ধরা পড়লে আধা-কাজ হয়ে থাকত।
    const nextStatus =
      req.body.status !== undefined && req.body.status !== current.status
        ? req.body.status
        : null;

    if (nextStatus) {
      // 🔒 Hold: payment not verified yet — block status advance
      // (cancelling is still allowed since it doesn't need payment to be confirmed)
      if (needsPaymentVerification(current) && nextStatus !== "cancelled") {
        return res.status(400).json({
          error: PAYMENT_HOLD_MESSAGE,
          code: "PAYMENT_VERIFICATION_REQUIRED",
        });
      }

      try {
        assertTransitionAllowed(current.status, nextStatus);
      } catch (flowErr) {
        return sendOrderStatusError(res, flowErr);
      }
    }

    const actor = actorFromAdmin(req.admin);
    const updateData = {};
    // ✅ Admin-কে দেখানোর জন্য বার্তা (যেমন stock কেন বদলায়নি)
    const notices = [];
    const stockAlreadyReleased = STOCK_RELEASED_STATUSES.includes(
      current.status,
    );

    if (req.body.trackingId !== undefined)
      updateData.trackingId = req.body.trackingId;

    // ✅ Wholesale-এ paymentMethod/paymentStatus হাতে বদলানো যাবে না —
    // টাকা আদায় "Collect Payment" (POST /:id/payments) দিয়েই হয়, আর
    // paymentStatus সবসময় paidAmount থেকে হিসাব হয়।
    const currentIsWholesale = current.saleChannel === "wholesale";

    if (req.body.paymentMethod !== undefined && !currentIsWholesale)
      updateData.paymentMethod = req.body.paymentMethod;

    if (
      !currentIsWholesale &&
      req.body.paymentStatus !== undefined &&
      ["pending", "paid", "failed"].includes(req.body.paymentStatus)
    )
      updateData.paymentStatus = req.body.paymentStatus;

    if (req.body.cancelReason !== undefined)
      updateData.cancelReason = req.body.cancelReason;

    // ✅ ITEM QUANTITY EDIT — শুধু qty পরিবর্তনযোগ্য, item যোগ/বাদ বা
    // product/variant পরিবর্তন এই route সাপোর্ট করে না (সেটার জন্য
    // পুরনো order cancel করে নতুন order তৈরি করতে হবে)। qty বাড়লে stock
    // থেকে বাড়তি টুকু কাটা হয়, কমলে সেই টুকু restock হয় — একই
    // updateInventoryForItem যেটা create/cancel flow ব্যবহার করে।
    if (Array.isArray(req.body.items)) {
      if (req.body.items.length !== current.items.length) {
        return res.status(400).json({
          error: "Item সংখ্যা পরিবর্তন করা যাবে না — শুধু quantity এডিট করা যায়।",
        });
      }

      const invChanges = [];
      const newItems = [];

      for (let idx = 0; idx < current.items.length; idx++) {
        const curr = current.items[idx];
        const incoming = req.body.items[idx] || {};

        if (
          String(incoming.productId) !== String(curr.productId) ||
          String(incoming.color || "") !== String(curr.color || "")
        ) {
          return res.status(400).json({
            error: "Item এর product/variant পরিবর্তন করা যাবে না — শুধু quantity এডিট করা যায়।",
          });
        }

        const newQty = Math.floor(Number(incoming.qty));
        if (!Number.isFinite(newQty) || newQty < 1) {
          return res.status(400).json({ error: "Quantity কমপক্ষে ১ হতে হবে।" });
        }

        // ✅ Cancelled/Returned অর্ডারের stock আগেই ফেরত গেছে — qty বদলালে
        // আবার stock বদলানো যাবে না, শুধু অর্ডারের রেকর্ড আপডেট হবে।
        if (
          newQty !== curr.qty &&
          !STOCK_RELEASED_STATUSES.includes(current.status)
        ) {
          invChanges.push({
            productId: curr.productId,
            color: curr.color,
            delta: newQty - curr.qty,
          });
        }

        newItems.push({ ...curr.toObject(), qty: newQty });
      }

      // ✅ Cancelled/Returned অর্ডারে qty বদলালে stock বদলায় না — স্পষ্ট করে জানানো
      const qtyChanged = newItems.some(
        (it, i) => Number(it.qty) !== Number(current.items[i].qty),
      );
      if (qtyChanged && stockAlreadyReleased) {
        notices.push(
          `ℹ️ এই অর্ডার ${current.status === "returned" ? "Returned" : "Cancelled"} — stock আগেই ফেরত গেছে, তাই quantity বদলালেও stock আর বদলায়নি। শুধু অর্ডারের হিসাব আপডেট হয়েছে।`,
        );
      }

      // ✅ একটার stock adjust ব্যর্থ হলে আগেরগুলো revert করে দেওয়া হয়, যাতে
      // আংশিক-প্রয়োগ হওয়া অবস্থায় stock আটকে না থাকে
      const applied = [];
      for (const c of invChanges) {
        try {
          if (c.delta > 0) {
            await updateInventoryForItem(
              { productId: c.productId, qty: c.delta, color: c.color },
              "decrease",
            );
          } else {
            await updateInventoryForItem(
              { productId: c.productId, qty: -c.delta, color: c.color },
              "increase",
            );
          }
          applied.push(c);
        } catch (invErr) {
          for (const done of applied) {
            try {
              await updateInventoryForItem(
                { productId: done.productId, qty: Math.abs(done.delta), color: done.color },
                done.delta > 0 ? "increase" : "decrease",
              );
            } catch (revertErr) {
              console.error("❌ Inventory revert failed (admin order qty edit):", revertErr);
            }
          }
          return res.status(400).json({
            error: invErr?.message || "Quantity আপডেট করা যায়নি",
          });
        }
      }

      // ✅ Stock ledger — qty বাড়লে বাড়তি টুকু বের হয়েছে, কমলে ফেরত এসেছে
      const ledger = {
        reason: "qty_edit",
        order: current,
        actor,
        note: "অর্ডারের quantity এডিট",
      };
      const toLedgerItem = (c) => ({
        productId: c.productId,
        color: c.color,
        name: current.items.find(
          (it) =>
            String(it.productId) === String(c.productId) &&
            String(it.color || "") === String(c.color || ""),
        )?.name,
        qty: Math.abs(c.delta),
      });
      await recordStockMovements(
        applied.filter((c) => c.delta > 0).map(toLedgerItem),
        "decrease",
        ledger,
      );
      await recordStockMovements(
        applied.filter((c) => c.delta < 0).map(toLedgerItem),
        "increase",
        ledger,
      );

      updateData.items = newItems;
      updateData.subtotal = newItems.reduce(
        (sum, it) => sum + Number(it.price || 0) * Number(it.qty || 0),
        0,
      );
    }

    // ✅ DELIVERY CHARGE + DISCOUNT UPDATE + TOTAL RECALC
    if (
      req.body.deliveryCharge !== undefined ||
      req.body.discount !== undefined ||
      updateData.subtotal !== undefined
    ) {
      let delivery = Number(current.deliveryCharge || 0);
      if (req.body.deliveryCharge !== undefined) {
        delivery = Number(req.body.deliveryCharge);
        if (isNaN(delivery) || delivery < 0) delivery = 0;
        updateData.deliveryCharge = delivery;
      }

      let discount = Number(
        req.body.discount !== undefined ? req.body.discount : current.discount,
      );
      if (isNaN(discount) || discount < 0) discount = 0;

      const subtotal = Number(updateData.subtotal ?? current.subtotal ?? 0);
      const maxAllowedDiscount = subtotal + delivery;
      if (discount > maxAllowedDiscount) discount = maxAllowedDiscount;

      updateData.discount = discount;
      updateData.total = subtotal + delivery - discount;

      // ✅ Wholesale: total বদলালে paymentStatus নতুন করে হিসাব হয়
      if (currentIsWholesale) {
        updateData.paymentStatus = wholesalePaymentStatus(
          updateData.total,
          current.paidAmount,
        );
      }
    }

    if (req.body.billing) {
      const isOffline = current.saleChannel === "offline";
      // ✅ Online অর্ডারে name/phone/address বাধ্যতামূলক (খালি পাঠালে আগেরটাই থাকে)।
      // Offline অর্ডারে ঐচ্ছিক — তাই খালি পাঠালে সত্যিই খালি করে দেওয়া হয়।
      // Wholesale-এ name খালি থাকলে ডিফল্ট "Wholesale <orderNumber>" বসে; phone/address ঐচ্ছিক।
      const pick = (field) => {
        const incoming = req.body.billing[field];
        const optional = isOffline || currentIsWholesale;
        if (optional) {
          return incoming === undefined
            ? current.billing?.[field]
            : String(incoming ?? "").trim();
        }
        return incoming?.trim() ? incoming : current.billing?.[field];
      };
      let pickedName = pick("name");
      // 🏭 Wholesale-এ নাম মুছে দিলে ডিফল্ট নাম ফিরে আসে
      if (currentIsWholesale && !String(pickedName || "").trim()) {
        pickedName = `Wholesale ${current.orderNumber}`;
      }
      updateData.billing = {
        name: pickedName,
        phone: pick("phone"),
        address: pick("address"),
        note: pick("note"),
      };
    }

    // 🛡️ ফোন নাম্বার বদলালে আগের নাম্বারের fraud snapshot আর প্রযোজ্য না —
    // মুছে দিয়ে নতুন নাম্বারের জন্য ব্যাকগ্রাউন্ডে আবার চেক হবে (নিচে)
    const phoneChanged =
      updateData.billing &&
      String(updateData.billing.phone || "") !== String(current.billing?.phone || "");
    if (phoneChanged) {
      updateData.fraudCheck = {};
    }

    // ✅ Locked অর্ডার এডিট (শুধু owner/admin পারে) — History-তে audit এন্ট্রি
    const mongoUpdate = { ...updateData };
    if (isLocked && ownerEdit) {
      const changeLines = describeOrderEdit(current, updateData);
      if (changeLines.length) {
        if (stockAlreadyReleased && Array.isArray(updateData.items)) {
          const qtyLine = changeLines.some((l) => l.startsWith("Qty"));
          if (qtyLine) changeLines.push("Stock: অপরিবর্তিত (আগেই ফেরত গেছে)");
        }
        mongoUpdate.$push = {
          statusHistory: buildEditHistoryEntry({
            status: current.status,
            summary: changeLines.join("\n"),
            actor,
          }),
        };
      }
    }

    // ✅ ম্যানুয়াল কুরিয়ার অর্ডারে Tracking ID বদলালে courier.trackingId-ও একসাথে বদলাবে
    // (নইলে দুই জায়গায় ID আলাদা হয়ে যায়)। ফাঁকা দিলে আগের ID-ই থাকবে।
    if (current.courier?.manual && mongoUpdate.trackingId !== undefined) {
      const tid = String(mongoUpdate.trackingId || "").trim();
      if (!tid || tid === current.courier.trackingId) {
        delete mongoUpdate.trackingId;
      } else {
        const dup = await Order.exists({
          _id: { $ne: current._id },
          "courier.trackingId": tid,
        });
        if (dup) {
          return res.status(409).json({
            error: "এই Tracking ID অন্য একটি অর্ডারে আগেই ব্যবহার হয়েছে।",
          });
        }
        mongoUpdate.trackingId = tid;
        mongoUpdate["courier.trackingId"] = tid;
        mongoUpdate["courier.idPending"] = false;
      }
    }

    let updated = current;
    if (Object.keys(mongoUpdate).length) {
      updated = await Order.findByIdAndUpdate(req.params.id, mongoUpdate, {
        new: true,
        runValidators: true,
      });
    }

    // ✅ Status পরিবর্তন — stock/promo/history সব orderStatusService করে
    let warnings = [];
    if (nextStatus) {
      try {
        const result = await changeOrderStatus(current._id, nextStatus, {
          actor,
          reason:
            nextStatus === "cancelled"
              ? req.body.cancelReason?.trim() || "Cancelled by admin"
              : req.body.reason || "",
        });
        updated = result.order;
        warnings = result.warnings;
      } catch (statusErr) {
        return sendOrderStatusError(res, statusErr);
      }
    }

    if (phoneChanged) scheduleOrderFraudCheck(updated);

    // ⚠️ Response shape আগের মতোই (order object) — warnings আলাদা field-এ
    const extras = {};
    if (warnings.length) extras.warnings = warnings;
    if (notices.length) extras.notices = notices;
    res.json(
      Object.keys(extras).length ? { ...updated.toObject(), ...extras } : updated,
    );
  } catch (err) {
    console.error("❌ Failed to update order:", err);
    res.status(400).json({
      error: "Failed to update order",
      details: err.message,
    });
  }
});


/**
 * ================================
 * 🏭 WHOLESALE: বাকি টাকা আদায় (Collect Payment)
 * POST /admin/orders/:id/payments
 * body: { amount, method?, note? }
 * ================================
 * - শুধু wholesale অর্ডারে; cancelled/returned-এ নয়
 * - বাকির (due) বেশি নেওয়া যায় না
 * - paidAmount-এর ওপর optimistic check — একসাথে দুইবার চাপলেও
 *   একই টাকা দুইবার যোগ হবে না
 */
router.post("/:id/payments", async (req, res) => {
  try {
    const amount = round2(req.body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: "সঠিক টাকার পরিমাণ দিন" });
    }

    const method = String(req.body.method || "cash").trim().slice(0, 40) || "cash";
    const note = String(req.body.note || "").trim().slice(0, 200);

    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ error: "Order not found" });

    if (order.saleChannel !== "wholesale") {
      return res
        .status(400)
        .json({ error: "শুধু Wholesale অর্ডারে বাকি আদায় করা যায়।" });
    }
    if (STOCK_RELEASED_STATUSES.includes(order.status)) {
      return res.status(400).json({
        error: "Cancelled/Returned অর্ডারে নতুন পেমেন্ট নেওয়া যাবে না।",
      });
    }

    const paidNow = Number(order.paidAmount || 0);
    const due = wholesaleDue(order.total, paidNow);
    if (due <= 0) {
      return res.status(400).json({ error: "এই অর্ডারে কোনো বাকি নেই।" });
    }
    if (amount > due) {
      return res
        .status(400)
        .json({ error: `বাকি আছে ৳${due}, এর বেশি নেওয়া যাবে না।` });
    }

    const actor = actorFromAdmin(req.admin);
    const newPaid = round2(paidNow + amount);

    const updated = await Order.findOneAndUpdate(
      { _id: order._id, saleChannel: "wholesale", paidAmount: paidNow },
      {
        $set: {
          paidAmount: newPaid,
          paymentStatus: wholesalePaymentStatus(order.total, newPaid),
        },
        $push: {
          payments: {
            amount,
            method,
            note,
            at: new Date(),
            byName: actor.name,
            byId: actor.id,
          },
        },
      },
      { new: true },
    );

    if (!updated) {
      return res.status(409).json({
        error: "অর্ডারটি এইমাত্র অন্য জায়গা থেকে বদলেছে। রিফ্রেশ করে আবার চেষ্টা করুন।",
      });
    }

    // ⚠️ { order } wrapper — manual-courier/return route-এর মতোই (admin hook-এর applyOrderUpdate)
    res.json({ order: updated });
  } catch (err) {
    console.error("❌ Failed to collect wholesale payment:", err);
    res.status(400).json({ error: err?.message || "পেমেন্ট সেভ করা যায়নি" });
  }
});

/**
 * ================================
 * 🏭 WHOLESALE: ভুল পেমেন্ট এন্ট্রি Reverse
 * DELETE /admin/orders/:id/payments/:paymentId
 * ================================
 * এন্ট্রি মোছা হয় না (হিসাবের ট্রেইল থাকে) — "reversed" চিহ্নিত হয় এবং
 * paidAmount থেকে বাদ যায়। শুধু শপ owner/admin পারবে, staff নয়।
 */
router.delete("/:id/payments/:paymentId", async (req, res) => {
  try {
    if (!isOwnerAdmin(req.admin)) {
      return res
        .status(403)
        .json({ error: "পেমেন্ট এন্ট্রি Reverse করতে পারবে শুধু শপ owner/admin।" });
    }

    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ error: "Order not found" });

    if (order.saleChannel !== "wholesale") {
      return res.status(400).json({ error: "শুধু Wholesale অর্ডারের জন্য।" });
    }

    const entry = (order.payments || []).find(
      (p) => String(p._id) === String(req.params.paymentId),
    );
    if (!entry) return res.status(404).json({ error: "পেমেন্ট এন্ট্রি পাওয়া যায়নি" });
    if (entry.reversed) {
      return res.status(400).json({ error: "এই এন্ট্রি আগেই Reverse করা হয়েছে।" });
    }

    const actor = actorFromAdmin(req.admin);
    const paidNow = Number(order.paidAmount || 0);
    const newPaid = Math.max(0, round2(paidNow - Number(entry.amount || 0)));

    const updated = await Order.findOneAndUpdate(
      {
        _id: order._id,
        paidAmount: paidNow,
        payments: {
          $elemMatch: { _id: entry._id, reversed: { $ne: true } },
        },
      },
      {
        $set: {
          paidAmount: newPaid,
          paymentStatus: wholesalePaymentStatus(order.total, newPaid),
          "payments.$.reversed": true,
          "payments.$.reversedAt": new Date(),
          "payments.$.reversedByName": actor.name,
        },
      },
      { new: true },
    );

    if (!updated) {
      return res.status(409).json({
        error: "অর্ডারটি এইমাত্র অন্য জায়গা থেকে বদলেছে। রিফ্রেশ করে আবার চেষ্টা করুন।",
      });
    }

    res.json({ order: updated });
  } catch (err) {
    console.error("❌ Failed to reverse wholesale payment:", err);
    res.status(400).json({ error: err?.message || "Reverse করা যায়নি" });
  }
});

/**
 * ================================
 * DELETE order (ADMIN)
 * ================================
 */
router.delete("/:id", async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ error: "Order not found" });

    const blockReason = deleteBlockReason(order);
    if (blockReason) {
      return res.status(400).json({ error: blockReason, code: "DELETE_BLOCKED" });
    }

    if (order.promo?.promoId) {
      try {
        await releasePromoUsage({ promoId: order.promo.promoId, orderId: order._id });
      } catch (promoReleaseErr) {
        console.error("❌ Failed to release promo usage on delete:", promoReleaseErr);
      }
    }

    // ✅ hard-delete এর বদলে Trash এ move — 3 দিন পর auto-purge হবে,
    // এর মাঝে Trash থেকে restore করা যাবে।
    await moveToTrash("Order", order);

    res.json({ message: "Order moved to Trash" });
  } catch (err) {
    console.error("❌ Failed to delete order:", err);
    res.status(500).json({
      error: "Failed to delete order",
      details: err.message,
    });
  }
});

export default router;
