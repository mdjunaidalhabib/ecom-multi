"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ShieldCheck,
  Plus,
  Pencil,
  Trash2,
  Loader2,
  Eye,
  EyeOff,
  Sparkles,
  Store,
  Search,
  RotateCcw,
  XCircle,
  AlertTriangle,
  CheckCircle2,
  X,
  TimerReset,
} from "lucide-react";
import Toast from "./Toast";

/**
 * 🛡️ Courier Fraud Checker Add-on — super-admin
 * - প্যাকেজ তৈরি/এডিট/ডিলিট (দাম, মেয়াদ মাসিক/বাৎসরিক, চেক লিমিট মাসিক/বাৎসরিক)
 * - কোন শপে কোন প্যাকেজ চালু — assign / renew / বাতিল, ব্যবহার দেখা ও লিমিট রিসেট
 * Backend: backend/src/routes/admin/fraudCheckPackages.admin.routes.js
 */

const API = "/api/admin/fraud-check-packages";

const BN = (n) => Number(n || 0).toLocaleString("bn-BD");
const formatTaka = (n) => `৳${BN(n)}`;
const billingText = (days) => {
  const d = Number(days) || 0;
  if (d === 30) return "/মাস";
  if (d === 365) return "/বছর";
  return d ? `/${BN(d)} দিন` : "";
};
const PERIOD_WORD = { daily: "প্রতিদিন", monthly: "মাসে", yearly: "বছরে" };
const USED_WORD = { daily: "আজ", monthly: "এই মাসে", yearly: "এই বছরে" };
const WINDOW_WORD = { daily: "আজকের", monthly: "এই মাসের", yearly: "এই বছরের" };
const limitText = (limit, period) =>
  Number(limit) > 0 ? `${PERIOD_WORD[period] || "মাসে"} ${BN(limit)}টি চেক` : "আনলিমিটেড চেক";
const priceText = (p) => (Number(p.price) ? `${formatTaka(p.price)}${billingText(p.billingDays)}` : "ফ্রি");
const formatDate = (d) =>
  d ? new Date(d).toLocaleDateString("bn-BD", { day: "numeric", month: "short", year: "numeric" }) : "—";
const todayInput = () => new Date().toISOString().slice(0, 10);

const field =
  "w-full h-10 rounded-xl border border-gray-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 px-3 text-sm outline-none focus:ring-2 focus:ring-indigo-200 dark:focus:ring-indigo-500/30";
const label = "block text-xs font-bold tracking-wide mb-1.5 text-gray-500 dark:text-slate-400";

async function api(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || "কিছু একটা সমস্যা হয়েছে");
  return data;
}

const emptyPackage = () => ({
  name: "",
  description: "",
  price: 0,
  originalPrice: 0,
  billingMode: "monthly", // monthly | yearly | custom
  billingDays: 30,
  unlimited: false,
  checkLimit: 20,
  limitPeriod: "daily",
  order: 0,
  isVisible: true,
  isPopular: false,
  isDefault: false,
});

const formFromPackage = (p) => ({
  name: p.name || "",
  description: p.description || "",
  price: p.price ?? 0,
  originalPrice: p.originalPrice ?? 0,
  billingMode: p.billingDays === 30 ? "monthly" : p.billingDays === 365 ? "yearly" : "custom",
  billingDays: p.billingDays ?? 30,
  unlimited: !p.checkLimit,
  checkLimit: p.checkLimit || 20,
  limitPeriod: p.limitPeriod || "daily",
  order: p.order ?? 0,
  isVisible: p.isVisible !== false,
  isPopular: !!p.isPopular,
  isDefault: !!p.isDefault,
});

export default function FraudCheckAddon() {
  const [meta, setMeta] = useState(null);
  const [packages, setPackages] = useState([]);
  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all"); // all | paid | free | expired

  const [pkgModal, setPkgModal] = useState(null); // { mode, pkg? }
  const [assignModal, setAssignModal] = useState(null); // shop
  const [renewModal, setRenewModal] = useState(null); // shop
  const [confirm, setConfirm] = useState(null); // { title, body, action }

  const notify = (message, type = "success") => setToast({ message, type });

  const loadAll = async () => {
    try {
      const [m, p, s] = await Promise.all([api("/meta"), api(""), api("/shops")]);
      setMeta(m);
      setPackages(Array.isArray(p) ? p : []);
      setShops(Array.isArray(s) ? s : []);
    } catch (err) {
      notify(err.message || "লোড করা যায়নি", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const packageById = useMemo(() => new Map(packages.map((p) => [String(p._id), p])), [packages]);

  const stats = useMemo(
    () => ({
      paid: shops.filter((s) => s.addon?.source === "paid").length,
      free: shops.filter((s) => s.addon?.isFree).length,
      expired: shops.filter((s) => s.addon?.expired).length,
    }),
    [shops],
  );
  const defaultPackage = packages.find((p) => p.isDefault);

  const visibleShops = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shops.filter((s) => {
      if (filter === "paid" && s.addon?.source !== "paid") return false;
      if (filter === "free" && !s.addon?.isFree) return false;
      if (filter === "expired" && !s.addon?.expired) return false;
      if (!q) return true;
      return [s.name, s.slug, s.domain].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [shops, search, filter]);

  const deletePackage = (pkg) =>
    setConfirm({
      title: `"${pkg.name}" প্যাকেজ ডিলিট করবেন?`,
      body: pkg.isDefault
        ? "এটা ফ্রি প্যাকেজ — ডিলিট করলে যেসব প্ল্যানে \"Fraud Checker\" চালু, সেসব শপে পেইড প্যাকেজ ছাড়া আর fraud check চলবে না। অন্য প্যাকেজকে ফ্রি প্যাকেজ করতে চাইলে সেটা এডিট করে টিক দিন।"
        : "যেসব শপে আগে এই প্যাকেজ ছিল তাদের ইতিহাস থাকবে। কোনো শপে এখন চালু থাকলে ডিলিট হবে না।",
      danger: true,
      action: async () => {
        await api(`/${pkg._id}`, { method: "DELETE" });
        notify("প্যাকেজ ডিলিট হয়েছে");
        await loadAll();
      },
    });

  const removeAddon = (shop) =>
    setConfirm({
      title: `${shop.name} থেকে প্যাকেজ বাতিল করবেন?`,
      body: defaultPackage
        ? `শপটি ফ্রি "${defaultPackage.name}" (${limitText(defaultPackage.checkLimit, defaultPackage.limitPeriod)}) প্যাকেজে ফিরে যাবে।`
        : "সাথে সাথে এই শপের অর্ডারে fraud check বন্ধ হয়ে যাবে।",
      danger: true,
      action: async () => {
        await api(`/shops/${shop._id}`, { method: "DELETE" });
        notify("Add-on বাতিল হয়েছে");
        await loadAll();
      },
    });

  // বর্তমান উইন্ডোর (আজ/এই মাস/এই বছর) ব্যবহৃত চেক ০ — প্যাকেজ/মেয়াদ অক্ষত
  const resetUsage = (shop) => {
    const a = shop.addon || {};
    return setConfirm({
      title: `${shop.name} — লিমিট রিসেট করবেন?`,
      body: `এই শপের ${WINDOW_WORD[a.limitPeriod] || "এই মাসের"} ব্যবহৃত ${BN(a.used)}টি চেক ০ করে দেবেন? ${
        a.unlimited ? "" : `রিসেটের পর আবার ${BN(a.checkLimit)}টি চেক করা যাবে। `
      }প্যাকেজ ও মেয়াদ বদলাবে না।`,
      action: async () => {
        const res = await api(`/shops/${shop._id}/reset-usage`, { method: "POST" });
        setShops((list) => list.map((s) => (s._id === shop._id ? { ...s, addon: res.addon } : s)));
        notify("লিমিট রিসেট হয়েছে");
      },
    });
  };

  if (loading) {
    return (
      <div className="flex min-h-64 items-center justify-center">
        <Loader2 className="animate-spin text-indigo-600" size={28} />
      </div>
    );
  }

  return (
    <div className="min-h-screen min-w-0 bg-gray-50 dark:bg-slate-950 px-1 py-3 sm:p-4 md:p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* ===== HEADER ===== */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-500 dark:text-indigo-400">Add-on</p>
            <h1 className="mt-1 flex items-center gap-2 text-xl sm:text-2xl font-black text-gray-900 dark:text-slate-100">
              <ShieldCheck className="text-indigo-600 dark:text-indigo-400" /> Courier Fraud Checker
            </h1>
            <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">
              মূল প্ল্যান থেকে আলাদা প্যাকেজ — শপে চালু করলে অর্ডারে কাস্টমারের কুরিয়ার হিস্ট্রি দেখা যায়।
            </p>
          </div>
          <button
            onClick={() => setPkgModal({ mode: "create" })}
            className="w-full sm:w-auto justify-center inline-flex items-center gap-1.5 h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 text-sm font-bold text-white shadow-sm transition"
          >
            <Plus size={16} /> নতুন প্যাকেজ
          </button>
        </div>

        {/* API status */}
        {meta && (
          <div
            className={`flex items-start gap-3 rounded-2xl border p-4 text-sm ${
              meta.courierEnabled
                ? "border-emerald-200 dark:border-emerald-500/25 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                : "border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300"
            }`}
          >
            {meta.courierEnabled ? <CheckCircle2 size={18} className="shrink-0" /> : <AlertTriangle size={18} className="shrink-0" />}
            <div className="min-w-0">
              <p className="font-bold">
                {meta.courierEnabled
                  ? `${meta.providerName} API কানেক্টেড`
                  : `${meta.providerName} API key সেট করা নেই`}
              </p>
              <p className="mt-0.5 text-xs opacity-90 [overflow-wrap:anywhere]">
                {meta.courierEnabled
                  ? `কুরিয়ার ডেটা ${BN(meta.cacheHours)} ঘন্টা cache থাকে · অটো-চেক ${meta.autoCheck ? "প্রতিটা শপ নিজে চালু/বন্ধ করে (ডিফল্ট বন্ধ)" : "প্ল্যাটফর্মে বন্ধ (FRAUD_AUTO_CHECK=false)"}`
                  : "backend .env-এ BDCOURIER_API_KEY বসান। ততক্ষণ শুধু শপের নিজের অর্ডার হিস্ট্রি দিয়ে চেক হবে, আর কোনো চেক quota থেকে কাটা হবে না।"}
              </p>
            </div>
          </div>
        )}

        {/* Fraud Checker কে পাবে — প্ল্যানভিত্তিক */}
        <div className="flex flex-wrap items-start sm:items-center gap-3 rounded-2xl border border-indigo-100 dark:border-indigo-500/20 bg-indigo-50/60 dark:bg-indigo-500/5 p-4 text-sm text-indigo-900 dark:text-indigo-200">
          <ShieldCheck size={18} className="shrink-0" />
          <p className="flex-1 min-w-0 basis-56">
            <b>Fraud Checker কোন শপ পাবে:</b>{" "}
            Plans পেজে প্ল্যান এডিট করে <b>"Fraud Checker"</b> টিক দিন — সেই প্ল্যানের সব শপে ডিফল্ট ভাবে
            {defaultPackage ? ` ফ্রি "${defaultPackage.name}" প্যাকেজ` : " ফ্রি প্যাকেজ"} চালু থাকবে, লিমিট শেষ হলে আপগ্রেড করতে বলবে।
            প্ল্যানে টিক না থাকলে সেই শপ Fraud Checker পাবে না।
          </p>
          <Link
            href="/plans"
            className="w-full sm:w-auto justify-center h-9 inline-flex items-center rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3 text-xs font-bold text-white transition"
          >
            Plans পেজে যান
          </Link>
        </div>

        {/* ===== PACKAGES ===== */}
        <section>
          <h2 className="mb-3 font-black text-gray-900 dark:text-slate-100">প্যাকেজ</h2>
          {packages.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center">
              <ShieldCheck className="mx-auto text-gray-300 dark:text-slate-600" size={36} />
              <p className="mt-2 text-sm text-gray-500 dark:text-slate-400">
                এখনো কোনো প্যাকেজ নেই। প্রথম প্যাকেজ তৈরি করুন, যেমন: Basic — ৳২৯৯/মাস, প্রতিদিন ২০টি চেক।
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {packages.map((p) => (
                <div
                  key={p._id}
                  className={`relative rounded-2xl border bg-white dark:bg-slate-900 p-4 shadow-sm ${
                    p.isPopular
                      ? "border-indigo-300 dark:border-indigo-500/40 ring-2 ring-indigo-100 dark:ring-indigo-500/15"
                      : "border-gray-100 dark:border-slate-700/60"
                  } ${p.isVisible ? "" : "opacity-70"}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-black text-gray-900 dark:text-slate-100 truncate">{p.name}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {p.isPopular && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 dark:bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                            <Sparkles size={10} /> জনপ্রিয়
                          </span>
                        )}
                        {p.isDefault && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                            ✦ ফ্রি প্যাকেজ · প্ল্যানভিত্তিক
                          </span>
                        )}
                        {!p.isVisible && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-gray-600 dark:text-slate-400">
                            <EyeOff size={10} /> Hidden
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <button
                        onClick={() => setPkgModal({ mode: "edit", pkg: p })}
                        aria-label="Edit"
                        className="h-8 w-8 grid place-items-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-slate-800"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        onClick={() => deletePackage(p)}
                        aria-label="Delete"
                        className="h-8 w-8 grid place-items-center rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 flex items-baseline gap-1.5">
                    {Number(p.price) ? (
                      <>
                        <span className="text-2xl font-black text-gray-900 dark:text-slate-100">{formatTaka(p.price)}</span>
                        <span className="text-xs text-gray-500 dark:text-slate-400">{billingText(p.billingDays)}</span>
                      </>
                    ) : (
                      <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">ফ্রি</span>
                    )}
                    {p.originalPrice > p.price && (
                      <span className="text-xs text-gray-400 line-through">{formatTaka(p.originalPrice)}</span>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-semibold text-indigo-600 dark:text-indigo-400">
                    {limitText(p.checkLimit, p.limitPeriod)}
                  </p>
                  {p.description && (
                    <p className="mt-1.5 text-xs text-gray-500 dark:text-slate-400 leading-relaxed">{p.description}</p>
                  )}
                  <p className="mt-3 flex items-center gap-1.5 border-t border-gray-100 dark:border-slate-800 pt-2.5 text-xs text-gray-500 dark:text-slate-400">
                    <Store size={13} /> {BN(p.activeShops)}টি শপে চালু
                    {p.isDefault && ` (প্ল্যানের মাধ্যমে ${BN(p.viaPlanShops)}টি)`}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* ===== SHOPS ===== */}
        <section className="overflow-hidden rounded-2xl border border-gray-100 dark:border-slate-700/60 bg-white dark:bg-slate-900 shadow-sm">
          <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 dark:border-slate-700/60 p-4">
            <h2 className="font-black text-gray-900 dark:text-slate-100 mr-auto">শপভিত্তিক অবস্থা</h2>
            <div className="flex w-full sm:w-auto gap-1 overflow-x-auto rounded-xl bg-gray-100 dark:bg-slate-800 p-1 text-xs font-bold [scrollbar-width:none]">
              {[
                ["all", `সব (${BN(shops.length)})`],
                ["paid", `পেইড (${BN(stats.paid)})`],
                ["free", `ফ্রি (${BN(stats.free)})`],
                ["expired", `মেয়াদ শেষ (${BN(stats.expired)})`],
              ].map(([key, text]) => (
                <button
                  key={key}
                  onClick={() => setFilter(key)}
                  className={`flex-1 sm:flex-none shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 transition ${
                    filter === key
                      ? "bg-white dark:bg-slate-700 text-gray-900 dark:text-slate-100 shadow-sm"
                      : "text-gray-500 dark:text-slate-400"
                  }`}
                >
                  {text}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-56">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                className={`${field} h-9 pl-8`}
                placeholder="শপ খুঁজুন"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          {visibleShops.length === 0 ? (
            <p className="py-12 text-center text-sm text-gray-400 dark:text-slate-500">কোনো শপ পাওয়া যায়নি।</p>
          ) : (
            <>
            <div className="divide-y divide-gray-100 dark:divide-slate-800 md:hidden">
              {visibleShops.map((s) => (
                <ShopCard
                  key={s._id}
                  shop={s}
                  onAssign={() => setAssignModal(s)}
                  onRenew={() => setRenewModal(s)}
                  onRemove={() => removeAddon(s)}
                  onReset={() => resetUsage(s)}
                />
              ))}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 dark:bg-slate-800/60 text-left text-xs font-bold text-gray-500 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">শপ</th>
                    <th className="px-4 py-2.5">প্যাকেজ</th>
                    <th className="px-4 py-2.5 min-w-45">ব্যবহার</th>
                    <th className="px-4 py-2.5">মেয়াদ</th>
                    <th className="px-4 py-2.5 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                  {visibleShops.map((s) => (
                    <ShopRow
                      key={s._id}
                      shop={s}
                      onAssign={() => setAssignModal(s)}
                      onRenew={() => setRenewModal(s)}
                      onRemove={() => removeAddon(s)}
                      onReset={() => resetUsage(s)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </section>
      </div>

      {pkgModal && (
        <PackageModal
          modal={pkgModal}
          onClose={() => setPkgModal(null)}
          onSaved={async (msg) => {
            setPkgModal(null);
            notify(msg);
            await loadAll();
          }}
        />
      )}

      {assignModal && (
        <AssignModal
          shop={assignModal}
          packages={packages}
          onClose={() => setAssignModal(null)}
          onSaved={async () => {
            setAssignModal(null);
            notify("প্যাকেজ চালু হয়েছে");
            await loadAll();
          }}
        />
      )}

      {renewModal && (
        <RenewModal
          shop={renewModal}
          pkg={packageById.get(
            String(
              renewModal.addon?.source === "paid"
                ? renewModal.addon.packageId
                : renewModal.addon?.expiredPaid?.packageId || renewModal.addon?.packageId,
            ),
          )}
          onClose={() => setRenewModal(null)}
          onSaved={async () => {
            setRenewModal(null);
            notify("মেয়াদ বাড়ানো হয়েছে");
            await loadAll();
          }}
        />
      )}

      {confirm && (
        <ConfirmDialog
          {...confirm}
          onClose={() => setConfirm(null)}
          onError={(m) => notify(m, "error")}
        />
      )}

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}

/* ================= SHOP ROW / CARD ================= */
// ডেস্কটপে টেবিলের row (ShopRow), মোবাইলে কার্ড (ShopCard) — দুটোই নিচের
// একই টুকরোগুলো (PackageCell, UsageCell, ExpiryCell, ShopActions) ব্যবহার করে

function shopState(shop) {
  const a = shop.addon || {};
  const isPaid = a.source === "paid";
  return {
    a,
    isPaid,
    // পেইড প্যাকেজের রেকর্ড আছে (চালু বা মেয়াদ শেষ) — রিনিউ/বাতিল তখনই প্রযোজ্য
    hasPaidRecord: isPaid || a.expired,
    expiredName: a.expiredPaid?.packageName || (a.source === "expired" ? a.packageName : null),
    // শপের প্ল্যানে Fraud Checker টিক নেই — কোনো প্যাকেজ দেওয়া যাবে না
    notInPlan: a.planAllowed === false,
  };
}

function PackageCell({ shop }) {
  const { a, isPaid, expiredName, notInPlan } = shopState(shop);
  if (notInPlan) {
    return (
      <span
        title="Plans পেজ থেকে এই প্ল্যানে Fraud Checker টিক দিলে চালু হবে"
        className="inline-block rounded-full bg-gray-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-gray-500 dark:text-slate-400"
      >
        প্ল্যানে নেই
      </span>
    );
  }
  if (a.active) {
    return (
      <div>
        <p className="font-semibold">{a.packageName}</p>
        <span
          className={`mt-0.5 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
            isPaid
              ? "bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-400"
              : "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
          }`}
        >
          {isPaid ? "সরাসরি দেওয়া" : "ফ্রি · প্ল্যান থেকে"}
        </span>
        {expiredName && (
          <p className="mt-0.5 text-[10px] text-red-500 dark:text-red-400">আগের {expiredName} মেয়াদ শেষ</p>
        )}
      </div>
    );
  }
  if (expiredName) {
    return (
      <div>
        <p className="font-semibold">{expiredName}</p>
        <span className="mt-0.5 inline-block rounded-full bg-red-50 dark:bg-red-500/10 px-2 py-0.5 text-[10px] font-bold text-red-700 dark:text-red-400">
          মেয়াদ শেষ
        </span>
      </div>
    );
  }
  return <span className="text-xs text-gray-400 dark:text-slate-500">—</span>;
}

function UsageCell({ shop }) {
  const { a } = shopState(shop);
  if (!a.active) return <span className="text-xs text-gray-400 dark:text-slate-500">—</span>;
  const pct = a.unlimited ? 0 : Math.min(100, (a.used / Math.max(1, a.checkLimit)) * 100);
  const bar = pct >= 90 ? "bg-red-500" : pct >= 70 ? "bg-amber-500" : "bg-indigo-500";
  return (
    <div>
      {a.unlimited ? (
        <p className="text-xs">
          <b>{BN(a.used)}</b> চেক <span className="text-gray-400">(আনলিমিটেড)</span>
        </p>
      ) : (
        <>
          <p className="text-xs">
            <b>{BN(a.used)}</b> / {BN(a.checkLimit)}{" "}
            <span className="text-gray-400">{USED_WORD[a.limitPeriod] || "এই মাসে"}</span>
          </p>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-slate-800">
            <div className={`h-full ${bar}`} style={{ width: `${pct}%` }} />
          </div>
        </>
      )}
      <p
        className={`mt-1 text-[10px] font-semibold ${
          shop.autoCheck ? "text-amber-600 dark:text-amber-400" : "text-gray-400 dark:text-slate-500"
        }`}
      >
        অটো চেক: {shop.autoCheck ? "চালু" : "বন্ধ"}
      </p>
    </div>
  );
}

function ExpiryCell({ shop }) {
  const { a, isPaid, expiredName } = shopState(shop);
  if (isPaid) {
    return (
      <div className="text-xs">
        <p>{formatDate(a.expiresAt)}</p>
        <p
          className={
            a.daysLeft <= 7 ? "font-bold text-amber-600 dark:text-amber-400" : "text-gray-400 dark:text-slate-500"
          }
        >
          {BN(a.daysLeft)} দিন বাকি
        </p>
      </div>
    );
  }
  if (a.isFree) return <span className="text-xs text-gray-400 dark:text-slate-500">মেয়াদ নেই</span>;
  if (expiredName) {
    return <p className="text-xs text-red-500">{formatDate(a.expiredPaid?.expiresAt || a.expiresAt)}</p>;
  }
  return <span className="text-xs text-gray-400 dark:text-slate-500">—</span>;
}

function ShopActions({ shop, onAssign, onRenew, onRemove, onReset, block = false }) {
  const { a, isPaid, hasPaidRecord, notInPlan } = shopState(shop);
  const canReset = a.active && Number(a.used) > 0;
  if (notInPlan) {
    return block ? (
      <p className="text-[11px] text-gray-400 dark:text-slate-500">
        Plans পেজে এই প্ল্যানে "Fraud Checker" টিক দিলে চালু হবে
      </p>
    ) : null;
  }
  return (
    <div className={`flex gap-1.5 ${block ? "" : "justify-end"}`}>
      <button
        onClick={onAssign}
        className={`h-9 sm:h-8 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3 text-xs font-bold text-white transition ${
          block ? "flex-1" : ""
        }`}
      >
        {isPaid ? "পরিবর্তন" : "আপগ্রেড"}
      </button>
      {canReset && (
        <button
          onClick={onReset}
          title="লিমিট রিসেট"
          aria-label="লিমিট রিসেট"
          className="h-9 w-9 sm:h-8 sm:w-8 grid place-items-center rounded-lg border border-amber-200 dark:border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/10"
        >
          <TimerReset size={14} />
        </button>
      )}
      {hasPaidRecord && (
        <>
          <button
            onClick={onRenew}
            title="রিনিউ"
            aria-label="রিনিউ"
            className="h-9 w-9 sm:h-8 sm:w-8 grid place-items-center rounded-lg border border-gray-200 dark:border-slate-600 text-gray-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800"
          >
            <RotateCcw size={14} />
          </button>
          <button
            onClick={onRemove}
            title="পেইড প্যাকেজ বাতিল"
            aria-label="পেইড প্যাকেজ বাতিল"
            className="h-9 w-9 sm:h-8 sm:w-8 grid place-items-center rounded-lg border border-red-200 dark:border-red-500/30 text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10"
          >
            <XCircle size={14} />
          </button>
        </>
      )}
    </div>
  );
}

function ShopRow({ shop, ...actions }) {
  return (
    <tr className="text-gray-800 dark:text-slate-200">
      <td className="px-4 py-3">
        <p className="font-bold">{shop.name}</p>
        <p className="text-[11px] text-gray-400 dark:text-slate-500">
          {shop.domain || shop.slug} · {shop.plan}
        </p>
      </td>
      <td className="px-4 py-3">
        <PackageCell shop={shop} />
      </td>
      <td className="px-4 py-3">
        <UsageCell shop={shop} />
      </td>
      <td className="px-4 py-3">
        <ExpiryCell shop={shop} />
      </td>
      <td className="px-4 py-3">
        <ShopActions shop={shop} {...actions} />
      </td>
    </tr>
  );
}

/** মোবাইল — টেবিলের বদলে কার্ড */
function ShopCard({ shop, ...actions }) {
  const { a } = shopState(shop);
  return (
    <div className="space-y-3 p-4 text-gray-800 dark:text-slate-200">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-bold truncate">{shop.name}</p>
          <p className="text-[11px] text-gray-400 dark:text-slate-500 truncate">
            {shop.domain || shop.slug} · {shop.plan}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <PackageCell shop={shop} />
        </div>
      </div>

      {(a.active || a.expired) && (
        <div className="grid grid-cols-2 gap-3 rounded-xl bg-gray-50 dark:bg-slate-800/50 p-3">
          <div className="min-w-0">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-gray-400 dark:text-slate-500">ব্যবহার</p>
            <UsageCell shop={shop} />
          </div>
          <div className="min-w-0">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-gray-400 dark:text-slate-500">মেয়াদ</p>
            <ExpiryCell shop={shop} />
          </div>
        </div>
      )}

      <ShopActions shop={shop} {...actions} block />
    </div>
  );
}

/* ================= MODALS ================= */

function Shell({ title, subtitle, onClose, children, footer }) {
  return (
    <>
      <div className="fixed inset-0 z-60 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed inset-0 z-60 flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-none">
        <div className="pointer-events-auto w-full sm:max-w-lg max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-transparent dark:border-slate-700 shadow-2xl">
          <div className="flex items-start gap-3 border-b border-gray-100 dark:border-slate-800 px-5 pt-5 pb-4">
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-bold text-gray-900 dark:text-slate-100">{title}</h3>
              {subtitle && <p className="mt-0.5 text-sm text-gray-500 dark:text-slate-400">{subtitle}</p>}
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="h-8 w-8 grid place-items-center rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-800"
            >
              <X size={18} />
            </button>
          </div>
          <div className="overflow-y-auto px-5 py-4 space-y-4">{children}</div>
          <div className="flex justify-end gap-2 border-t border-gray-100 dark:border-slate-800 px-5 py-3">{footer}</div>
        </div>
      </div>
    </>
  );
}

function Buttons({ onClose, onSubmit, saving, text = "সেভ করুন", danger = false }) {
  return (
    <>
      <button
        onClick={onClose}
        className="h-10 rounded-xl border border-gray-200 dark:border-slate-600 px-4 text-sm font-bold text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800"
      >
        বাতিল
      </button>
      <button
        onClick={onSubmit}
        disabled={saving}
        className={`inline-flex items-center gap-1.5 h-10 rounded-xl px-4 text-sm font-bold text-white disabled:opacity-60 transition ${
          danger ? "bg-red-600 hover:bg-red-700" : "bg-indigo-600 hover:bg-indigo-700"
        }`}
      >
        {saving && <Loader2 size={15} className="animate-spin" />}
        {text}
      </button>
    </>
  );
}

function ErrorLine({ error }) {
  return error ? (
    <p className="rounded-xl bg-red-50 dark:bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">{error}</p>
  ) : null;
}

function PackageModal({ modal, onClose, onSaved }) {
  const isEdit = modal.mode === "edit";
  const [form, setForm] = useState(isEdit ? formFromPackage(modal.pkg) : emptyPackage());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) =>
    setForm((f) => ({ ...f, [k]: e?.target ? (e.target.type === "checkbox" ? e.target.checked : e.target.value) : e }));

  const submit = async () => {
    if (!form.name.trim()) return setError("প্যাকেজের নাম দিন");
    const billingDays =
      form.billingMode === "monthly" ? 30 : form.billingMode === "yearly" ? 365 : Number(form.billingDays);
    if (!(billingDays >= 1)) return setError("মেয়াদ (দিন) সঠিক নয়");
    if (!form.unlimited && !(Number(form.checkLimit) >= 1)) return setError("চেক লিমিট দিন (অথবা আনলিমিটেড টিক দিন)");

    setSaving(true);
    setError("");
    try {
      const body = JSON.stringify({
        name: form.name.trim(),
        description: form.description.trim(),
        price: Number(form.price) || 0,
        originalPrice: Number(form.originalPrice) || 0,
        billingDays,
        checkLimit: form.unlimited ? 0 : Number(form.checkLimit),
        limitPeriod: form.limitPeriod,
        order: Number(form.order) || 0,
        isVisible: form.isVisible,
        isPopular: form.isPopular,
        isDefault: form.isDefault,
      });
      if (isEdit) await api(`/${modal.pkg._id}`, { method: "PATCH", body });
      else await api("", { method: "POST", body });
      onSaved(isEdit ? "প্যাকেজ আপডেট হয়েছে" : "প্যাকেজ তৈরি হয়েছে");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Shell
      title={isEdit ? "প্যাকেজ এডিট" : "নতুন প্যাকেজ"}
      subtitle={isEdit ? "চলমান শপগুলোর লিমিট বদলাবে না — রিনিউ করলে নতুন লিমিট পাবে।" : null}
      onClose={onClose}
      footer={<Buttons onClose={onClose} onSubmit={submit} saving={saving} />}
    >
      <div>
        <label className={label}>প্যাকেজের নাম</label>
        <input className={field} value={form.name} onChange={set("name")} placeholder="যেমন: Basic" />
      </div>
      <div>
        <label className={label}>বিবরণ (ঐচ্ছিক)</label>
        <input className={field} value={form.description} onChange={set("description")} placeholder="ছোট শপের জন্য" />
      </div>

      <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-3">
        <div>
          <label className={label}>দাম (৳)</label>
          <input type="number" min="0" className={field} value={form.price} onChange={set("price")} />
        </div>
        <div>
          <label className={label}>আগের দাম (৳, ঐচ্ছিক)</label>
          <input type="number" min="0" className={field} value={form.originalPrice} onChange={set("originalPrice")} />
        </div>
      </div>

      <div>
        <label className={label}>প্যাকেজের মেয়াদ</label>
        <div className="grid grid-cols-3 gap-2">
          {[
            ["monthly", "মাসিক"],
            ["yearly", "বাৎসরিক"],
            ["custom", "কাস্টম"],
          ].map(([k, t]) => (
            <button
              key={k}
              type="button"
              onClick={() => set("billingMode")(k)}
              className={`h-10 rounded-xl border text-sm font-bold transition ${
                form.billingMode === k
                  ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                  : "border-gray-200 dark:border-slate-600 text-gray-600 dark:text-slate-300"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        {form.billingMode === "custom" && (
          <input
            type="number"
            min="1"
            className={`${field} mt-2`}
            value={form.billingDays}
            onChange={set("billingDays")}
            placeholder="কত দিন"
          />
        )}
      </div>

      <div className="rounded-xl border border-gray-100 dark:border-slate-800 p-3 space-y-3">
        <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-slate-300">
          <input type="checkbox" checked={form.unlimited} onChange={set("unlimited")} className="h-4 w-4" />
          আনলিমিটেড চেক
        </label>
        {!form.unlimited && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label}>কতগুলো চেক</label>
              <input type="number" min="1" className={field} value={form.checkLimit} onChange={set("checkLimit")} />
            </div>
            <div>
              <label className={label}>লিমিট রিসেট</label>
              <select className={field} value={form.limitPeriod} onChange={set("limitPeriod")}>
                <option value="daily">প্রতিদিন</option>
                <option value="monthly">প্রতি মাসে</option>
                <option value="yearly">প্রতি বছরে</option>
              </select>
            </div>
          </div>
        )}
        <p className="text-[11px] text-gray-500 dark:text-slate-400">
          দৈনিক লিমিট বাংলাদেশ সময় রাত ১২টায় রিসেট হয়; মাস/বছর গোনা হয় শপে প্যাকেজ চালুর তারিখ থেকে। শুধু সফল কুরিয়ার চেক গোনা হয়। দাম ০ দিলে "ফ্রি" দেখাবে।
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-slate-300">
          <input type="checkbox" checked={form.isVisible} onChange={set("isVisible")} className="h-4 w-4" />
          <Eye size={14} /> শপ-admin দেখবে
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-slate-300">
          <input type="checkbox" checked={form.isPopular} onChange={set("isPopular")} className="h-4 w-4" />
          <Sparkles size={14} /> জনপ্রিয়
        </label>
      </div>

      <label className="flex items-start gap-2 rounded-xl border border-emerald-200 dark:border-emerald-500/25 bg-emerald-50/60 dark:bg-emerald-500/5 p-3 text-sm text-gray-700 dark:text-slate-300">
        <input type="checkbox" checked={form.isDefault} onChange={set("isDefault")} className="mt-0.5 h-4 w-4" />
        <span>
          <b>ফ্রি প্যাকেজ (প্ল্যানভিত্তিক)</b>
          <span className="block text-xs text-gray-500 dark:text-slate-400">
            Plans পেজে যে প্ল্যানে "Fraud Checker" টিক দেবেন, সেই প্ল্যানের শপ এটা ডিফল্ট ভাবে পাবে, মেয়াদ ছাড়া।
            একটাই ফ্রি প্যাকেজ থাকে — এটা টিক দিলে আগেরটা থেকে সরে যাবে।
          </span>
        </span>
      </label>

      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2 text-sm">
          <span className="font-semibold text-gray-700 dark:text-slate-300">ক্রম</span>
          <input type="number" className={`${field} h-9 w-20`} value={form.order} onChange={set("order")} />
        </div>
      </div>

      <ErrorLine error={error} />
    </Shell>
  );
}

function AssignModal({ shop, packages, onClose, onSaved }) {
  const current = shop.addon?.packageId ? String(shop.addon.packageId) : "";
  const [packageId, setPackageId] = useState(current || packages[0]?._id || "");
  const pkg = packages.find((p) => String(p._id) === String(packageId));
  const [startDate, setStartDate] = useState(todayInput());
  const [days, setDays] = useState(pkg?.billingDays || 30);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (pkg) setDays(pkg.billingDays);
  }, [packageId]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    if (!packageId) return setError("প্যাকেজ সিলেক্ট করুন");
    setSaving(true);
    setError("");
    try {
      await api(`/shops/${shop._id}`, {
        method: "PUT",
        body: JSON.stringify({ packageId, startDate, days: Number(days) }),
      });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Shell
      title={shop.addon?.source === "paid" ? "প্যাকেজ পরিবর্তন" : "প্যাকেজ চালু করুন"}
      subtitle={shop.name}
      onClose={onClose}
      footer={<Buttons onClose={onClose} onSubmit={submit} saving={saving} text="চালু করুন" />}
    >
      {packages.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-slate-400">আগে একটা প্যাকেজ তৈরি করুন।</p>
      ) : (
        <>
          <div className="space-y-2">
            {packages.map((p) => (
              <label
                key={p._id}
                className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition ${
                  String(packageId) === String(p._id)
                    ? "border-indigo-500 bg-indigo-50/60 dark:bg-indigo-500/10"
                    : "border-gray-200 dark:border-slate-700"
                }`}
              >
                <input
                  type="radio"
                  name="pkg"
                  checked={String(packageId) === String(p._id)}
                  onChange={() => setPackageId(p._id)}
                />
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-gray-900 dark:text-slate-100">
                    {p.name} {!p.isVisible && <span className="text-[10px] text-gray-400">(Hidden)</span>}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-slate-400">
                    {priceText(p)} · {limitText(p.checkLimit, p.limitPeriod)}
                  </p>
                </div>
              </label>
            ))}
          </div>
          <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-3">
            <div>
              <label className={label}>শুরুর তারিখ</label>
              <input type="date" className={field} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div>
              <label className={label}>মেয়াদ (দিন)</label>
              <input type="number" min="1" className={field} value={days} onChange={(e) => setDays(e.target.value)} />
            </div>
          </div>
          {shop.addon?.source === "paid" && (
            <p className="rounded-xl bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
              পরিবর্তন করলে নতুন করে শুরু হবে এবং ব্যবহারের হিসাব শূন্য থেকে গোনা হবে। শুধু মেয়াদ বাড়াতে চাইলে রিনিউ ব্যবহার করুন।
            </p>
          )}
        </>
      )}
      <ErrorLine error={error} />
    </Shell>
  );
}

function RenewModal({ shop, pkg, onClose, onSaved }) {
  const [days, setDays] = useState(pkg?.billingDays || 30);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const a = shop.addon || {};
  const paidActive = a.source === "paid";
  const paidName = paidActive ? a.packageName : a.expiredPaid?.packageName || a.packageName;
  const paidExpires = paidActive ? a.expiresAt : a.expiredPaid?.expiresAt || a.expiresAt;

  const submit = async () => {
    setSaving(true);
    setError("");
    try {
      await api(`/shops/${shop._id}/renew`, { method: "POST", body: JSON.stringify({ days: Number(days) }) });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Shell
      title="মেয়াদ বাড়ান"
      subtitle={`${shop.name} · ${paidName}`}
      onClose={onClose}
      footer={<Buttons onClose={onClose} onSubmit={submit} saving={saving} text="রিনিউ করুন" />}
    >
      <div>
        <label className={label}>কত দিন বাড়বে</label>
        <div className="flex gap-2">
          {[30, 365].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={`h-10 flex-1 rounded-xl border text-sm font-bold ${
                Number(days) === d
                  ? "border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300"
                  : "border-gray-200 dark:border-slate-600 text-gray-600 dark:text-slate-300"
              }`}
            >
              {d === 30 ? "১ মাস" : "১ বছর"}
            </button>
          ))}
          <input type="number" min="1" className={`${field} w-20 sm:w-28`} value={days} onChange={(e) => setDays(e.target.value)} />
        </div>
      </div>
      <p className="text-xs text-gray-500 dark:text-slate-400">
        {paidActive
          ? `বর্তমান মেয়াদ (${formatDate(paidExpires)}) শেষ হওয়ার পর থেকে যোগ হবে, ব্যবহারের হিসাব অক্ষত থাকবে।`
          : "মেয়াদ শেষ হয়ে গেছে — আজ থেকে নতুন করে শুরু হবে।"}
        {pkg ? "" : " (মূল প্যাকেজটি ডিলিট হয়ে গেছে — আগের লিমিটই থাকবে।)"}
      </p>
      <ErrorLine error={error} />
    </Shell>
  );
}

function ConfirmDialog({ title, body, danger, action, onClose, onError }) {
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    setSaving(true);
    try {
      await action();
      onClose();
    } catch (err) {
      onError(err.message);
      setSaving(false);
    }
  };
  return (
    <Shell
      title={title}
      onClose={onClose}
      footer={<Buttons onClose={onClose} onSubmit={submit} saving={saving} text="নিশ্চিত" danger={danger} />}
    >
      <p className="text-sm text-gray-600 dark:text-slate-400">{body}</p>
    </Shell>
  );
}
