// 🛡️ Courier Fraud Check — shared config + API helpers
// Backend: backend/src/services/fraudCheckService.js

const API = "/api";

export const FRAUD_LEVELS = {
  low: {
    label: "নিরাপদ",
    short: "Safe",
    advice: "ডেলিভারি হিস্ট্রি ভালো — নিশ্চিন্তে পাঠাতে পারেন।",
    pill: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/25",
    ring: "#10b981",
    bar: "bg-emerald-500",
    soft: "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/25 text-emerald-800 dark:text-emerald-300",
  },
  medium: {
    label: "সতর্কতা",
    short: "Caution",
    advice: "ফোনে কনফার্ম করে পাঠান। প্রয়োজনে ডেলিভারি চার্জ অগ্রিম নিন।",
    pill: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/25",
    ring: "#f59e0b",
    bar: "bg-amber-500",
    soft: "bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/25 text-amber-800 dark:text-amber-300",
  },
  high: {
    label: "উচ্চ ঝুঁকি",
    short: "Risky",
    advice: "অনেক পার্সেল ফেরত দিয়েছে — অগ্রিম পেমেন্ট ছাড়া পাঠানো উচিত নয়।",
    pill: "bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-400 dark:border-red-500/25",
    ring: "#ef4444",
    bar: "bg-red-500",
    soft: "bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/25 text-red-800 dark:text-red-300",
  },
  new: {
    label: "নতুন কাস্টমার",
    short: "New",
    advice: "কোনো হিস্ট্রি নেই — কনফার্মেশন কল দিয়ে নিশ্চিত হয়ে পাঠান।",
    pill: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/10 dark:text-sky-400 dark:border-sky-500/25",
    ring: "#0ea5e9",
    bar: "bg-sky-500",
    soft: "bg-sky-50 dark:bg-sky-500/10 border-sky-200 dark:border-sky-500/25 text-sky-800 dark:text-sky-300",
  },
};

export const CONFIDENCE_LABEL = {
  high: "বেশি",
  medium: "মাঝারি",
  low: "কম",
  none: "—",
};

// Backend-এর normalizeBdPhone-এর মতোই — বৈধ নাম্বার না থাকলে badge দেখানো হয় না
export function isCheckablePhone(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("88")) d = d.slice(2);
  if (d.length === 10 && d.startsWith("1")) d = `0${d}`;
  return /^01[3-9]\d{8}$/.test(d);
}

async function parse(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) {
    const err = new Error(data?.error || "Fraud check করা যায়নি");
    // ADDON_REQUIRED | QUOTA_EXCEEDED | INVALID_PHONE ...
    err.code = data?.code || null;
    throw err;
  }
  return data;
}

export async function fetchOrderFraudCheck(orderId, { refresh = false } = {}) {
  const res = await fetch(`${API}/admin/fraud-check/orders/${orderId}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh }),
  });
  return parse(res);
}

export async function fetchPhoneFraudCheck(phone, { refresh = false } = {}) {
  const qs = new URLSearchParams({ phone });
  if (refresh) qs.set("refresh", "1");
  const res = await fetch(`${API}/admin/fraud-check?${qs}`, {
    credentials: "include",
    cache: "no-store",
  });
  return parse(res);
}

export const periodLabel = (p) =>
  p === "daily" ? "আজ" : p === "yearly" ? "এই বছরে" : "এই মাসে";

/** "এই মাসে 312 / 500 চেক" — আনলিমিটেড হলে শুধু ব্যবহৃত সংখ্যা */
export function usageText(addon) {
  if (!addon?.active) return "";
  return addon.unlimited
    ? `${periodLabel(addon.limitPeriod)} ${addon.used}টি চেক (আনলিমিটেড)`
    : `${periodLabel(addon.limitPeriod)} ${addon.used} / ${addon.checkLimit} চেক`;
}

export function timeAgo(date) {
  if (!date) return "";
  const diff = Math.max(0, Date.now() - new Date(date).getTime());
  const m = Math.floor(diff / 60000);
  if (m < 1) return "এইমাত্র";
  if (m < 60) return `${m} মিনিট আগে`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} ঘন্টা আগে`;
  return `${Math.floor(h / 24)} দিন আগে`;
}
