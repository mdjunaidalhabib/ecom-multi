import express from "express";
import { getAdminPortalBranding } from "../../../controllers/shop/adminPortal.public.controller.js";

const router = express.Router();

// FINAL path: GET /admin-portal/branding
router.get("/branding", getAdminPortalBranding);

export default router;
