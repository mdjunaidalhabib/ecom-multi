import express from "express";
import Order from "../../models/Order.js";
import Product from "../../models/Product.js";
import DeliveryCharge from "../../models/DeliveryCharge.js";
import PaymentMethod from "../../models/PaymentMethod.js";
import {
  buildPricedOrderItemsFromDB,
  calculateItemsSubtotal,
} from "../../services/orderPricingService.js";
import {
  validatePromoForOrder,
  reservePromoUsage,
  releasePromoUsage,
} from "../../services/promoService.js";
import { updateInventoryForItems } from "../../services/inventoryService.js";
import {
  buildHistoryEntry,
  changeOrderStatus,
  sendOrderStatusError,
} from "../../services/orderStatusService.js";
import { resolveAuthedCustomer } from "../../auth/resolveAuthedCustomer.js";
import { scheduleOrderFraudCheck } from "../../services/fraudCheckService.js";

// ✅ correct relative path
import { getOrderMailSendSettings } from "../../../utils/mail/index.js";
import { sendAdminOrderEmail } from "../../../utils/mail/index.js";
import { logMailReport } from "../../../utils/mail/index.js";

const router = express.Router();

/* ---------------- Helpers ---------------- */

const toNumber = (val, fallback = 0) => {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * ✅ paymentMethod এখন dynamic (bKash/Nagad/Rocket/...)।
 * "cod" ছাড়া অন্য যেকোনো ভ্যালুকে DB-তে থাকা active PaymentMethod-এর
 * নামের সাথে case-insensitive মিলিয়ে verify করা হয় — যাতে ভুয়া/arbitrary
 * মেথড নাম দিয়ে অর্ডার তৈরি করা না যায়।
 */
const resolvePaymentMethod = async (method) => {
  const raw = String(method || "cod").trim();

  if (!raw || raw.toLowerCase() === "cod") {
    return { paymentMethod: "cod", methodDoc: null };
  }

  const methodDoc = await PaymentMethod.findOne({
    active: true,
    name: new RegExp(`^${raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
  });

  if (!methodDoc) return { paymentMethod: null, methodDoc: null };

  return { paymentMethod: methodDoc.name, methodDoc };
};

// ✅ bKash-স্টাইল TrxID: সাধারণত 8-15 ক্যারেক্টার alphanumeric
const isValidTrxId = (id) => /^[A-Za-z0-9]{6,20}$/.test(String(id || ""));
const isValidSenderNumber = (num) => /^01[3-9]\d{8}$/.test(String(num || ""));

/**
 * ✅ DB থেকে Latest delivery fee fetch
 */
const getDeliveryFeeFromDB = async () => {
  try {
    const charge = await DeliveryCharge.findOne().sort({ createdAt: -1 });
    const fee = toNumber(charge?.fee, 0);
    return fee;
  } catch (err) {
    console.error("❌ DeliveryCharge DB Fetch Error:", err);
    return 0;
  }
};

/**
 * ✅ Free Delivery Check
 * cart-এর সবগুলো আইটেম যদি admin থেকে "Free Delivery" মার্ক করা
 * থাকে (Product.freeDelivery === true) — তাহলেই পুরো অর্ডারের
 * delivery charge 0 (জিরো) হবে। একটা আইটেমও non-free-delivery
 * হলে সম্পূর্ণ ডেলিভারি চার্জ প্রযোজ্য হবে।
 */
const isEntireCartFreeDelivery = async (items) => {
  try {
    const ids = [
      ...new Set(
        (Array.isArray(items) ? items : [])
          .map((it) => it?.productId)
          .filter(Boolean),
      ),
    ];
    if (!ids.length) return false;

    const totalCount = ids.length;

    const freeCount = await Product.countDocuments({
      _id: { $in: ids },
      freeDelivery: true,
    });

    // ✅ সবগুলো (ইউনিক) প্রোডাক্টই ফ্রি ডেলিভারি হলে তবেই true
    return freeCount === totalCount;
  } catch (err) {
    console.error("❌ Free delivery check failed:", err);
    return false;
  }
};

/* ---------------- Routes ---------------- */

/**
 * @route   POST /api/orders
 * @desc    ✅ Create new order + stock update + Admin Email
 *          ✅ DeliveryCharge DB driven
 */
router.post("/", async (req, res) => {
  try {
    const {
      items,
      billing,
      promoCode,
      paymentMethod,
      paymentStatus,
      paymentDetails,
    } = req.body;

    // ✅ কে অর্ডার করছে সেটা client-supplied body.userId থেকে না, verified
    // JWT থেকে বের করা হয় — নাহলে যেকোনো userId পাঠিয়ে অন্যের নামে অর্ডার
    // বসানো যেত। token না থাকলে/অবৈধ হলে guest order (userId: null)।
    const authedCustomer = await resolveAuthedCustomer(req);
    const userId = authedCustomer?.userId ?? null;

    // ✅ Validation
    if (!items?.length) {
      return res.status(400).json({
        error: "প্রয়োজনীয় তথ্য প্রদান করা হয়নি (Missing fields)",
      });
    }

    if (!billing?.name || !billing?.phone || !billing?.address) {
      return res.status(400).json({
        error: "Billing তথ্য সম্পূর্ণ নয় (name/phone/address required)",
      });
    }

    // ✅ Never trust frontend price/subtotal. Rebuild every item from DB using
    // productId + color, then calculate subtotal from those DB prices.
    let trustedItems;
    try {
      trustedItems = await buildPricedOrderItemsFromDB(items);
    } catch (pricingErr) {
      return res.status(pricingErr?.statusCode || 400).json({
        error: pricingErr?.message || "Invalid order items",
      });
    }

    // ✅ Payment method resolve (dynamic: cod / bKash / Nagad / ...)
    const { paymentMethod: normalizedPaymentMethod, methodDoc } =
      await resolvePaymentMethod(paymentMethod);

    if (!normalizedPaymentMethod) {
      return res.status(400).json({
        error: "এই পেমেন্ট মেথডটি এখন সাপোর্টেড নয়। পেজ রিফ্রেশ করে আবার চেষ্টা করুন।",
      });
    }

    // ✅ Non-COD হলে sender number + TrxID বাধ্যতামূলক
    let finalPaymentDetails = null;
    if (normalizedPaymentMethod !== "cod") {
      const senderNumber = String(paymentDetails?.senderNumber || "").trim();
      const transactionId = String(paymentDetails?.transactionId || "")
        .trim()
        .toUpperCase();

      if (!isValidSenderNumber(senderNumber)) {
        return res.status(400).json({
          error: "সঠিক sender মোবাইল নম্বর দিন (যে নম্বর থেকে টাকা পাঠিয়েছেন)।",
        });
      }

      if (!isValidTrxId(transactionId)) {
        return res.status(400).json({
          error: "সঠিক Transaction ID (TrxID) দিন।",
        });
      }

      // ✅ Duplicate TrxID protection (একই মেথডে একই TrxID দিয়ে বারবার অর্ডার আটকানো)
      const duplicate = await Order.findOne({
        "paymentDetails.methodName": normalizedPaymentMethod,
        "paymentDetails.transactionId": transactionId,
        status: { $ne: "cancelled" },
      });

      if (duplicate) {
        return res.status(409).json({
          error:
            "এই Transaction ID দিয়ে ইতিমধ্যে একটি অর্ডার আছে। সঠিক TrxID টি আবার চেক করুন।",
        });
      }

      finalPaymentDetails = {
        methodId: methodDoc?._id || null,
        methodName: normalizedPaymentMethod,
        senderNumber,
        transactionId,
      };
    }

    // ✅ DeliveryCharge DB driven
    const baseDeliveryFee = await getDeliveryFeeFromDB();

    // ✅ যদি cart-এ কোনো Free Delivery প্রোডাক্ট থাকে → চার্জ 0
    const isFreeDelivery = await isEntireCartFreeDelivery(trustedItems);
    const DELIVERY_CHARGE = isFreeDelivery ? 0 : baseDeliveryFee;

    // ✅ backend-safe total calculation from DB-authoritative item prices
    const calculatedSubtotal = calculateItemsSubtotal(trustedItems);

    // ✅ Frontend sends only promoCode. Backend validates the campaign and
    // recalculates every discount from trusted product/variant prices.
    let promoValidation = null;
    if (String(promoCode || "").trim()) {
      try {
        promoValidation = await validatePromoForOrder({
          code: promoCode,
          items: trustedItems,
          subtotal: calculatedSubtotal,
          deliveryCharge: DELIVERY_CHARGE,
          userId,
          phone: billing.phone,
          paymentMethod: normalizedPaymentMethod,
        });
      } catch (promoErr) {
        return res.status(promoErr?.statusCode || 400).json({
          error: promoErr?.message || "Promo code is not valid",
          code: promoErr?.code || "PROMO_INVALID",
        });
      }
    }

    const calculatedDiscount = promoValidation?.discountAmount || 0;
    const finalDeliveryCharge =
      promoValidation?.finalDeliveryCharge ?? DELIVERY_CHARGE;
    const calculatedTotal = Math.max(
      0,
      calculatedSubtotal + finalDeliveryCharge - calculatedDiscount,
    );

    // ✅ SAVE ORDER
    const order = new Order({
      items: trustedItems,
      subtotal: calculatedSubtotal,
      deliveryCharge: finalDeliveryCharge,
      discount: calculatedDiscount,
      total: calculatedTotal,
      billing: {
        name: billing.name,
        phone: billing.phone,
        address: billing.address,
        note: billing.note || "",
      },
      promoCode: promoValidation?.promo?.code || null,
      promo: promoValidation
        ? {
            promoId: promoValidation.promo._id,
            code: promoValidation.promo.code,
            title: promoValidation.promo.title || "",
            discountType: promoValidation.promo.discountType,
            discountValue: promoValidation.promo.discountValue || 0,
            eligibleSubtotal: promoValidation.eligibleSubtotal,
            discountAmount: promoValidation.discountAmount,
            shippingDiscount: promoValidation.shippingDiscount,
          }
        : undefined,
      userId: userId || null,
      paymentMethod: normalizedPaymentMethod,
      paymentStatus: "pending",
      paymentDetails: finalPaymentDetails,
      status: "pending",
      statusHistory: [
        buildHistoryEntry({
          from: null,
          to: "pending",
          action: "create",
          actor: {
            type: "customer",
            id: userId || null,
            name: billing.name || "Customer",
          },
        }),
      ],
    });

    const savedOrder = await order.save();

    // ✅ Atomic global-limit reservation. If another checkout used the last
    // available slot at the same time, this order is rolled back.
    if (promoValidation) {
      try {
        await reservePromoUsage({
          validation: promoValidation,
          order: savedOrder,
          userId,
          phone: billing.phone,
        });
      } catch (promoReserveErr) {
        await Order.findByIdAndDelete(savedOrder._id);
        return res.status(promoReserveErr?.statusCode || 400).json({
          error:
            promoReserveErr?.message ||
            "Promo usage could not be reserved",
          code: promoReserveErr?.code || "PROMO_LIMIT_REACHED",
        });
      }
    }

    /* ✅✅ STRICT INVENTORY UPDATE
       - If stock update fails => rollback order + return 400
    */
    try {
      await updateInventoryForItems(trustedItems, "decrease", {
        reason: "order",
        order: savedOrder,
        actor: {
          type: "customer",
          id: userId || null,
          name: billing.name || "Customer",
        },
      });
    } catch (stockErr) {
      console.error("❌ Stock/Sold Update Error:", stockErr);

      // ✅ rollback order so fake order not saved
      try {
        await Order.findByIdAndDelete(savedOrder._id);
        if (promoValidation) {
          await releasePromoUsage({
            promoId: promoValidation.promo._id,
            orderId: savedOrder._id,
          });
        }
      } catch (rbErr) {
        console.error("❌ Rollback failed:", rbErr);
      }

      return res.status(400).json({
        error:
          stockErr?.message || "Stock not available / Inventory update failed",
      });
    }

    // ✅ Admin Email Notify (DB settings)
    // Admin Email Notify (DB settings)
    try {
      const settings = await getOrderMailSendSettings();

      // DB তে active email খুঁজে বের করা
      const activeEmailObj = settings.emails.find((e) => e.active);
      const adminEmail = activeEmailObj?.email?.trim();

      if (adminEmail) {
        try {
          await sendAdminOrderEmail({
            to: adminEmail,
            orderId: `#${savedOrder.orderNumber}`,
            customerName: savedOrder?.billing?.name,
            customerPhone: savedOrder?.billing?.phone,
            address: savedOrder?.billing?.address,
            note: savedOrder?.billing?.note,
            items: savedOrder?.items,
            subtotal: savedOrder?.subtotal,
            deliveryCharge: savedOrder?.deliveryCharge,
            discount: savedOrder?.discount,
            total: savedOrder?.total,
            paymentMethod: savedOrder?.paymentMethod,
          });
          await logMailReport({
            to: adminEmail,
            purpose: "order_notification",
            subject: `New Order Received - #${savedOrder.orderNumber}`,
            meta: { orderId: savedOrder.orderNumber },
          });
        } catch (sendErr) {
          await logMailReport({
            to: adminEmail,
            purpose: "order_notification",
            subject: `New Order Received - #${savedOrder.orderNumber}`,
            status: "failed",
            error: sendErr.message,
            meta: { orderId: savedOrder.orderNumber },
          });
          throw sendErr;
        }
      } else {
        console.warn("⚠️ No active admin email set in DB");
      }
    } catch (mailErr) {
      console.error("❌ Admin Email Send Failed:", mailErr);
    }

    // 🛡️ কাস্টমারের কুরিয়ার হিস্ট্রি ব্যাকগ্রাউন্ডে চেক (রেসপন্স আটকায় না)
    scheduleOrderFraudCheck(savedOrder);

    return res.status(201).json(savedOrder);
  } catch (err) {
    console.error("❌ Failed to create order:", err);
    return res.status(500).json({ error: "অর্ডার তৈরি করতে ব্যর্থ হয়েছে।" });
  }
});

/**
 * @route   GET /api/orders/:id
 */
router.get("/:id", async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);

    if (!order) {
      return res.status(404).json({ error: "অর্ডারটি খুঁজে পাওয়া যায়নি।" });
    }

    return res.status(200).json(order);
  } catch (err) {
    console.error("❌ Error fetching order:", err);
    if (err.kind === "ObjectId") {
      return res.status(400).json({ error: "অর্ডার আইডি সঠিক নয়।" });
    }
    return res.status(500).json({ error: "সার্ভার এরর!" });
  }
});

/**
 * @route   GET /api/orders
 * @desc    ✅ লগইন করা কাস্টমারের নিজের order history — userId এখন query
 *          param থেকে না, verified JWT থেকে বের করা হয় (নাহলে userId=1,2,3...
 *          বসিয়ে যে কেউ অন্য কাস্টমারের নাম/ফোন/ঠিকানাসহ পুরো order history
 *          দেখে ফেলতে পারত, কারণ User.userId শপ-প্রতি ছোট sequential integer)।
 */
router.get("/", async (req, res) => {
  try {
    const authedCustomer = await resolveAuthedCustomer(req);
    if (!authedCustomer) {
      return res.status(401).json({ error: "লগইন প্রয়োজন।" });
    }
    const orders = await Order.find({ userId: authedCustomer.userId })
      .sort({ createdAt: -1 })
      .limit(100);
    return res.json(orders);
  } catch (err) {
    return res.status(500).json({ error: "অর্ডার লিস্ট লোড করা সম্ভব হয়নি।" });
  }
});

/**
 * @route   PUT /api/orders/:id
 * ✅ Cancel = Restock
 */
router.put("/:id", async (req, res) => {
  try {
    // ✅ শুধু লগইন করা কাস্টমার, শুধু নিজের অর্ডার — আগে order ID জানলেই
    // যে কেউ অন্যের অর্ডার cancel/ঠিকানা বদল করতে পারত, এমনকি
    // paymentStatus "paid" বসিয়ে Payment verification এড়িয়ে যেতে পারত।
    const authedCustomer = await resolveAuthedCustomer(req);
    if (!authedCustomer) {
      return res.status(401).json({ error: "লগইন প্রয়োজন।" });
    }

    let order = await Order.findById(req.params.id);
    if (
      !order ||
      !order.userId ||
      String(order.userId) !== String(authedCustomer.userId)
    ) {
      // অন্যের অর্ডার হলেও 404 — অর্ডারটা আছে কিনা সেটাও জানানো হয় না
      return res.status(404).json({ error: "অর্ডার পাওয়া যায়নি।" });
    }

    // ⚠️ paymentStatus ইচ্ছাকৃতভাবে নেওয়া হয় না — এটা শুধু Admin
    // (Payments > Verify) বদলাতে পারে।
    const { status, cancelReason, billing } = req.body;

    if (billing && order.status !== "pending") {
      return res.status(403).json({
        error: "অর্ডারটি ইতিমধ্যে প্রসেস হয়ে গেছে, এখন আর ঠিকানা বদলানো যাবে না। শপে যোগাযোগ করুন।",
      });
    }

    // ✅ Cancel -> Restock + promo release + history (ONLY if pending) —
    // orderStatusService এর মাধ্যমে, admin cancel-এর একই নিয়মে
    if (status === "cancelled") {
      if (order.status !== "pending") {
        return res.status(403).json({
          error: "অর্ডারটি ইতিমধ্যে প্রসেস হয়ে গেছে, ক্যানসেল করা সম্ভব নয়।",
        });
      }

      try {
        const result = await changeOrderStatus(order, "cancelled", {
          actor: {
            type: "customer",
            id: order.userId || null,
            name: order.billing?.name || "Customer",
          },
          reason: cancelReason || "Cancelled by user",
        });
        order = result.order;
      } catch (statusErr) {
        return sendOrderStatusError(res, statusErr, "অর্ডার আপডেট ব্যর্থ হয়েছে।");
      }
    } else if (status) {
      // ✅ Customer এর জন্য শুধু cancel-ই allowed (উপরে হ্যান্ডেল করা হয়েছে)।
      // অন্য যেকোনো status (confirmed/shipped/delivered) শুধু admin panel
      // থেকেই সেট করা যাবে — এখানে flow validation ছাড়া arbitrary status
      // সেট করতে দেওয়া একটা security hole ছিল, তাই বন্ধ করা হলো।
      return res.status(403).json({
        error: "এই status পরিবর্তন শুধু Admin Panel থেকেই করা যাবে।",
      });
    }

    if (billing) {
      order.billing = {
        ...order.billing,
        name: billing.name ?? order.billing.name,
        phone: billing.phone ?? order.billing.phone,
        address: billing.address ?? order.billing.address,
        note: billing.note ?? order.billing.note,
      };
    }

    if (order.isModified()) await order.save();

    return res.json(order);
  } catch (err) {
    console.error("❌ Order update error:", err);
    return res.status(500).json({ error: "অর্ডার আপডেট ব্যর্থ হয়েছে।" });
  }
});

export default router;
