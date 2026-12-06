"use client";

import { useState } from "react";
import { ShieldCheck, ShieldAlert, CalendarClock, Sparkles, Check, RotateCcw, Zap, Loader2 } from "lucide-react";
import useFraudAddon, { saveFraudAutoCheck } from "../hooks/useFraudAddon";
import { periodLabel } from "./orders/shared/fraudCheck";
import { FraudAddonSkeleton } from "./Skeleton/PlanSkeleton";

/**
 * 🛡️ Courier Fraud Checker add-on — "আমার প্ল্যান" পেজের কার্ড
 * - শপের প্ল্যানে Fraud Checker না থাকলে: কার্ডই দেখায় না
 * - প্ল্যানে থাকলে ডিফল্ট ফ্রি প্যাকেজ চালু: কত চেক ব্যবহার হয়েছে, অটো-চেক সুইচ,
 *   আর আপগ্রেডের জন্য পেইড প্যাকেজ (লিমিট শেষ হলে আপগ্রেড করতে বলা হয়)
 * - পেইড চালু থাকলে: প্যাকেজ, মেয়াদ, ব্যবহার; মেয়াদ শেষ হলে রিনিউ অপশন
 */

const BN = (n) => Number(n || 0).toLocaleString("bn-BD");
const formatTaka = (n) => `৳${BN(n)}`;
const billingText = (days) => {
  const d = Number(days) || 0;
  if (d === 30) return "/মাস";
  if (d === 90) return "/৩ মাস";
  if (d === 180) return "/৬ মাস";
  if (d === 365) return "/বছর";
  return d ? `/${BN(d)} দিন` : "";
};
const PERIOD_WORD = { daily: "প্রতিদিন", monthly: "মাসে", yearly: "বছরে" };
const limitText = (p) =>
  p.checkLimit > 0
    ? `${PERIOD_WORD[p.limitPeriod] || "মাসে"} ${BN(p.checkLimit)}টি চেক`
    : "আনলিমিটেড চেক";
const isFree = (p) => !Number(p.price);
const formatDate = (d) =>
  d ? new Date(d).toLocaleDateString("bn-BD", { day: "numeric", month: "long", year: "numeric" }) : "—";

const BENEFITS = [
  "প্রতিটা অর্ডারে কাস্টমারের সব কুরিয়ারের ডেলিভারি সাকসেস রেট",
  "চাইলে নতুন অর্ডার আসলেই অটো-চেক — ঝুঁকিপূর্ণ কাস্টমার আগেই চিনুন",
  "ফেক অর্ডার ও রিটার্ন কমিয়ে কুরিয়ার খরচ বাঁচান",
];

export default function FraudAddonCard({ whatsappNumber }) {
  const state = useFraudAddon();
  if (!state) return <FraudAddonSkeleton />; // লোড হচ্ছে

  const { addon, packages = [] } = state;
  // প্ল্যানে Fraud Checker নেই — কোনো অপশনই দেখানো হবে না
  if (addon?.planAllowed === false) return null;
  const freeLimitReached = addon?.active && addon.isFree && !addon.unlimited && addon.remaining === 0;

  const waLink = (text) =>
    whatsappNumber ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(text)}` : null;

  // মেয়াদ শেষ হওয়া পেইড প্যাকেজ (ফ্রি-তে ফিরে এসেছে, বা ফ্রি-ও নেই)
  const expiredName = addon?.expiredPaid?.packageName || (addon?.source === "expired" ? addon.packageName : null);
  const expiredAt = addon?.expiredPaid?.expiresAt || addon?.expiresAt;

  return (
    <section className="mb-6 overflow-hidden rounded-2xl border border-indigo-100 dark:border-indigo-500/20 bg-white dark:bg-slate-900 shadow-sm">
      <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 dark:border-slate-700/60 p-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
          {addon?.expired && !addon.active ? <ShieldAlert size={20} /> : <ShieldCheck size={20} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-indigo-500 dark:text-indigo-400">
            Add-on
          </p>
          <h2 className="font-black text-gray-900 dark:text-slate-100">Courier Fraud Checker</h2>
        </div>
        {addon?.active ? (
          <span className="rounded-full border border-emerald-200 dark:border-emerald-500/25 bg-emerald-50 dark:bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
            চালু · {addon.packageName}
            {addon.isFree ? " (ফ্রি)" : ""}
          </span>
        ) : addon?.expired ? (
          <span className="rounded-full border border-red-200 dark:border-red-500/25 bg-red-50 dark:bg-red-500/10 px-2.5 py-1 text-[11px] font-bold text-red-700 dark:text-red-400">
            মেয়াদ শেষ
          </span>
        ) : (
          <span className="rounded-full border border-gray-200 dark:border-slate-600 bg-gray-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-gray-600 dark:text-slate-300">
            চালু নেই
          </span>
        )}
      </div>

      {addon?.active && <ActiveBody addon={addon} />}
      {addon?.active && (
        <AutoCheckToggle enabled={Boolean(state.autoCheck)} allowed={state.autoCheckAllowed !== false} />
      )}

      {/* ফ্রি-তে থাকলে আপগ্রেড অপশন, কিছুই চালু না থাকলে ফিচার পরিচিতি + প্যাকেজ */}
      {(!addon?.active || addon.isFree) && (
        <div className={`p-4 space-y-4 ${addon?.active ? "pt-0" : ""}`}>
          {expiredName ? (
            <div className="rounded-xl border border-red-200 dark:border-red-500/25 bg-red-50 dark:bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-300">
              <p className="font-bold">
                {expiredName} প্যাকেজের মেয়াদ {formatDate(expiredAt)} তারিখে শেষ হয়েছে।
              </p>
              <p className="mt-0.5 text-xs">
                {addon?.isFree
                  ? `এখন ফ্রি প্যাকেজ চলছে (${limitText(addon)})। রিনিউ করলে আগের লিমিট ফিরে পাবেন।`
                  : "অর্ডারে fraud check এখন বন্ধ আছে। রিনিউ করলে আবার চালু হবে।"}
              </p>
              {waLink(`আসসালামু আলাইকুম, আমার শপের Fraud Checker (${expiredName}) প্যাকেজ রিনিউ করতে চাই।`) && (
                <a
                  href={waLink(`আসসালামু আলাইকুম, আমার শপের Fraud Checker (${expiredName}) প্যাকেজ রিনিউ করতে চাই।`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-700 px-3 py-1.5 text-xs font-bold text-white transition"
                >
                  <RotateCcw size={13} /> রিনিউ করতে যোগাযোগ করুন
                </a>
              )}
            </div>
          ) : freeLimitReached ? (
            <div className="rounded-xl border border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
              <p className="font-bold">ফ্রি প্যাকেজের লিমিট শেষ!</p>
              <p className="mt-0.5 text-xs">
                {limitText(addon)} — {addon.limitPeriod === "daily" ? "আজকের" : "এই সময়ের"} সব চেক ব্যবহার হয়ে গেছে।
                আরও চেক করতে নিচের যেকোনো প্যাকেজে আপগ্রেড করুন।
              </p>
            </div>
          ) : addon?.isFree ? (
            packages.length > 0 && (
              <p className="text-sm font-bold text-gray-800 dark:text-slate-200">
                আরও চেক দরকার? প্যাকেজ আপগ্রেড করুন:
              </p>
            )
          ) : (
            <ul className="space-y-1.5">
              {BENEFITS.map((b) => (
                <li key={b} className="flex gap-2 text-sm text-gray-700 dark:text-slate-300">
                  <Check size={16} className="mt-0.5 shrink-0 text-emerald-500" />
                  {b}
                </li>
              ))}
            </ul>
          )}

          {packages.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {packages.map((p) => {
                const link = waLink(
                  `আসসালামু আলাইকুম, আমি আমার শপে Fraud Checker "${p.name}" প্যাকেজ (${
                    isFree(p) ? "ফ্রি" : `${formatTaka(p.price)}${billingText(p.billingDays)}`
                  }) ${addon?.isFree ? "আপগ্রেড" : "চালু"} করতে চাই।`,
                );
                return (
                  <div
                    key={p._id}
                    className={`relative rounded-xl border p-3.5 ${
                      p.isPopular
                        ? "border-indigo-300 dark:border-indigo-500/40 ring-2 ring-indigo-100 dark:ring-indigo-500/15"
                        : "border-gray-200 dark:border-slate-700"
                    }`}
                  >
                    {p.isPopular && (
                      <span className="absolute -top-2.5 right-3 inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        <Sparkles size={10} /> জনপ্রিয়
                      </span>
                    )}
                    <p className="font-black text-gray-900 dark:text-slate-100">{p.name}</p>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      {isFree(p) ? (
                        <span className="text-xl font-black text-emerald-600 dark:text-emerald-400">ফ্রি</span>
                      ) : (
                        <>
                          <span className="text-xl font-black text-gray-900 dark:text-slate-100">
                            {formatTaka(p.price)}
                          </span>
                          <span className="text-xs text-gray-500 dark:text-slate-400">{billingText(p.billingDays)}</span>
                        </>
                      )}
                      {p.originalPrice > p.price && (
                        <span className="text-xs text-gray-400 line-through">{formatTaka(p.originalPrice)}</span>
                      )}
                    </div>
                    <p className="mt-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400">{limitText(p)}</p>
                    {p.description && (
                      <p className="mt-1.5 text-xs text-gray-500 dark:text-slate-400 leading-relaxed">{p.description}</p>
                    )}
                    {link && (
                      <a
                        href={link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-3 flex h-9 items-center justify-center rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white transition"
                      >
                        {addon?.isFree ? "আপগ্রেড করতে যোগাযোগ করুন" : "চালু করতে যোগাযোগ করুন"}
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function ActiveBody({ addon }) {
  const pct = addon.unlimited ? 0 : Math.min(100, (addon.used / Math.max(1, addon.checkLimit)) * 100);
  const barColor = pct >= 90 ? "bg-red-500" : pct >= 70 ? "bg-amber-500" : "bg-indigo-500";
  const expiringSoon = addon.daysLeft <= 7;

  return (
    <div className="grid gap-3 p-4 sm:grid-cols-2">
      <div className="rounded-xl border border-gray-100 dark:border-slate-700/60 p-3">
        <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500 dark:text-slate-400">
          {periodLabel(addon.limitPeriod)} ব্যবহার
        </p>
        <p className="mt-1 text-2xl font-black text-gray-900 dark:text-slate-100">
          {BN(addon.used)}
          <span className="text-sm font-bold text-gray-400 dark:text-slate-500">
            {addon.unlimited ? " চেক (আনলিমিটেড)" : ` / ${BN(addon.checkLimit)} চেক`}
          </span>
        </p>
        {!addon.unlimited && (
          <>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-slate-800">
              <div className={`h-full ${barColor} transition-all`} style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-1.5 text-[11px] text-gray-500 dark:text-slate-400">
              {addon.remaining > 0
                ? `আর ${BN(addon.remaining)}টি চেক বাকি`
                : addon.isFree
                  ? "ফ্রি লিমিট শেষ — আরও চেক করতে প্যাকেজ আপগ্রেড করুন"
                  : "লিমিট শেষ — নতুন চেক বন্ধ, আগের রিপোর্ট দেখা যাবে"}
              {addon.limitPeriod === "daily"
                ? " · প্রতিদিন রাত ১২টায় রিসেট"
                : addon.windowEnd
                  ? ` · রিসেট ${formatDate(addon.windowEnd)}`
                  : ""}
            </p>
          </>
        )}
      </div>

      {addon.isFree ? (
        <div className="rounded-xl border border-emerald-100 dark:border-emerald-500/20 bg-emerald-50/50 dark:bg-emerald-500/5 p-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">ফ্রি প্যাকেজ</p>
          <p className="mt-1 text-base font-black text-gray-900 dark:text-slate-100">কোনো মেয়াদ নেই</p>
          <p className="mt-1 text-xs text-gray-600 dark:text-slate-400">
            আপনার প্ল্যানে অন্তর্ভুক্ত — {limitText(addon)}। আরও বেশি চেক লাগলে নিচের যেকোনো প্যাকেজ নিন।
          </p>
        </div>
      ) : (
      <div className="rounded-xl border border-gray-100 dark:border-slate-700/60 p-3">
        <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500 dark:text-slate-400">মেয়াদ</p>
        <p className="mt-1 flex items-center gap-1.5 text-base font-black text-gray-900 dark:text-slate-100">
          <CalendarClock size={16} className="text-indigo-500" />
          {formatDate(addon.expiresAt)}
        </p>
        <p
          className={`mt-1 text-xs font-semibold ${
            expiringSoon ? "text-amber-600 dark:text-amber-400" : "text-gray-500 dark:text-slate-400"
          }`}
        >
          {BN(addon.daysLeft)} দিন বাকি{expiringSoon ? " — শীঘ্রই রিনিউ করুন" : ""}
        </p>
        <p className="mt-1 text-[11px] text-gray-400 dark:text-slate-500">
          শুধু সফল কুরিয়ার চেক গোনা হয়; আগে চেক করা রিপোর্ট আবার দেখতে কোনো চেক লাগে না।
        </p>
      </div>
      )}
    </div>
  );
}

/** নতুন অর্ডারে অটো-চেক সুইচ — শপের সেটিং, ডিফল্ট বন্ধ */
function AutoCheckToggle({ enabled, allowed }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const toggle = async () => {
    if (!allowed || saving) return;
    setSaving(true);
    setError("");
    try {
      await saveFraudAutoCheck(!enabled);
    } catch (err) {
      setError(err?.message || "সেভ করা যায়নি");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-4 mb-4 flex items-start gap-3 rounded-xl border border-gray-100 dark:border-slate-700/60 p-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400">
        <Zap size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-gray-900 dark:text-slate-100">নতুন অর্ডারে অটো চেক</p>
        <p className="mt-0.5 text-xs text-gray-500 dark:text-slate-400 leading-relaxed">
          {allowed
            ? "চালু থাকলে প্রতিটা নতুন অনলাইন অর্ডারে নিজে থেকেই কাস্টমার চেক হবে — প্রতিটায় ১টি চেক খরচ হবে। বন্ধ থাকলে অর্ডার লিস্ট থেকে যেটা দরকার সেটা হাতে চেক করবেন।"
            : "প্ল্যাটফর্ম থেকে অটো চেক এখন বন্ধ রাখা আছে — অর্ডার লিস্ট থেকে হাতে চেক করুন।"}
        </p>
        {error && <p className="mt-1 text-xs font-semibold text-red-600 dark:text-red-400">{error}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled && allowed}
        aria-label="নতুন অর্ডারে অটো চেক"
        onClick={toggle}
        disabled={!allowed || saving}
        className={`relative mt-1 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50 ${
          enabled && allowed ? "bg-indigo-600" : "bg-gray-300 dark:bg-slate-600"
        }`}
      >
        {saving ? (
          <Loader2 size={14} className="absolute left-1/2 -translate-x-1/2 animate-spin text-white" />
        ) : (
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
              enabled && allowed ? "translate-x-5" : "translate-x-0.5"
            }`}
          />
        )}
      </button>
    </div>
  );
}
