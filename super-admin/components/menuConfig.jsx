import { CircleGauge, Store, Trash2, User, Layers, Inbox, FileText, Palette, GraduationCap, Activity, ShieldAlert, ShieldCheck } from "lucide-react";

// ✅ Superadmin-এর কাজ শুধু শপ তৈরি/ম্যানেজ করা — কোনো শপের
// Products/Orders/Users/Settings ইত্যাদি shop-scoped ডেটাতে তার এক্সেস
// নেই (backend-এও ব্লক করা আছে, দেখুন backend/src/tenancy/adminShopContext.js),
// তাই মেনুতেও শুধু প্রাসঙ্গিক platform-level আইটেমগুলোই দেখানো হয়
export const superAdminNavItems = [
  {
    icon: <Store size={18} />,
    label: "ECMS Projects",
    href: "/projects",
  },
  {
    icon: <CircleGauge size={18} />,
    label: "Dashboard",
    href: "/dashboard",
  },
  {
    icon: <Store size={18} />,
    label: "Shops",
    href: "/shops",
  },
  {
    icon: <ShieldAlert size={18} />,
    label: "Domain Health",
    href: "/domains",
  },
  {
    icon: <Layers size={18} />,
    label: "Plans",
    href: "/plans",
  },
  {
    // 🛡️ মূল প্ল্যান থেকে আলাদা add-on প্যাকেজ + শপে চালু করা
    icon: <ShieldCheck size={18} />,
    label: "Fraud Checker",
    href: "/fraud-check",
  },
  {
    icon: <Palette size={18} />,
    label: "Themes",
    href: "/themes",
  },
  {
    icon: <Inbox size={18} />,
    label: "Plan Requests",
    href: "/plan-requests",
  },
  {
    icon: <FileText size={18} />,
    label: "Invoice Template",
    href: "/invoice-template",
  },
  {
    icon: <Activity size={18} />,
    label: "ECMS Tracking",
    href: "/tracking",
  },
  {
    icon: <GraduationCap size={18} />,
    label: "Tutorials",
    href: "/tutorials",
  },
  {
    icon: <Trash2 size={18} />,
    label: "Shop Trash",
    href: "/trash",
  },
  {
    icon: <Inbox size={18} />,
    label: "Leads",
    href: "/leads",
  },
  {
    icon: <User size={18} />,
    label: "Profile",
    href: "/profile",
  },
];

// ✅ বর্তমানে কোনো Settings sub-page নেই — Plan Features /plans পেজে, আর
// Theme প্রিসেট /themes পেজে (দেখুন components/Themes.jsx) আলাদাভাবে আছে।
// Header/MenuBar এখনো এই আর্গুমেন্ট প্রত্যাশা করে, তাই খালি array রাখা হলো।
export const superAdminSettingsChildren = [];
