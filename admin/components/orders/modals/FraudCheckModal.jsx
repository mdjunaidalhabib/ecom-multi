"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ShieldCheck,
  ShieldAlert,
  X,
  RefreshCw,
  Truck,
  Store,
  Info,
  AlertTriangle,
  PackageCheck,
  PackageX,
  Package,
  Flag,
} from "lucide-react";
import CopyButton from "../../CopyButton";
import { STATUS_LABEL } from "../shared/constants";
import {
  FRAUD_LEVELS,
  CONFIDENCE_LABEL,
  fetchOrderFraudCheck,
  timeAgo,
  usageText,
} from "../shared/fraudCheck";
import useFraudAddon, {
  refreshFraudAddon,
  setFraudAddon,
} from "../../../hooks/useFraudAddon";

/**
 * 🛡️ Courier Fraud Check রিপোর্ট
 * props:
 *  - order: যে অর্ডারের কাস্টমার চেক হবে (null হলে বন্ধ)
 *  - onClose()
 *  - onChecked(snapshot): নতুন snapshot পেলে (badge আপডেটের জন্য)
 */
export default function FraudCheckModal({ order, onClose, onChecked }) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const addon = useFraudAddon()?.addon;

  const run = useCallback(
    async (refresh = false) => {
      if (!order?._id) return;
      refresh ? setRefreshing(true) : setLoading(true);
      setError("");
      setErrorCode("");
      try {
        const data = await fetchOrderFraudCheck(order._id, { refresh });
        setReport(data.report);
        setFraudAddon(data.addon);
        onChecked?.(data.fraudCheck);
      } catch (err) {
        setError(err?.message || "Fraud check করা যায়নি");
        setErrorCode(err?.code || "");
        // প্যাকেজের মেয়াদ শেষ / প্ল্যান থেকে বাদ পড়লে লিস্টের badge-গুলোও লুকিয়ে যাবে
        if (err?.code === "ADDON_REQUIRED" || err?.code === "PLAN_NOT_INCLUDED") refreshFraudAddon();
        // লিমিট শেষ — usage আপডেট করে নাও (কার্ড/ফুটারে "আপগ্রেড" দেখাবে)
        if (err?.code === "QUOTA_EXCEEDED") refreshFraudAddon();
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    // onChecked ইচ্ছাকৃতভাবে বাদ — parent প্রতি render-এ নতুন function দিলে loop হতো
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [order?._id],
  );

  // শুধু অন্য অর্ডার খুললে আবার লোড — লিস্ট রিফ্রেশে একই অর্ডারের নতুন
  // object এলে বারবার API কল হবে না
  // dev-এ React StrictMode effect দুইবার চালায় — ref দিয়ে একই অর্ডারে একবারই
  // request (নাহলে দুইটা চেক কাটত)
  const isOpen = Boolean(order);
  const orderId = order?._id;
  const startedFor = useRef(null);
  useEffect(() => {
    if (!isOpen) {
      startedFor.current = null;
      return;
    }
    if (startedFor.current === orderId) return;
    startedFor.current = orderId;
    setReport(null);
    run(false);
  }, [isOpen, orderId, run]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!order) return null;

  const level = report ? FRAUD_LEVELS[report.risk.level] || FRAUD_LEVELS.new : null;

  return (
    <>
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-sm z-[60]"
        onClick={onClose}
      />
      <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 pointer-events-none">
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Courier Fraud Check"
          className="pointer-events-auto w-full sm:max-w-lg bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-transparent dark:border-slate-700 flex flex-col max-h-[92vh]"
        >
          {/* ===== HEADER ===== */}
          <div className="flex items-start gap-3 px-5 pt-5 pb-4 border-b border-gray-100 dark:border-slate-800">
            <div className="h-10 w-10 rounded-xl grid place-items-center shrink-0 bg-indigo-100 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
              <ShieldCheck size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-bold text-gray-900 dark:text-slate-100">
                Courier Fraud Check
              </h2>
              <div className="mt-0.5 flex items-center gap-1.5 text-sm text-gray-600 dark:text-slate-400 min-w-0">
                <span className="truncate">{order.billing?.name || "Customer"}</span>
                <span className="text-gray-300 dark:text-slate-600">·</span>
                <span className="font-mono">{report?.phone || order.billing?.phone}</span>
                <CopyButton value={report?.phone || order.billing?.phone} />
              </div>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="h-8 w-8 grid place-items-center rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition"
            >
              <X size={18} />
            </button>
          </div>

          {/* ===== BODY ===== */}
          <div className="px-5 py-4 overflow-y-auto space-y-4">
            {loading && <ReportSkeleton />}

            {!loading && error && !report && (
              <div className="rounded-xl border border-red-200 dark:border-red-500/25 bg-red-50 dark:bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300 flex items-start gap-2">
                <ShieldAlert size={18} className="shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-semibold">{error}</p>
                  {errorCode === "QUOTA_EXCEEDED" ? (
                    <a
                      href="/admin/plan"
                      className="mt-2 inline-flex items-center rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 text-xs font-bold text-white transition"
                    >
                      প্যাকেজ আপগ্রেড করুন
                    </a>
                  ) : errorCode !== "PLAN_NOT_INCLUDED" ? (
                    <button
                      onClick={() => run(false)}
                      className="mt-2 text-xs font-bold underline underline-offset-2"
                    >
                      আবার চেষ্টা করুন
                    </button>
                  ) : null}
                </div>
              </div>
            )}

            {!loading && report && level && (
              <>
                {/* HERO */}
                <div className={`rounded-2xl border p-4 flex items-center gap-4 ${level.soft}`}>
                  <ScoreRing score={report.risk.score} color={level.ring} />
                  <div className="min-w-0">
                    <div className="text-lg font-black leading-tight">{level.label}</div>
                    <p className="text-[13px] mt-1 leading-snug opacity-90">{level.advice}</p>
                    {report.risk.confidence !== "none" && (
                      <p className="text-[11px] mt-1.5 font-semibold opacity-75">
                        ডেটার নির্ভরযোগ্যতা: {CONFIDENCE_LABEL[report.risk.confidence]}
                      </p>
                    )}
                  </div>
                </div>

                <VerdictLine verdict={report.courier?.verdict} />

                <CourierNotice status={report.courierStatus} />
                {error && (
                  <Notice tone="warn" icon={AlertTriangle}>
                    {error}
                  </Notice>
                )}

                {/* COURIER HISTORY */}
                {report.courier && (
                  <section>
                    <SectionTitle
                      icon={Truck}
                      right={<RatioBadge summary={report.courier.summary} />}
                    >
                      সব কুরিয়ারের হিস্ট্রি
                    </SectionTitle>
                    <div className="grid grid-cols-3 gap-2">
                      <StatTile
                        icon={Package}
                        label="মোট পার্সেল"
                        value={
                          report.courier.summary.approxTotal > report.courier.summary.total
                            ? `~${report.courier.summary.approxTotal}`
                            : report.courier.summary.total
                        }
                      />
                      <StatTile
                        icon={PackageCheck}
                        label="ডেলিভার্ড"
                        value={report.courier.summary.success}
                        tone="text-emerald-600 dark:text-emerald-400"
                      />
                      <StatTile
                        icon={PackageX}
                        label="ফেরত/ক্যানসেল"
                        value={report.courier.summary.cancelled}
                        tone="text-red-600 dark:text-red-400"
                      />
                    </div>

                    {report.courier.couriers.some((c) => c.total > 0 || c.rateOnly) && (
                      <div className="mt-3 rounded-xl border border-gray-100 dark:border-slate-800 divide-y divide-gray-100 dark:divide-slate-800">
                        {report.courier.couriers
                          .filter((c) => c.total > 0 || c.rateOnly)
                          .map((c) => (
                            <CourierRow key={c.key} c={c} />
                          ))}
                      </div>
                    )}

                    {report.courier.couriers.some((c) => c.rateOnly) && (
                      <p className="mt-2 text-[11px] leading-snug text-gray-500 dark:text-slate-400">
                        * {report.courier.couriers.filter((c) => c.rateOnly).map((c) => c.name).join(", ")}{" "}
                        সঠিক পার্সেল সংখ্যা জানায় না — শুধু সফলতার হার ও আনুমানিক সংখ্যা।
                        তাই এটা ডেলিভার্ড/ফেরত সংখ্যায় যোগ হয়নি, কিন্তু স্কোরে ধরা হয়েছে।
                      </p>
                    )}
                  </section>
                )}

                {/* FRAUD REPORTS (মার্চেন্টদের দেওয়া) */}
                <FraudReports reports={report.courier?.reports} />

                {/* SHOP HISTORY */}
                <section>
                  <SectionTitle icon={Store}>এই শপে এই নাম্বারের অর্ডার</SectionTitle>
                  {report.shop.totalOrders === 0 ? (
                    <p className="text-sm text-gray-500 dark:text-slate-400">
                      এর আগে এই শপে কোনো অর্ডার নেই।
                    </p>
                  ) : (
                    <>
                      <div className="grid grid-cols-4 gap-2">
                        <MiniStat label="ডেলিভার্ড" value={report.shop.delivered} tone="text-emerald-600 dark:text-emerald-400" />
                        <MiniStat label="রিসিভ করেনি" value={report.shop.refused} tone="text-red-600 dark:text-red-400" />
                        <MiniStat label="আগেই ক্যানসেল" value={report.shop.cancelledBeforeShip} />
                        <MiniStat label="চলমান" value={report.shop.active} tone="text-blue-600 dark:text-blue-400" />
                      </div>
                      {report.shop.recent?.length > 0 && (
                        <ul className="mt-2 space-y-1">
                          {report.shop.recent.map((r) => (
                            <li
                              key={r._id}
                              className="flex items-center justify-between text-xs text-gray-600 dark:text-slate-400"
                            >
                              <span className="font-mono">#{r.orderNumber}</span>
                              <span>{new Date(r.createdAt).toLocaleDateString("en-GB")}</span>
                              <span>৳{r.total}</span>
                              <span className="font-semibold">{STATUS_LABEL[r.status] || r.status}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </section>

                {/* REASONS */}
                {report.risk.reasons?.length > 0 && (
                  <section>
                    <SectionTitle icon={Info}>কেন এই ফলাফল</SectionTitle>
                    <ul className="space-y-1.5">
                      {report.risk.reasons.map((r, i) => (
                        <li key={i} className="flex gap-2 text-[13px] text-gray-700 dark:text-slate-300">
                          <span className={`mt-1.5 h-1.5 w-1.5 rounded-full shrink-0 ${level.bar}`} />
                          <span>{r}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
          </div>

          {/* ===== FOOTER ===== */}
          <div className="px-5 py-3 border-t border-gray-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="min-w-0 text-[11px] text-gray-500 dark:text-slate-400 leading-tight">
              {report && (
                <p className="truncate">
                  {report.courier
                    ? `আপডেট ${timeAgo(report.courier.fetchedAt)}`
                    : `যাচাই ${timeAgo(report.checkedAt)}`}
                </p>
              )}
              {addon?.active && (
                <p
                  className={`truncate font-semibold mt-0.5 ${
                    !addon.unlimited && addon.remaining === 0
                      ? "text-red-600 dark:text-red-400"
                      : "text-gray-600 dark:text-slate-300"
                  }`}
                >
                  {usageText(addon)}
                  {!addon.unlimited && addon.remaining === 0 && (
                    <>
                      {" · "}
                      <a href="/admin/plan" className="underline underline-offset-2">
                        আপগ্রেড করুন
                      </a>
                    </>
                  )}
                </p>
              )}
            </div>
            <button
              onClick={() => run(true)}
              title="কুরিয়ার থেকে নতুন ডেটা আনবে — ১টি চেক গোনা হবে"
              disabled={
                loading ||
                refreshing ||
                (addon?.active && !addon.unlimited && addon.remaining === 0)
              }
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50 transition"
            >
              <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
              {refreshing ? "চেক হচ্ছে..." : "আবার চেক"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

/* ================= PIECES ================= */

function ScoreRing({ score, color }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const pct = score == null ? 0 : Math.max(0, Math.min(100, score));
  return (
    <div className="relative h-[76px] w-[76px] shrink-0">
      <svg viewBox="0 0 76 76" className="h-full w-full -rotate-90">
        <circle cx="38" cy="38" r={r} fill="none" strokeWidth="7" className="stroke-black/10 dark:stroke-white/10" />
        <circle
          cx="38"
          cy="38"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (pct / 100) * c}
          style={{ transition: "stroke-dashoffset .6s ease" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        {score == null ? (
          <span className="text-xs font-black">NEW</span>
        ) : (
          <span className="text-lg font-black leading-none">
            {score}
            <span className="text-[10px] font-bold">%</span>
          </span>
        )}
      </div>
    </div>
  );
}

function SectionTitle({ icon: Icon, children, right = null }) {
  return (
    <div className="flex items-center justify-between gap-2 mb-2">
      <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-gray-500 dark:text-slate-400 min-w-0">
        <Icon size={13} className="shrink-0" />
        <span className="truncate">{children}</span>
      </h3>
      {right}
    </div>
  );
}

/** BD Courier-এর নিজস্ব সফলতার হার (bdcourier.com যা দেখায়) */
function RatioBadge({ summary }) {
  const ratio = Number(summary?.ratio);
  const hasData = (summary?.total || 0) > 0 || (summary?.approxTotal || 0) > 0;
  if (!hasData || summary?.ratio == null || !Number.isFinite(ratio)) return null;
  const pct = Math.round(Math.max(0, Math.min(100, ratio)));
  const tone =
    pct >= 80
      ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-300"
      : pct >= 50
        ? "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300"
        : "border-red-200 bg-red-50 text-red-700 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-300";
  return (
    <span
      title="BD Courier অনুযায়ী সব কুরিয়ার মিলিয়ে ডেলিভারি সফলতার হার"
      className={`shrink-0 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold leading-none ${tone}`}
    >
      সফলতার হার: {pct}%
    </span>
  );
}

const VERDICT_DOT = {
  low: "bg-emerald-500",
  medium: "bg-amber-500",
  high: "bg-red-500",
};

/** BD Courier-এর নিজস্ব মতামত (reasons আলাদা দেখানো হয় না — risk.reasons-এ মেশানো আছে) */
function VerdictLine({ verdict }) {
  if (!verdict || (!verdict.label && !verdict.action)) return null;
  const dot = VERDICT_DOT[verdict.level] || "bg-gray-400 dark:bg-slate-500";
  return (
    <div className="flex items-center gap-2 px-1 text-xs text-gray-600 dark:text-slate-400">
      <span className={`h-2 w-2 rounded-full shrink-0 ${dot}`} />
      <span className="min-w-0">
        BD Courier মতামত:{" "}
        <b className="text-gray-800 dark:text-slate-200">{verdict.label || "—"}</b>
        {verdict.action && <> — {verdict.action}</>}
      </span>
    </div>
  );
}

const REPORTS_VISIBLE = 5;

function formatDate(v) {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB");
}

/** মার্চেন্টদের দেওয়া ফ্রড রিপোর্ট — না থাকলে কিছুই রেন্ডার করে না */
function FraudReports({ reports }) {
  const [showAll, setShowAll] = useState(false);
  const list = Array.isArray(reports) ? reports.filter(Boolean) : [];
  if (list.length === 0) return null;
  const visible = showAll ? list : list.slice(0, REPORTS_VISIBLE);
  return (
    <section>
      <SectionTitle icon={Flag}>মার্চেন্টদের ফ্রড রিপোর্ট ({list.length})</SectionTitle>
      <ul className="space-y-2">
        {visible.map((r, i) => {
          const date = formatDate(r.createdAt);
          return (
            <li
              key={r.id ?? i}
              className="rounded-xl border border-red-200 dark:border-red-500/25 bg-red-50/70 dark:bg-red-500/10 px-3 py-2.5"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  {r.courierLogo ? (
                    <img src={r.courierLogo} alt="" className="h-5 w-5 rounded object-contain bg-white shrink-0" />
                  ) : (
                    <Truck size={14} className="text-red-400 shrink-0" />
                  )}
                  <span className="font-semibold text-gray-800 dark:text-slate-200 truncate">
                    {r.courierName || "কুরিয়ার"}
                  </span>
                  {r.name && (
                    <>
                      <span className="text-red-300 dark:text-red-500/50">·</span>
                      <span className="text-gray-600 dark:text-slate-400 truncate">{r.name}</span>
                    </>
                  )}
                </div>
                {date && (
                  <span className="shrink-0 text-[11px] text-gray-500 dark:text-slate-400">{date}</span>
                )}
              </div>
              {r.details && (
                <p className="mt-1.5 text-[13px] leading-snug text-red-800 dark:text-red-200 whitespace-pre-line break-words">
                  {r.details}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {list.length > REPORTS_VISIBLE && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="mt-2 text-xs font-bold text-red-700 dark:text-red-300 underline underline-offset-2"
        >
          {showAll ? "কম দেখুন" : `আরও দেখুন (${list.length - REPORTS_VISIBLE})`}
        </button>
      )}
    </section>
  );
}

function StatTile({ icon: Icon, label, value, tone = "text-gray-900 dark:text-slate-100" }) {
  return (
    <div className="rounded-xl border border-gray-100 dark:border-slate-800 bg-gray-50/60 dark:bg-slate-800/50 p-2.5">
      <div className="flex items-center gap-1 text-[10px] font-semibold text-gray-500 dark:text-slate-400">
        <Icon size={12} />
        {label}
      </div>
      <div className={`text-xl font-black mt-0.5 ${tone}`}>{value}</div>
    </div>
  );
}

function MiniStat({ label, value, tone = "text-gray-900 dark:text-slate-100" }) {
  return (
    <div className="rounded-lg border border-gray-100 dark:border-slate-800 p-2 text-center">
      <div className={`text-base font-black ${tone}`}>{value}</div>
      <div className="text-[10px] text-gray-500 dark:text-slate-400 leading-tight">{label}</div>
    </div>
  );
}

function CourierRow({ c }) {
  // rate-only (SteadFast): সংখ্যা নেই, শুধু হার — বারে হারটুকুই সবুজ
  const successPct = c.rateOnly ? c.ratio : c.total ? (c.success / c.total) * 100 : 0;
  const cancelPct = c.rateOnly ? 0 : c.total ? (c.cancelled / c.total) * 100 : 0;
  return (
    <div className="px-3 py-2.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          {c.logo ? (
            <img src={c.logo} alt="" className="h-5 w-5 rounded object-contain bg-white" />
          ) : (
            <Truck size={14} className="text-gray-400" />
          )}
          <span className="font-semibold text-gray-800 dark:text-slate-200 truncate">{c.name}</span>
        </div>
        <span className="text-gray-500 dark:text-slate-400 shrink-0">
          {c.rateOnly ? (
            <span title="এই কুরিয়ার সঠিক সংখ্যা জানায় না, শুধু সফলতার হার">
              আনুমানিক {c.parcelRange || c.approx}টি পার্সেল
            </span>
          ) : (
            <>
              <b className="text-emerald-600 dark:text-emerald-400">{c.success}</b>
              {" / "}
              <b className="text-red-600 dark:text-red-400">{c.cancelled}</b>
              {" / "}
              {c.total}
            </>
          )}
          <span className="ml-1.5 font-bold text-gray-800 dark:text-slate-200">{Math.round(c.ratio)}%</span>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 w-full rounded-full bg-gray-100 dark:bg-slate-800 overflow-hidden flex">
        <div className="h-full bg-emerald-500" style={{ width: `${successPct}%` }} />
        <div className="h-full bg-red-500" style={{ width: `${cancelPct}%` }} />
      </div>
    </div>
  );
}

function Notice({ tone = "info", icon: Icon = Info, children }) {
  const cls =
    tone === "warn"
      ? "border-amber-200 dark:border-amber-500/25 bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300"
      : "border-sky-200 dark:border-sky-500/25 bg-sky-50 dark:bg-sky-500/10 text-sky-800 dark:text-sky-300";
  return (
    <div className={`rounded-xl border px-3 py-2 text-xs flex items-start gap-2 ${cls}`}>
      <Icon size={14} className="shrink-0 mt-0.5" />
      <span>{children}</span>
    </div>
  );
}

function CourierNotice({ status }) {
  if (!status) return null;
  if (status.fromSnapshot) {
    return (
      <Notice>
        আগের চেকের সংরক্ষিত ফলাফল দেখানো হচ্ছে। কুরিয়ারভিত্তিক বিস্তারিত ও
        নতুন ডেটা দেখতে &quot;আবার চেক&quot; করুন।
      </Notice>
    );
  }
  if (!status.enabled) {
    return (
      <Notice>
        কুরিয়ার fraud check API চালু করা নেই — শুধু এই শপের অর্ডার হিস্ট্রি থেকে
        হিসাব দেখানো হচ্ছে।
      </Notice>
    );
  }
  if (status.stale) {
    return (
      <Notice tone="warn" icon={AlertTriangle}>
        কুরিয়ার সার্ভার থেকে নতুন ডেটা আনা যায়নি ({status.error}) — শেষ সেভ করা
        ডেটা দেখানো হচ্ছে।
      </Notice>
    );
  }
  if (status.error) {
    return (
      <Notice tone="warn" icon={AlertTriangle}>
        কুরিয়ার হিস্ট্রি আনা যায়নি: {status.error}। শুধু এই শপের হিস্ট্রি থেকে হিসাব।
      </Notice>
    );
  }
  return null;
}

function ReportSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-24 rounded-2xl bg-gray-100 dark:bg-slate-800" />
      <div className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 rounded-xl bg-gray-100 dark:bg-slate-800" />
        ))}
      </div>
      <div className="h-28 rounded-xl bg-gray-100 dark:bg-slate-800" />
      <div className="h-20 rounded-xl bg-gray-100 dark:bg-slate-800" />
    </div>
  );
}
