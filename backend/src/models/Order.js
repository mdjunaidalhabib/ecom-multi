import mongoose from "mongoose";
import Counter from "./Counter.js";
import tenantPlugin from "../tenancy/tenantPlugin.js";
import { getCurrentShopId } from "../tenancy/shopContext.js";

const orderSchema = new mongoose.Schema(
  {
    // ✅ Multi-tenant: এই অর্ডার কোন শপের
    shopId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Shop",
      required: true,
      index: true,
    },

    /* ===========================
       ✅ ORDER NUMBER (auto-increment, human-readable, PER SHOP)
       - Separate from Mongo's _id
       - Used on invoice/receipt instead of the ObjectId
       - Sequential per shop: 1001, 1002, 1003, ...
    ============================ */
    orderNumber: { type: Number, index: true },

    /* ===========================
       ✅ SALE CHANNEL
       - "online": ওয়েবসাইট/ডেলিভারি অর্ডার (billing info বাধ্যতামূলক)
       - "offline": দোকানে সামনাসামনি বিক্রি (billing info ঐচ্ছিক)
       - "wholesale": পাইকারি বিক্রি — হিসাব আলাদা, বাকি (due) ট্র্যাক হয়
         (নাম + ফোন বাধ্যতামূলক, ডেলিভারি চার্জ নেই, paidAmount/payments আছে)
    ============================ */
    saleChannel: {
      type: String,
      enum: ["online", "offline", "wholesale"],
      default: "online",
      index: true,
    },

    /* ===========================
       ✅ ITEMS
    ============================ */
    items: [
      {
        productId: { type: String, required: true },
        name: { type: String, default: "" },
        price: { type: Number, default: 0 },
        qty: { type: Number, default: 1 },
        image: { type: String, default: "" },

        // ✅ Optional but useful
        color: { type: String, default: null },
        stock: { type: Number, default: 0 },
      },
    ],

    /* ===========================
       ✅ TOTALS
    ============================ */
    subtotal: { type: Number, required: true },
    deliveryCharge: { type: Number, required: true, default: 120 },
    discount: { type: Number, default: 0 },
    total: { type: Number, required: true },

    /* ===========================
       ✅ BILLING
    ============================ */
    billing: {
      // ✅ Offline (in-store) sale-এ billing info ঐচ্ছিক, তাই schema-level
      // required সরানো হয়েছে — online checkout-এ route-level validation
      // (public/order.routes.js, admin/order.admin.routes.js) বাধ্যতামূলক রাখে।
      name: { type: String, default: "" },
      phone: { type: String, default: "" },
      address: { type: String, default: "" },
      note: { type: String, default: "" },
    },

    /* ===========================
       ✅ OPTIONAL META
    ============================ */
    promoCode: { type: String, default: null },
    promo: {
      promoId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Promo",
        default: null,
      },
      code: { type: String, default: null },
      title: { type: String, default: "" },
      discountType: { type: String, default: null },
      discountValue: { type: Number, default: 0 },
      eligibleSubtotal: { type: Number, default: 0 },
      discountAmount: { type: Number, default: 0 },
      shippingDiscount: { type: Number, default: 0 },
    },
    userId: { type: String, default: null },

    /* ===========================
       ✅ WHO CREATED THIS ORDER
       (User checkout / Admin panel)
    ============================ */
    createdBy: {
      type: String,
      enum: ["user", "admin"],
      default: "user",
      index: true,
    },
    createdByName: { type: String, default: null },
    createdById: { type: String, default: null },

    /* ===========================
       ✅ PAYMENT
       - paymentMethod is now a free-form string: "cod" or the
         PaymentMethod name (e.g. "bKash", "Nagad", "Rocket") since
         admin can add/remove methods dynamically.
    ============================ */
    paymentMethod: {
      type: String,
      default: "cod",
      trim: true,
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "failed"],
      default: "pending",
      index: true,
    },

    // ✅ Manual mobile-banking verification details (bKash/Nagad/etc.)
    // Filled only when paymentMethod !== "cod"
    paymentDetails: {
      methodId: { type: mongoose.Schema.Types.ObjectId, default: null },
      methodName: { type: String, default: null }, // snapshot, in case method is later renamed/deleted
      senderNumber: { type: String, default: null },
      transactionId: {
        type: String,
        default: null,
        uppercase: true,
        trim: true,
      },
    },

    // ✅ Admin panel-এর "Payments > Verified / TrxID" লিস্ট থেকে "Remove"
    // চাপলে Order নিজে delete/trash না করে শুধু এই flag true করা হয় —
    // Order (এবং তার accounting/history value) অক্ষত থাকে, Orders পেজে
    // ঠিক আগের মতোই দেখা যায়, শুধু Payments history-তে আর দেখানো হয় না।
    hiddenFromPaymentsView: { type: Boolean, default: false },

    /* ===========================
       ✅ WHOLESALE DUE TRACKING
       - শুধু saleChannel === "wholesale" অর্ডারে ব্যবহৃত হয়
       - বাকি (due) আলাদা করে সংরক্ষণ করা হয় না — সবসময় হিসাব হয়:
         due = max(0, total - paidAmount)  (total এডিট হলেও ভুল হয় না)
       - payments: প্রতিটা টাকা আদায়ের লগ (কখনো মোছা হয় না, শুধু ভুল
         এন্ট্রি "reverse" করা যায় — তখন paidAmount থেকে বিয়োগ হয়)
       - paymentStatus এখানে derived: due == 0 হলে "paid", নাহলে "pending"
    ============================ */
    paidAmount: { type: Number, default: 0, min: 0 },
    payments: [
      {
        amount: { type: Number, required: true, min: 0 },
        method: { type: String, default: "cash", trim: true },
        note: { type: String, default: "" },
        at: { type: Date, default: Date.now },
        byName: { type: String, default: null },
        byId: { type: String, default: null },
        // ভুল এন্ট্রি হলে মোছা হয় না — reversed চিহ্নিত হয়, paidAmount থেকে বাদ যায়
        reversed: { type: Boolean, default: false },
        reversedAt: { type: Date, default: null },
        reversedByName: { type: String, default: null },
      },
    ],

    /* ===========================
       ✅ ORDER STATUS
    ============================ */
    status: {
      type: String,
      enum: ["pending", "confirmed", "shipped", "delivered", "cancelled", "returned"],
      default: "pending",
      index: true,
    },

    /* ===========================
       ✅ STATUS HISTORY (AUDIT LOG)
       - প্রতিটা status পরিবর্তন এখানে append হয় (কখনো edit/delete হয় না)
       - কে, কখন, কেন পরিবর্তন করেছে — হিসাব গরমিল হলে trace করার জন্য
       - Undo/Reopen এখান থেকেই বের করে অর্ডার আগে কোন status-এ ছিল
       - সব লেখা হয় services/orderStatusService.js থেকে
    ============================ */
    statusHistory: [
      {
        _id: false,
        from: { type: String, default: null },
        to: { type: String, required: true },
        // create | status_change | revert | return | edit
        action: { type: String, default: "status_change" },
        reason: { type: String, default: "" },
        // admin | staff | superadmin | customer | courier | system
        byType: { type: String, default: "system" },
        byId: { type: String, default: null },
        byName: { type: String, default: null },
        at: { type: Date, default: Date.now },
      },
    ],

    /* ===========================
       ✅ RETURN INFO (delivered → returned)
       - পণ্য ফেরত এলে stock ফেরত যায়, refund এখানে রেকর্ড থাকে
       - আসল delivered রেকর্ড মোছা হয় না — শুধু status "returned" হয়
    ============================ */
    returnInfo: {
      reason: { type: String, default: null },
      refundAmount: { type: Number, default: null },
      returnedAt: { type: Date, default: null },
      returnedByName: { type: String, default: null },
    },

    /* ===========================
       ✅ COURIER INFO (OPTION–B)
    ============================ */
    courier: {
      provider: { type: String, default: null },
      trackingId: { type: String, default: null },
      consignmentId: { type: String, default: null },
      status: { type: String, default: null },
      codAmountSent: { type: Number, default: null },
      // ✅ ম্যানুয়ালি (অ্যাপের বাইরে) কুরিয়ারে পাঠানো অর্ডার — API sync/live tracking হবে না
      manual: { type: Boolean, default: false },
      // ✅ ম্যানুয়াল অর্ডারে আসল Tracking ID এখনো বসানো হয়নি (পরে এডিট করে বসানো যাবে)
      idPending: { type: Boolean, default: false },
      note: { type: String, default: null },
      rawResponse: { type: mongoose.Schema.Types.Mixed, default: null },
      sentAt: { type: Date, default: null },
    },

    /* ===========================
       ✅ COURIER FRAUD CHECK (snapshot)
       - কাস্টমারের ফোন নাম্বারের কুরিয়ার ডেলিভারি হিস্ট্রি + এই শপের
         আগের অর্ডার মিলিয়ে risk — অর্ডার লিস্টে badge দেখানোর জন্য
         এখানে ছোট একটা snapshot রাখা হয় (প্রতিবার API কল না করে)
       - পূর্ণ রিপোর্ট: GET /admin/fraud-check/orders/:id
       - লেখা হয় শুধু services/fraudCheckService.js থেকে
    ============================ */
    fraudCheck: {
      // new | low | medium | high
      level: { type: String, default: null },
      // 0–100 (বেশি = নিরাপদ), ডেটা না থাকলে null
      score: { type: Number, default: null },
      courierTotal: { type: Number, default: 0 },
      courierSuccess: { type: Number, default: 0 },
      courierCancelled: { type: Number, default: 0 },
      // courierTotal + শুধু-হার-দেওয়া কুরিয়ারের (SteadFast) আনুমানিক পার্সেল
      courierApprox: { type: Number, default: 0 },
      courierRatio: { type: Number, default: 0 },
      // BD Courier-এ মার্চেন্টদের ফ্রড রিপোর্টের সংখ্যা
      courierReports: { type: Number, default: 0 },
      shopDelivered: { type: Number, default: 0 },
      shopCancelled: { type: Number, default: 0 },
      // কুরিয়ার API কল করা যায়নি (key নেই/এরর) — শুধু শপের হিস্ট্রি থেকে হিসাব
      partial: { type: Boolean, default: false },
      checkedAt: { type: Date, default: null },
    },

    /* ===========================
       ✅ LEGACY FIELD FOR COMPATIBILITY
    ============================ */
    trackingId: { type: String, default: null },
    cancelReason: { type: String, default: null },
  },
  { timestamps: true },
);

// ✅ Speeds up duplicate-TrxID lookup during checkout (fraud check)
orderSchema.index({
  "paymentDetails.methodName": 1,
  "paymentDetails.transactionId": 1,
});

// ✅ orderNumber শুধু নিজের শপের মধ্যেই unique (দুই শপে #1001 দুইটাই থাকতে পারবে)
orderSchema.index({ shopId: 1, orderNumber: 1 }, { unique: true });

// ✅ Speeds up default admin sort (newest first) as order volume grows
orderSchema.index({ shopId: 1, createdAt: -1 });

// ✅ Tenant plugin আগে বসানো হচ্ছে যাতে নিচের orderNumber hook চলার আগেই
// this.shopId বসানো থাকে (request context থেকে, যদি already সেট না থাকে)
orderSchema.plugin(tenantPlugin);

// ✅ Pre-save hook to auto-increment orderNumber safely, PER SHOP
// (same Counter-based pattern already used for User.userId, but keyed by shop)
//
// If the Counter's `seq` ever falls behind the orders that actually exist
// for this shop (e.g. admin deliberately lowered the starting serial from
// Settings → Order Number with `force`, or an old order was restored),
// a plain $inc can re-generate a number that's already in use. We do NOT
// silently skip past it — the admin owns that numbering — so instead we
// roll the counter back (the number stays available) and block the save
// with a clear, actionable message: delete the conflicting order, or go
// fix the starting serial in Settings → Order Number, then retry.
orderSchema.pre("save", async function (next) {
  if (
    this.isNew &&
    (this.orderNumber === undefined || this.orderNumber === null)
  ) {
    const shopId = this.shopId || getCurrentShopId();
    const counterName = `orderNumber:${shopId}`;
    const OrderModel = this.constructor;

    let counter;
    try {
      counter = await Counter.findOneAndUpdate(
        { name: counterName },
        { $inc: { seq: 1 } },
        { new: true, upsert: true },
      );
    } catch (e) {
      // counter itself failed — still let the order save with a fallback number
      this.orderNumber = Date.now();
      return next();
    }

    const candidate = counter?.seq ?? 1001;

    let clash;
    try {
      clash = await OrderModel.exists({ shopId, orderNumber: candidate });
    } catch (e) {
      // lookup failed — don't block the order over this, just assign the number
      this.orderNumber = candidate;
      return next();
    }

    if (clash) {
      await Counter.updateOne(
        { name: counterName },
        { $inc: { seq: -1 } },
      ).catch(() => {});

      return next(
        new Error(
          `Order number #${candidate} আগে থেকেই একটি অর্ডারে ব্যবহৃত আছে। এই নাম্বারের পুরনো অর্ডারটি Delete করুন, অথবা Settings → Order Number-এ গিয়ে সঠিক Serial নাম্বার বসান — তারপর আবার Create Order করুন।`,
        ),
      );
    }

    this.orderNumber = candidate;
  }
  next();
});

const Order = mongoose.models.Order || mongoose.model("Order", orderSchema);
export default Order;
