import generateToken from "../../utils/auth/generateToken.js";
import Admin from "../../src/models/Admin.js";
import {
  buildSuspendedShopResponse,
  getAdminShopAccess,
} from "../../src/utils/adminShopAccess.js";
import {
  getAdminHostFromReq,
  isRecognizedAdminHost,
  RETIRED_ADMIN_HOST_RESPONSE,
  resolveShopForAdminRequest,
} from "../../src/tenancy/adminHostResolver.js";
import { UAParser } from "ua-parser-js";
import geoip from "geoip-lite";

async function trackLogin(admin, req) {
  try {
    const ip =
      req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
      req.socket?.remoteAddress ||
      req.ip ||
      "";

    const uaString = req.headers["user-agent"] || "";
    const parser = new UAParser(uaString);
    const ua = parser.getResult();

    const deviceType =
      ua.device.type === "mobile"
        ? "Mobile"
        : ua.device.type === "tablet"
          ? "Tablet"
          : "PC";

    const geo = ip ? geoip.lookup(ip) : null;

    admin.lastLoginAt = new Date();
    admin.lastLoginIp = ip;
    admin.lastLoginDevice = deviceType;
    admin.lastLoginOS = `${ua.os.name || ""} ${ua.os.version || ""}`.trim();
    admin.lastLoginBrowser =
      `${ua.browser.name || ""} ${ua.browser.version || ""}`.trim();
    admin.lastLoginUA = uaString;

    if (geo) {
      admin.lastLoginLocation = {
        country: geo.country,
        city: geo.city,
        region: geo.region,
        lat: geo.ll?.[0],
        lon: geo.ll?.[1],
      };
    }

    await admin.save();
  } catch (trackingError) {
    console.error("Admin login tracking error:", trackingError);
  }
}

async function loginByPortal(
  req,
  res,
  { allowedRoles, wrongPortalMessage, errorType, cookieName, lockToHostShop = false }
) {
  try {
    const { email, password } = req.body || {};

    // ✅ সরানো/বদলানো পুরনো admin domain থেকে লগইন বন্ধ
    if (lockToHostShop && !(await isRecognizedAdminHost(getAdminHostFromReq(req)))) {
      return res.status(403).json(RETIRED_ADMIN_HOST_RESPONSE);
    }

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "ইমেইল এবং পাসওয়ার্ড দুটোই দিতে হবে।",
        errorType: "MISSING_CREDENTIALS",
      });
    }

    const admin = await Admin.findOne({
      email: email.toLowerCase().trim(),
    });

    // একই generic response রাখলে account enumeration ঝুঁকি কমে।
    if (!admin) {
      return res.status(401).json({
        success: false,
        message: "ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।",
        errorType: "INVALID_CREDENTIALS",
      });
    }

    const isMatch = await admin.matchPassword(password);

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।",
        errorType: "INVALID_CREDENTIALS",
      });
    }

    if (!allowedRoles.includes(admin.role)) {
      return res.status(403).json({
        success: false,
        message: wrongPortalMessage,
        errorType,
      });
    }

    if (admin.status !== "active") {
      res.clearCookie(cookieName, { path: "/" });
      return res.status(403).json({
        success: false,
        message: "এই Admin অ্যাকাউন্টটি বর্তমানে সক্রিয় নয়।",
        errorType: "ADMIN_SUSPENDED",
      });
    }

    // Shop admin/staff must have at least one existing, usable shop.
    // Deleted shops remain blocked, while suspended shops return a generic
    // notice. The suspension reason is kept private to the Super Admin panel.
    if (admin.role !== "superadmin") {
      const shopAccess = await getAdminShopAccess(admin);

      // ✅ শপের নিজস্ব admin ডোমেইন (admin.<domain>) থেকে লগইন — শুধু সেই
      // শপের admin/staff ঢুকতে পারবে, অন্য শপের অ্যাকাউন্ট না।
      const hostShop = lockToHostShop
        ? await resolveShopForAdminRequest(req)
        : null;
      if (hostShop) {
        const hostShopId = String(hostShop._id);
        const assigned = shopAccess.assignedShops.some(
          (shop) => String(shop._id) === hostShopId,
        );
        if (!assigned) {
          res.clearCookie(cookieName, { path: "/" });
          return res.status(403).json({
            success: false,
            message: `এই অ্যাকাউন্টটি "${hostShop.name}" শপের সাথে যুক্ত নয়। আপনার নিজের শপের admin লিংক থেকে লগইন করুন।`,
            errorType: "WRONG_SHOP_PORTAL",
          });
        }
        if (!shopAccess.usableShopIds.includes(hostShopId)) {
          res.clearCookie(cookieName, { path: "/" });
          const blockedShop =
            shopAccess.suspendedShops.find(
              (shop) => String(shop._id) === hostShopId,
            ) || hostShop;
          return res.status(403).json(buildSuspendedShopResponse(blockedShop));
        }
      }

      if (shopAccess.usableShopIds.length === 0) {
        res.clearCookie(cookieName, { path: "/" });

        if (shopAccess.primarySuspendedShop) {
          return res
            .status(403)
            .json(buildSuspendedShopResponse(shopAccess.primarySuspendedShop));
        }

        return res.status(403).json({
          success: false,
          message: "এই অ্যাকাউন্টে কোনো সক্রিয় শপ assign করা নেই।",
          errorType: "NO_ACTIVE_SHOP",
        });
      }
    }

    const token = generateToken(admin);

    res.cookie(cookieName, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    // ⚡ লগইন-ট্র্যাকিং (device/location সেভ) রেসপন্সের পথে আটকে রাখা হয় না —
    // background-এ চলে; trackLogin নিজেই সব error ধরে লগ করে
    trackLogin(admin, req);

    return res.status(200).json({
      success: true,
      message: "লগইন সফল হয়েছে।",
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
      },
    });
  } catch (err) {
    console.error("Admin login error:", err);

    return res.status(500).json({
      success: false,
      message: "সার্ভারে অপ্রত্যাশিত সমস্যা হয়েছে।",
      errorType: "SERVER_ERROR",
      details: process.env.NODE_ENV === "production" ? undefined : err.message,
    });
  }
}

// Shop admin/staff portal login: /login
export const loginAdmin = (req, res) =>
  loginByPortal(req, res, {
    allowedRoles: ["admin", "staff"],
    wrongPortalMessage:
      "Super Admin অ্যাকাউন্ট দিয়ে এখানে লগইন করা যাবে না। Super Admin Login ব্যবহার করুন।",
    errorType: "SUPER_ADMIN_PORTAL_REQUIRED",
    cookieName: "admin_token",
    lockToHostShop: true,
  });

// Super admin portal login: /super-admin/login
// ✅ আলাদা cookie name ("super_admin_token") — admin আর super-admin app
// দুটোই localhost-এ আলাদা পোর্টে চলে কিন্তু একই domain শেয়ার করে বলে
// cookie port-scoped হয় না। একই নামের cookie হলে super-admin panel-এ
// লগইন করা থাকলে সেই session admin panel-এও "leak" করত এবং সেখানকার
// proxy জোর করে ব্যবহারকারীকে super-admin app-এ ফেরত পাঠিয়ে দিত।
export const loginSuperAdmin = (req, res) =>
  loginByPortal(req, res, {
    allowedRoles: ["superadmin"],
    wrongPortalMessage:
      "এই লগইনটি শুধু Super Admin-এর জন্য। Shop Admin Login ব্যবহার করুন।",
    errorType: "ADMIN_PORTAL_REQUIRED",
    cookieName: "super_admin_token",
  });
