import express from "express";
import {
  getAdminPortalBranding,
  getAdminPortalHostStatus,
} from "../../../controllers/shop/adminPortal.public.controller.js";

const router = express.Router();

// FINAL path: GET /admin-portal/branding
router.get("/branding", getAdminPortalBranding);

// FINAL path: GET /admin-portal/host-status — admin app-এর proxy প্রতিটা
// page request-এ চেক করে host বৈধ কিনা (না হলে পুরো portal বন্ধ)
router.get("/host-status", getAdminPortalHostStatus);

export default router;
