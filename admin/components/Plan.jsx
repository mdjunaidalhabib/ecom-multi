"use client";

import { useEffect, useState } from "react";
import {
  CreditCard,
  Check,
  X,
  Loader2,
  Send,
  Clock,
  CheckCircle2,
  XCircle,
  Megaphone,
  CalendarClock,
  AlertTriangle,
  Palette,
  Code2,
  Phone,
  Mail,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import FraudAddonCard from "./FraudAddonCard";
import PlanSkeleton from "./Skeleton/PlanSkeleton";
import { formatDateTime, formatDate } from "../lib/utils";

// ✅ Header-এর brief badge-এর মতোই মেয়াদ হিসাব — এখানে বিস্তারিত কার্ডে ব্যবহার হয়
function getExpiryMeta(planExpiresAt) {
  if (!planExpiresAt) return null;
  const diffMs = new Date(planExpiresAt).getTime() - Date.now();
  const daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  if (diffMs <= 0) {
    return {
      label: "মেয়াদ শেষ হয়ে গেছে",
      className: "bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400 border-red-200 dark:border-red-500/30",
    };
  }
  if (daysLeft <= 7) {
    return {
      label: `আর ${daysLeft} দিন বাকি`,
      className: "bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/30",
    };
  }
  return {
    label: `আর ${daysLeft} দিন বাকি`,
    className: "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30",
  };
}

// ✅ প্ল্যান এখন super-admin থেকে dynamically যোগ/এডিট/ডিলিট করা যায়, তাই
// এখানে fixed free/starter/pro constants নেই — badge রঙ প্ল্যান লিস্টে
// তার position অনুযায়ী একটা ছোট rotating palette থেকে বসে
const PLAN_BADGE_PALETTE = [
  "bg-gray-100 dark:bg-slate-700 text-gray-700 dark:text-slate-300 border-gray-300 dark:border-slate-600",
  "bg-blue-100 dark:bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-300 dark:border-blue-500/20",
  "bg-purple-100 dark:bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-300 dark:border-purple-500/20",
  "bg-teal-100 dark:bg-teal-500/10 text-teal-700 dark:text-teal-400 border-teal-300 dark:border-teal-500/20",
];

const TOGGLE_FEATURES = [
  { key: "customDomain", label: "কাস্টম ডোমেইন" },
  { key: "analytics", label: "Visitor Analytics" },
  { key: "promo", label: "Promo/Coupon" },
  { key: "payment", label: "Payment (bKash/Nagad/Rocket)" },
  { key: "landingPages", label: "Landing Pages" },
  { key: "fullStorefront", label: "Full Storefront (মাল্টি-প্রোডাক্ট)" },
  { key: "invoiceCustomization", label: "Invoice Design" },
  { key: "fraudChecker", label: "Fraud Checker" },
];
const LIMIT_FEATURES = [
  { key: "maxProducts", label: "Products" },
  { key: "maxAdmins", label: "Admin/Staff" },
];
// ✅ দেখানোর ক্রম: Products → অর্ডার → Admin/Staff (Admin/Staff সবার শেষে)
const PRODUCT_LIMITS = LIMIT_FEATURES.filter((f) => f.key !== "maxAdmins");
const ADMIN_LIMITS = LIMIT_FEATURES.filter((f) => f.key === "maxAdmins");
// ✅ maxProducts = 0 মানে আনলিমিটেড (সব প্ল্যানে অর্ডারও আনলিমিটেড)
const formatLimit = (key, value) => {
  if (value === undefined || value === null) return "—";
  if (key === "maxProducts" && Number(value) === 0) return "আনলিমিটেড";
  return value;
};

const STATUS_META = {
  pending: ["পর্যালোচনাধীন", "bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/20", Clock],
  approved: ["অনুমোদিত", "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/20", CheckCircle2],
  rejected: ["বাতিল", "bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400 border-red-200 dark:border-red-500/20", XCircle],
};

// ✅ প্ল্যাটফর্ম ডেভেলপার (Hikmah IT)-এর যোগাযোগ তথ্য — কাস্টম ফিচার/প্ল্যানের
// বাইরের বিশেষ কাজের জন্য শপ owner যাতে সরাসরি ডেভেলপারের সাথে যোগাযোগ
// করতে পারে (দেখুন frontend/components/platform/PlatformLegalPage.jsx এর
// একই ইমেইল/ফোন)
const DEV_WHATSAPP_NUMBER = "8801624114405";
const DEV_CONTACT = {
  phoneLabel: "০১৬২৪-১১৪৪০৫",
  phoneHref: "tel:+8801624114405",
  email: "hikmahitcenter@gmail.com",
  website: "https://hikmahit.com",
};

function devWhatsappLink() {
  const text =
    "আসসালামু আলাইকুম, আমি ECMS অ্যাডমিন প্যানেল থেকে যোগাযোগ করছি — কাস্টম ফিচার/সাপোর্ট নিয়ে জানতে চাই।";
  return `https://wa.me/${DEV_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

function WhatsAppIcon(props) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.39 1.26 4.81L2 22l5.44-1.43a9.87 9.87 0 0 0 4.6 1.17h.01c5.46 0 9.9-4.45 9.9-9.91C21.96 6.45 17.5 2 12.04 2Zm5.8 14.06c-.24.68-1.4 1.3-1.93 1.38-.49.08-1.11.11-1.79-.11-.41-.13-.94-.3-1.62-.6-2.85-1.23-4.71-4.1-4.85-4.29-.14-.19-1.16-1.54-1.16-2.94s.73-2.08.99-2.36c.26-.28.56-.35.75-.35h.54c.17 0 .4-.02.62.48.24.55.81 1.9.88 2.04.07.14.12.31.02.5-.09.19-.14.31-.28.48-.14.17-.29.37-.42.5-.14.14-.28.29-.12.57.16.28.72 1.19 1.55 1.93 1.06.95 1.96 1.24 2.24 1.38.28.14.44.12.61-.07.16-.19.7-.81.89-1.09.19-.28.38-.23.63-.14.26.09 1.63.77 1.91.91.28.14.47.21.54.33.07.12.07.68-.17 1.36Z" />
    </svg>
  );
}

export default function Plan() {
  const [planInfo, setPlanInfo] = useState(null);
  const [requests, setRequests] = useState([]);
  const [plans, setPlans] = useState([]);
  const [themes, setThemes] = useState([]);
  const [announcement, setAnnouncement] = useState("");
  const [loading, setLoading] = useState(true);
  const [requestedPlan, setRequestedPlan] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState(null);

  const notify = (message, type = "success") => {
    setToast({ message, type });
    // ✅ warning বার্তা সাধারণত লম্বা (over-limit সতর্কতা) — পড়ার জন্য বেশি সময় দরকার
    setTimeout(() => setToast(null), type === "warning" ? 7000 : 3000);
  };

  const planLabel = (key) => plans.find((p) => p.key === key)?.name || key;
  const themeLabel = (key) => themes.find((t) => t.key === key)?.name || key;
  const planBadgeStyle = (key) => {
    const index = plans.findIndex((p) => p.key === key);
    return PLAN_BADGE_PALETTE[index >= 0 ? index % PLAN_BADGE_PALETTE.length : 0];
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [features, myRequests, allPlans, allThemes, announcementData] = await Promise.all([
        apiFetch("/admin/my-features"),
        apiFetch("/admin/plan-requests"),
        apiFetch("/admin/plans"),
        apiFetch("/admin/themes").catch(() => []),
        apiFetch("/admin/announcement").catch(() => null),
      ]);
      setPlanInfo(features);
      setRequests(Array.isArray(myRequests) ? myRequests : []);
      setPlans(Array.isArray(allPlans) ? allPlans : []);
      setThemes(Array.isArray(allThemes) ? allThemes : []);
      setAnnouncement(announcementData?.text || "");
    } catch (error) {
      notify(error.message || "প্ল্যান তথ্য লোড করা যায়নি", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const pendingRequest = requests.find((r) => r.status === "pending");
  const otherPlans = plans.filter((p) => p.key !== planInfo?.plan);

  // ✅ বর্তমান প্ল্যান কার্ডে আগে যেসব ফিচার চালু (✓) আছে সেগুলো দেখাবে,
  // তারপর বন্ধ (✗) থাকা ফিচারগুলো — যাতে শপ owner প্রথমেই দেখতে পায় তার
  // প্ল্যানে আসলে কী কী আছে
  const sortedToggleFeatures = [...TOGGLE_FEATURES].sort((a, b) => {
    const aEnabled = !!planInfo?.features?.[a.key];
    const bEnabled = !!planInfo?.features?.[b.key];
    return aEnabled === bEnabled ? 0 : aEnabled ? -1 : 1;
  });

  const submitRequest = async (event) => {
    event.preventDefault();
    if (!requestedPlan) {
      notify("একটি প্ল্যান বাছাই করুন", "error");
      return;
    }
    setSubmitting(true);
    try {
      const created = await apiFetch("/admin/plan-requests", {
        method: "POST",
        body: JSON.stringify({ requestedPlan, note }),
      });
      if (created?.overLimitWarning) {
        notify(created.overLimitWarning, "warning");
      } else {
        notify("প্ল্যান পরিবর্তনের অনুরোধ পাঠানো হয়েছে");
      }
      setRequestedPlan("");
      setNote("");
      loadAll();
    } catch (error) {
      notify(error.message || "অনুরোধ পাঠানো যায়নি", "error");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <PlanSkeleton />;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-950 px-3 py-4 sm:p-4 md:p-6">
      {toast && (
        <div
          className={`fixed left-3 right-3 top-3 z-[200] rounded-xl px-4 py-3 text-center text-sm font-bold text-white shadow-xl sm:left-auto sm:right-4 sm:top-4 sm:max-w-sm ${
            toast.type === "error"
              ? "bg-red-600"
              : toast.type === "warning"
              ? "bg-amber-600"
              : "bg-emerald-600"
          }`}
        >
          {toast.message}
        </div>
      )}

      <div className="mx-auto max-w-4xl">
        <div className="mb-6">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-pink-500 dark:text-pink-400">
            Billing
          </p>
          <h1 className="mt-1 text-2xl font-black text-gray-900 dark:text-slate-100">
            আমার প্ল্যান
          </h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">
            বর্তমান প্ল্যান, ফিচার লিমিট দেখুন এবং প্রয়োজনে আপগ্রেড/ডাউনগ্রেড অনুরোধ পাঠান।
          </p>
        </div>

        {/* Developer contact — এই প্ল্যাটফর্মটি Hikmah IT ডিজাইন ও ডেভেলপ
            করেছে, তাই কাস্টম ফিচার/ডিজাইন বা টেকনিক্যাল সাপোর্ট লাগলে শপ
            owner যাতে সহজেই সরাসরি ডেভেলপারের সাথে যোগাযোগ করতে পারে */}
        <section className="mb-6 overflow-hidden rounded-2xl border border-pink-100 dark:border-pink-500/20 bg-gradient-to-br from-pink-50 via-white to-white dark:from-pink-500/10 dark:via-slate-900 dark:to-slate-900 shadow-sm">
          <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex items-start gap-3.5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-pink-100 dark:bg-pink-500/15 text-pink-600 dark:text-pink-400">
                <Code2 size={20} />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-pink-500 dark:text-pink-400">
                  Powered by Hikmah IT
                </p>
                <h2 className="mt-0.5 font-black text-gray-900 dark:text-slate-100">
                  কাস্টম ফিচার বা ডেভেলপার সাপোর্ট প্রয়োজন?
                </h2>
                <p className="mt-1 max-w-xl text-sm leading-relaxed text-gray-600 dark:text-slate-400">
                  এই ই-কমার্স প্ল্যাটফর্মটি ডিজাইন ও ডেভেলপ করেছে{" "}
                  <a
                    href={DEV_CONTACT.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-bold text-gray-900 dark:text-slate-100 hover:text-pink-600 dark:hover:text-pink-400"
                  >
                    Hikmah IT
                  </a>{" "}
                  — নতুন ফিচার, কাস্টম ডিজাইন, ইন্টিগ্রেশন বা প্ল্যানের বাইরে
                  বিশেষ কোনো প্রয়োজনে সরাসরি আমাদের সাথে যোগাযোগ করুন।
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              <a
                href={devWhatsappLink()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm shadow-emerald-200 transition hover:bg-emerald-700"
              >
                <WhatsAppIcon className="h-4 w-4" />
                হোয়াটসঅ্যাপ
              </a>
              <a
                href={DEV_CONTACT.phoneHref}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-gray-700 dark:text-slate-300 shadow-sm transition hover:border-pink-300 dark:hover:border-pink-500/40"
              >
                <Phone size={14} />
                {DEV_CONTACT.phoneLabel}
              </a>
              <a
                href={`mailto:${DEV_CONTACT.email}`}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-gray-700 dark:text-slate-300 shadow-sm transition hover:border-pink-300 dark:hover:border-pink-500/40"
              >
                <Mail size={14} />
                ইমেইল
              </a>
            </div>
          </div>
        </section>

        {announcement && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-pink-200 dark:border-pink-500/30 bg-pink-50 dark:bg-pink-500/10 p-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pink-100 dark:bg-pink-500/20 text-pink-600 dark:text-pink-400">
              <Megaphone size={16} />
            </span>
            <p className="text-sm font-bold text-pink-800 dark:text-pink-300">{announcement}</p>
          </div>
        )}

        {planInfo?.status === "suspended" && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 p-4">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-100 dark:bg-red-500/20 text-red-600 dark:text-red-400">
              <AlertTriangle size={16} />
            </span>
            <div>
              <p className="text-sm font-bold text-red-800 dark:text-red-300">শপটি বর্তমানে সাসপেন্ড করা আছে</p>
              {planInfo?.suspendedReason && (
                <p className="mt-0.5 text-xs text-red-700 dark:text-red-400">{planInfo.suspendedReason}</p>
              )}
            </div>
          </div>
        )}

        {/* Current plan card */}
        <section className="mb-6 overflow-hidden rounded-2xl border border-gray-100 dark:border-slate-700/60 bg-white dark:bg-slate-900 shadow-sm">
          <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 dark:border-slate-700/60 p-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-pink-50 dark:bg-pink-500/10 text-pink-600 dark:text-pink-400">
              <CreditCard size={20} />
            </span>
            <div className="flex-1 min-w-0">
              <h2 className="font-black text-gray-900 dark:text-slate-100">বর্তমান প্ল্যান</h2>
              <span
                className={`mt-1 inline-block rounded-full border px-2.5 py-1 text-xs font-bold ${planBadgeStyle(planInfo?.plan)}`}
              >
                {planLabel(planInfo?.plan)}
              </span>
            </div>
            {planInfo?.planExpiresAt && (
              <div className="shrink-0 text-right">
                <div className="flex items-center justify-end gap-1.5 text-xs text-gray-500 dark:text-slate-400">
                  <CalendarClock size={13} />
                  মেয়াদ শেষ: {formatDate(planInfo.planExpiresAt)}
                </div>
                {planInfo?.subscriptionStartDate && (
                  <p className="mt-0.5 text-[11px] text-gray-400 dark:text-slate-500">
                    শুরু: {formatDate(planInfo.subscriptionStartDate)}
                    {planInfo?.subscriptionDays ? ` · ${planInfo.subscriptionDays} দিন` : ""}
                  </p>
                )}
                {(() => {
                  const meta = getExpiryMeta(planInfo.planExpiresAt);
                  return meta ? (
                    <span className={`mt-1 inline-block rounded-full border px-2.5 py-1 text-xs font-bold ${meta.className}`}>
                      {meta.label}
                    </span>
                  ) : null;
                })()}
              </div>
            )}
          </div>

          <div className="grid gap-3 p-4 sm:grid-cols-2">
            {sortedToggleFeatures.map((feature) => {
              const enabled = !!planInfo?.features?.[feature.key];
              return (
                <div
                  key={feature.key}
                  className="flex items-center justify-between rounded-xl border border-gray-100 dark:border-slate-700/60 bg-gray-50 dark:bg-slate-800 px-3 py-2.5"
                >
                  <span className="text-sm font-bold text-gray-700 dark:text-slate-300">
                    {feature.label}
                  </span>
                  {enabled ? (
                    <Check className="text-emerald-600 dark:text-emerald-400" size={18} />
                  ) : (
                    <X className="text-gray-400 dark:text-slate-500" size={18} />
                  )}
                </div>
              );
            })}
            {PRODUCT_LIMITS.map((feature) => (
              <div
                key={feature.key}
                className="flex items-center justify-between rounded-xl border border-gray-100 dark:border-slate-700/60 bg-gray-50 dark:bg-slate-800 px-3 py-2.5"
              >
                <span className="text-sm font-bold text-gray-700 dark:text-slate-300">
                  {feature.label}
                </span>
                <span className="text-sm font-black text-gray-900 dark:text-slate-100">
                  {formatLimit(feature.key, planInfo?.features?.[feature.key])}
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between rounded-xl border border-gray-100 dark:border-slate-700/60 bg-gray-50 dark:bg-slate-800 px-3 py-2.5">
              <span className="text-sm font-bold text-gray-700 dark:text-slate-300">অর্ডার</span>
              <span className="text-sm font-black text-gray-900 dark:text-slate-100">আনলিমিটেড</span>
            </div>
            {ADMIN_LIMITS.map((feature) => (
              <div
                key={feature.key}
                className="flex items-center justify-between rounded-xl border border-gray-100 dark:border-slate-700/60 bg-gray-50 dark:bg-slate-800 px-3 py-2.5"
              >
                <span className="text-sm font-bold text-gray-700 dark:text-slate-300">
                  {feature.label}
                </span>
                <span className="text-sm font-black text-gray-900 dark:text-slate-100">
                  {formatLimit(feature.key, planInfo?.features?.[feature.key])}
                </span>
              </div>
            ))}
          </div>

          {/* ✅ স্টোরফ্রন্ট থিম — শুধুমাত্র super-admin থেকে নিয়ন্ত্রিত (প্ল্যান
              ডিফল্ট বা এই শপের জন্য আলাদা override), তাই এখানে read-only দেখানো হয় */}
          {planInfo?.theme && (
            <div className="mx-4 mb-4 flex items-center justify-between gap-3 rounded-xl border border-gray-100 dark:border-slate-700/60 bg-gray-50 dark:bg-slate-800 px-3 py-2.5">
              <span className="flex items-center gap-2 text-sm font-bold text-gray-700 dark:text-slate-300">
                <Palette size={16} className="text-pink-500" />
                স্টোরফ্রন্ট থিম
              </span>
              <div className="text-right">
                <span className="inline-flex items-center gap-1.5 text-sm font-black text-gray-900 dark:text-slate-100">
                  {planInfo.theme.primaryColor && (
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-black/10"
                      style={{ backgroundColor: planInfo.theme.primaryColor }}
                    />
                  )}
                  {planInfo.theme.name || themeLabel(planInfo.theme.effective)}
                </span>
                <p className="text-[11px] text-gray-400 dark:text-slate-500">
                  {planInfo.theme.isOverridden
                    ? "সুপার-অ্যাডমিন এই শপের জন্য আলাদাভাবে সেট করেছেন"
                    : "আপনার প্ল্যানের ডিফল্ট থিম"}
                </p>
              </div>
            </div>
          )}
        </section>

        {/* 🛡️ Courier Fraud Checker — মূল প্ল্যান থেকে আলাদা add-on */}
        <FraudAddonCard whatsappNumber={DEV_WHATSAPP_NUMBER} />

        {/* All plans comparison — শপ owner এখান থেকেই দেখতে পারবে কোন প্ল্যানে
            কী কী ফিচার আছে, upgrade/downgrade অনুরোধ পাঠানোর আগে তুলনা করার জন্য */}
        <section className="mb-6 overflow-hidden rounded-2xl border border-gray-100 dark:border-slate-700/60 bg-white dark:bg-slate-900 shadow-sm">
          <div className="border-b border-gray-100 dark:border-slate-700/60 p-4">
            <h2 className="font-black text-gray-900 dark:text-slate-100">সব প্ল্যান তুলনা করুন</h2>
            <p className="mt-0.5 text-xs text-gray-400 dark:text-slate-500">
              কোন প্ল্যানে কী কী ফিচার আছে দেখে নিন — আপনার বর্তমান প্ল্যান হাইলাইট করা আছে।
            </p>
          </div>

          <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map((plan) => {
              const isCurrent = plan.key === planInfo?.plan;
              return (
                <div
                  key={plan._id || plan.key}
                  className={`rounded-2xl border p-4 ${
                    isCurrent
                      ? "border-pink-400 dark:border-pink-500/60 ring-2 ring-pink-100 dark:ring-pink-500/20"
                      : "border-gray-100 dark:border-slate-700/60"
                  }`}
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="font-black text-gray-900 dark:text-slate-100">{plan.name}</h3>
                      {plan.tagline && (
                        <p className="text-xs text-gray-400 dark:text-slate-500">{plan.tagline}</p>
                      )}
                    </div>
                    {isCurrent && (
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${planBadgeStyle(plan.key)}`}>
                        আপনার প্ল্যান
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {TOGGLE_FEATURES.map((feature) => {
                      const enabled = !!plan.features?.[feature.key];
                      return (
                        <div key={feature.key} className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-gray-600 dark:text-slate-400">{feature.label}</span>
                          {enabled ? (
                            <Check size={14} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <X size={14} className="shrink-0 text-gray-300 dark:text-slate-600" />
                          )}
                        </div>
                      );
                    })}
                    {PRODUCT_LIMITS.map((feature) => (
                      <div key={feature.key} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-gray-600 dark:text-slate-400">{feature.label}</span>
                        <span className="font-bold text-gray-900 dark:text-slate-100">
                          {formatLimit(feature.key, plan.limits?.[feature.key])}
                        </span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-gray-600 dark:text-slate-400">অর্ডার</span>
                      <span className="font-bold text-gray-900 dark:text-slate-100">আনলিমিটেড</span>
                    </div>
                    {ADMIN_LIMITS.map((feature) => (
                      <div key={feature.key} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-gray-600 dark:text-slate-400">{feature.label}</span>
                        <span className="font-bold text-gray-900 dark:text-slate-100">
                          {formatLimit(feature.key, plan.limits?.[feature.key])}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Request form / pending notice */}
        <section className="mb-6 overflow-hidden rounded-2xl border border-gray-100 dark:border-slate-700/60 bg-white dark:bg-slate-900 shadow-sm">
          <div className="border-b border-gray-100 dark:border-slate-700/60 p-4">
            <h2 className="font-black text-gray-900 dark:text-slate-100">প্ল্যান পরিবর্তনের অনুরোধ</h2>
            <p className="mt-0.5 text-xs text-gray-400 dark:text-slate-500">
              সুপার-অ্যাডমিন অনুমোদন করলে নতুন প্ল্যান কার্যকর হবে।
            </p>
          </div>

          {pendingRequest ? (
            <div className="m-4 rounded-xl border border-amber-200 dark:border-amber-500/20 bg-amber-50 dark:bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-400">
              আপনার{" "}
              <b>{planLabel(pendingRequest.requestedPlan)}</b> প্ল্যানে
              পরিবর্তনের একটি অনুরোধ পর্যালোচনাধীন আছে। এটি অনুমোদিত বা বাতিল
              না হওয়া পর্যন্ত নতুন অনুরোধ পাঠানো যাবে না।
            </div>
          ) : (
            <form onSubmit={submitRequest} className="space-y-3 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-bold text-gray-600 dark:text-slate-400">
                  নতুন প্ল্যান *
                  <select
                    required
                    value={requestedPlan}
                    onChange={(e) => setRequestedPlan(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 p-2.5 text-sm outline-none focus:border-pink-300"
                  >
                    <option value="">বাছাই করুন</option>
                    {otherPlans.map((plan) => (
                      <option key={plan.key} value={plan.key}>
                        {plan.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="block text-xs font-bold text-gray-600 dark:text-slate-400">
                নোট (ঐচ্ছিক)
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={500}
                  className="mt-1 min-h-20 w-full resize-y rounded-xl border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 p-2.5 text-sm outline-none focus:border-pink-300"
                  placeholder="কেন প্ল্যান পরিবর্তন করতে চান তা লিখুন..."
                />
              </label>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-pink-600 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-pink-200 transition hover:bg-pink-700 disabled:bg-pink-300"
              >
                {submitting ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Send size={16} />
                )}
                অনুরোধ পাঠান
              </button>
            </form>
          )}
        </section>

        {/* Request history */}
        <section className="overflow-hidden rounded-2xl border border-gray-100 dark:border-slate-700/60 bg-white dark:bg-slate-900 shadow-sm">
          <div className="border-b border-gray-100 dark:border-slate-700/60 p-4">
            <h2 className="font-black text-gray-900 dark:text-slate-100">অনুরোধের ইতিহাস</h2>
          </div>
          {requests.length === 0 ? (
            <p className="py-12 text-center text-sm text-gray-400 dark:text-slate-500">
              এখনো কোনো অনুরোধ পাঠানো হয়নি।
            </p>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-slate-700/60">
              {requests.map((r) => {
                const meta = STATUS_META[r.status] || STATUS_META.pending;
                const StatusIcon = meta[2];
                return (
                  <div key={r._id} className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-bold text-gray-800 dark:text-slate-200">
                        {planLabel(r.currentPlan)} → {planLabel(r.requestedPlan)}
                      </div>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${meta[1]}`}
                      >
                        <StatusIcon size={13} />
                        {meta[0]}
                      </span>
                    </div>
                    {r.note && (
                      <p className="mt-1.5 text-xs text-gray-500 dark:text-slate-400">
                        নোট: {r.note}
                      </p>
                    )}
                    {r.reviewNote && (
                      <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
                        সুপার-অ্যাডমিনের মন্তব্য: {r.reviewNote}
                      </p>
                    )}
                    <p className="mt-1.5 text-[11px] text-gray-400 dark:text-slate-500">
                      পাঠানো হয়েছে: {formatDateTime(r.createdAt)}
                      {r.reviewedAt
                        ? ` · পর্যালোচিত: ${formatDateTime(r.reviewedAt)}`
                        : ""}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
