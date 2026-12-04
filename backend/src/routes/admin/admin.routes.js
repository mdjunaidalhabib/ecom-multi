import express from "express";
import Admin from "../../models/Admin.js";

import upload from "../../../utils/r2/upload.js";
import { uploadToR2, deleteByKey } from "../../../utils/r2/r2Helpers.js";

import {
  protect,
  superAdminOnly,
} from "../../middlewares/adminAuthMiddleware.js";
import { getAdminShopAccess } from "../../utils/adminShopAccess.js";

import {
  loginAdmin,
  loginSuperAdmin,
  logoutAdmin,
} from "../../../controllers/auth/index.js";

const router = express.Router();

router.post("/login", loginAdmin);
router.post("/super-login", loginSuperAdmin);
router.post("/logout", logoutAdmin);

// ✅ VERIFY
router.get("/verify", protect, async (req, res) => {
  try {
    const freshAdmin = await Admin.findById(req.admin._id).select("-password");

    if (!freshAdmin) {
      return res.status(401).json({ message: "Admin not found" });
    }

    // ✅ একাধিক শপে assigned admin/staff-দের জন্য Header-এ শপ-সুইচার
    // দেখানোর জন্য এই admin এর ব্যবহারযোগ্য (active/trial) শপের তালিকা।
    // superadmin-এর নিজস্ব কোনো শপ থাকে না, তাই খালি array।
    let shops = [];
    if (freshAdmin.role !== "superadmin") {
      // protect middleware-এর scope মানা হয় — শপের নিজস্ব admin ডোমেইনে
      // শুধু সেই শপটাই আসে (শপ-সুইচার তখন লুকানো থাকে)
      const usableShops =
        req.usableShops || (await getAdminShopAccess(freshAdmin)).usableShops;
      shops = usableShops.map((s) => ({ id: String(s._id), name: s.name }));
    }

    res.json({
      message: "✅ Auth verified",
      admin: freshAdmin,
      shops,
      lockedShopId: req.lockedShopId || null,
    });
  } catch (error) {
    console.error("Verify Error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// ✅ GET PROFILE
router.get("/me", protect, async (req, res) => {
  try {
    res.json(req.admin);
  } catch (err) {
    console.error("Get Profile Error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// ✅ UPDATE PROFILE (🔥 FULL FIXED)
router.put("/me", protect, upload.single("avatar"), async (req, res) => {
  try {
    // 🔹 STEP 1: parse profile JSON safely
    let data = {};

    if (req.body.profile) {
      try {
        data = JSON.parse(req.body.profile);
      } catch (e) {
        console.error("Profile parse error:", e);
        data = {};
      }
    }

    const admin = await Admin.findById(req.admin._id);
    if (!admin) return res.status(404).json({ message: "Admin not found" });

    // 🔥 STEP 2: FIXED removeAvatar (support both places)
    const removeAvatar =
      req.body.removeAvatar === "true" || data.removeAvatar === "true";

    if (removeAvatar && admin.avatarPublicId) {
      await deleteByKey(admin.avatarPublicId);

      admin.avatar = "";
      admin.avatarPublicId = "";
    }

    // 🔥 STEP 3: upload new avatar
    if (req.file) {
      // old image delete
      if (admin.avatarPublicId) {
        await deleteByKey(admin.avatarPublicId);
      }

      const uploaded = await uploadToR2(req.file, "admin_avatars");

      admin.avatar = uploaded.url;
      admin.avatarPublicId = uploaded.key;
    }

    // 🔹 STEP 4: update fields
    if (data.name !== undefined) admin.name = data.name;

    // 🔥 FIX: username field-এ unique+sparse index থাকলেও sparse শুধু
    // পুরোপুরি missing/undefined field-কেই ignore করে — empty string ("")
    // কে না। কিন্তু client সবসময় username: admin.username || "" পাঠায় (যে
    // admin কখনো username set করেনি তার জন্যও), ফলে দ্বিতীয় কোনো admin এর
    // username ও "" হয়ে গেলেই MongoServerError E11000 duplicate key
    // (username: "") আসতো এবং পুরো PUT /me request 500 দিয়ে fail করতো —
    // এই কারণেই avatar upload/remove কিছুই কাজ করছিল না (দুটোই এই একই
    // request ব্যবহার করে)। তাই এখন empty/blank username আসলে সেটাকে field
    // থেকে unset করে দেওয়া হচ্ছে (undefined), "" হিসেবে সেভ করা হচ্ছে না —
    // ফলে sparse index ঠিকভাবে কাজ করবে।
    if (data.username !== undefined) {
      const trimmedUsername = String(data.username || "").trim();
      admin.username = trimmedUsername || undefined;
    }

    if (data.phone !== undefined) admin.phone = data.phone;
    if (data.address !== undefined) admin.address = data.address;

    await admin.save();

    res.json({
      message: "✅ Profile updated",
      admin,
    });
  } catch (err) {
    console.error("Update Profile Error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// ✅ CHANGE PASSWORD
router.put("/me/password", protect, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res
        .status(400)
        .json({ message: "Current & new password required" });
    }

    const admin = await Admin.findById(req.admin._id);
    if (!admin) return res.status(404).json({ message: "Admin not found" });

    const ok = await admin.matchPassword(currentPassword);
    if (!ok) {
      return res.status(400).json({ message: "❌ Current password incorrect" });
    }

    admin.password = newPassword;
    await admin.save();

    res.json({ message: "✅ Password updated successfully" });
  } catch (err) {
    console.error("Password Update Error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;
