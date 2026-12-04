"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ShieldAlert,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Wrench,
  Trash2,
  Server,
  X,
  Radar,
} from "lucide-react";
import Toast from "./Toast";

// ✅ প্রতিটা issue type-এর বাংলা ব্যাখ্যা + fix বাটনে কী হবে
const ISSUE_INFO = {
  admin_on_frontend: {
    title: "Admin ডোমেইন storefront app-এ",
    desc: "এই admin URL খুললে ECMS landing page আসে। Fix করলে storefront app থেকে সরিয়ে admin app-এ যোগ হবে।",
    action: "ঠিক করুন",
    icon: Wrench,
    tone: "red",
  },
  storefront_on_admin: {
    title: "Storefront ডোমেইন admin app-এ",
    desc: "শপের সাইটের ডোমেইন ভুল করে admin app-এ আছে। Fix করলে admin app থেকে সরিয়ে storefront app-এ যোগ হবে।",
    action: "ঠিক করুন",
    icon: Wrench,
    tone: "red",
  },
  missing_admin: {
    title: "Admin app-এ ডোমেইন নেই",
    desc: "DNS ঠিক আছে কিন্তু admin app-এ যুক্ত নেই। Fix করলে admin app-এ যোগ হবে।",
    action: "যোগ করুন",
    icon: Wrench,
    tone: "amber",
  },
  admin_misrouted: {
    title: "Admin ডোমেইনে আসলে storefront খুলছে",
    desc: "Coolify-তে ডোমেইন ঠিক app-এ আছে, কিন্তু চলমান storefront container-এ পুরনো Traefik label থেকে গেছে — তাই এই URL-এ ECMS landing page আসে। Fix করলে দুই app restart হবে। তারপরও না ঠিক হলে Coolify → storefront app → Container Labels-এ এই host খুঁজে মুছুন (\"Readonly labels\" চালু রাখুন) ও Redeploy করুন।",
    action: "Restart করে ঠিক করুন",
    icon: Wrench,
    tone: "red",
  },
  storefront_misrouted: {
    title: "Storefront ডোমেইনে আসলে admin app খুলছে",
    desc: "Coolify-তে ডোমেইন ঠিক app-এ আছে, কিন্তু চলমান admin container-এ পুরনো Traefik label থেকে গেছে। Fix করলে দুই app restart হবে। তারপরও না ঠিক হলে Coolify → admin app → Container Labels চেক করে Redeploy করুন।",
    action: "Restart করে ঠিক করুন",
    icon: Wrench,
    tone: "red",
  },
  orphan_frontend: {
    title: "অচেনা ডোমেইন (storefront app)",
    desc: "কোনো শপের সাথে মেলে না — পুরনো/মুছে ফেলা শপের হতে পারে। সরানোর আগে নিশ্চিত হোন এটা platform-এর নিজের ডোমেইন নয়।",
    action: "সরান",
    icon: Trash2,
    tone: "slate",
  },
  orphan_admin: {
    title: "অচেনা ডোমেইন (admin app)",
    desc: "কোনো শপের admin ডোমেইনের সাথে মেলে না। সরানোর আগে নিশ্চিত হোন এটা platform-এর নিজের ডোমেইন নয়।",
    action: "সরান",
    icon: Trash2,
    tone: "slate",
  },
};

const TONE = {
  red: "border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300",
  amber: "border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300",
  slate: "border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/60 text-gray-700 dark:text-slate-300",
};

const issueKey = (i) => `${i.type}|${i.host}`;

function RoutingCard({ routing }) {
  if (!routing) return null;
  const { checked, verified, unknown, unreachable } = routing;
  return (
    <div className="mb-6 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-slate-100">
        <Radar size={16} /> আসল routing চেক (প্রতিটা ডোমেইনে request পাঠিয়ে)
      </div>
      <p className="mt-2 text-sm text-gray-600 dark:text-slate-400">
        {checked}টি চেক · <span className="text-green-600 dark:text-green-400">{verified}টি সঠিক app-এ</span>
        {unknown > 0 && <> · <span className="text-amber-600 dark:text-amber-400">{unknown}টি অজানা</span></>}
        {unreachable > 0 && <> · <span className="text-red-600 dark:text-red-400">{unreachable}টিতে পৌঁছানো যায়নি</span></>}
      </p>
      {unknown > 0 && (
        <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
          &quot;অজানা&quot; মানে উত্তর দেওয়া app-এ X-ECMS-App header নেই — storefront ও admin দুই app নতুন code দিয়ে redeploy করলে ঠিকমতো যাচাই হবে।
        </p>
      )}
    </div>
  );
}

function AppCard({ label, app }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-slate-100">
        <Server size={16} /> {label}
      </div>
      {!app?.configured ? (
        <p className="mt-2 text-sm text-amber-600 dark:text-amber-400">
          Coolify API বা app UUID কনফিগার করা নেই
        </p>
      ) : !app.ok ? (
        <p className="mt-2 text-sm text-red-600 dark:text-red-400">
          Coolify থেকে লিস্ট আনা যায়নি ({app.error})
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm text-gray-500 dark:text-slate-400">
            {app.count}টি ডোমেইন যুক্ত
          </p>
          <button
            onClick={() => setOpen((v) => !v)}
            className="mt-1 text-xs text-rose-600 dark:text-rose-400 hover:underline"
          >
            {open ? "লুকান" : "সব দেখুন"}
          </button>
          {open && (
            <ul className="mt-2 max-h-48 overflow-auto text-xs font-mono text-gray-600 dark:text-slate-400 space-y-0.5">
              {app.hosts.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export default function DomainHealth() {
  const [audit, setAudit] = useState(null);
  const [loading, setLoading] = useState(true);
  const [fixing, setFixing] = useState(false);
  const [selected, setSelected] = useState(new Set());
  const [confirm, setConfirm] = useState(null); // issue[] অপেক্ষমাণ
  const [toast, setToast] = useState(null);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/shops/domain-audit");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Audit ব্যর্থ");
      setAudit(data);
      setSelected(new Set());
    } catch (err) {
      setToast({ message: `❌ ${err.message}`, type: "error" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAudit();
  }, [loadAudit]);

  const runFix = async (issues) => {
    setFixing(true);
    try {
      const res = await fetch("/api/admin/shops/domain-audit/fix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          issues: issues.map(({ type, host }) => ({ type, host })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      setToast({
        message: data?.message || (res.ok ? "সম্পন্ন" : "❌ সমস্যা হয়েছে"),
        type: res.status === 200 ? "success" : res.status === 207 ? "warning" : "error",
      });
      await loadAudit();
    } catch {
      setToast({ message: "❌ Server error", type: "error" });
    } finally {
      setFixing(false);
      setConfirm(null);
    }
  };

  const issues = audit?.issues || [];
  const toggle = (issue) =>
    setSelected((prev) => {
      const next = new Set(prev);
      const k = issueKey(issue);
      next.has(k) ? next.delete(k) : next.add(k);
      return next;
    });
  const selectedIssues = issues.filter((i) => selected.has(issueKey(i)));

  return (
    <div className="p-4">
      {toast && (
        <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
      )}

      {/* HEADER */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2 text-gray-900 dark:text-slate-100">
            <ShieldAlert size={24} /> Domain Health
          </h1>
          <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">
            Coolify-র storefront ও admin app-এ কোন ডোমেইন ভুল জায়গায় আছে সেটা চেক করুন ও ঠিক করুন
          </p>
        </div>
        <div className="lg:ml-auto flex flex-wrap gap-2">
          {selectedIssues.length > 0 && (
            <button
              onClick={() => setConfirm(selectedIssues)}
              disabled={fixing}
              className="flex items-center gap-1.5 bg-rose-600 text-white shadow font-semibold px-4 py-2 rounded-lg text-sm hover:bg-rose-700 disabled:opacity-60 active:scale-[0.98]"
            >
              <Wrench size={16} /> নির্বাচিত {selectedIssues.length}টি ঠিক করুন
            </button>
          )}
          <button
            onClick={loadAudit}
            disabled={loading || fixing}
            className="flex items-center gap-1.5 border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-700 dark:text-slate-200 shadow-sm font-semibold px-4 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-slate-800 disabled:opacity-60"
          >
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} /> আবার চেক করুন
          </button>
        </div>
      </div>

      {loading && !audit ? (
        <div className="text-center text-gray-500 dark:text-slate-400 py-10">চেক করা হচ্ছে...</div>
      ) : audit ? (
        <>
          <div className="grid sm:grid-cols-2 gap-4 mb-6">
            <AppCard label="Storefront (frontend) app" app={audit.apps?.frontend} />
            <AppCard label="Admin app" app={audit.apps?.admin} />
          </div>

          <RoutingCard routing={audit.routing} />

          {issues.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-green-200 dark:border-green-500/30 bg-green-50 dark:bg-green-500/10 text-green-700 dark:text-green-300 p-4 text-sm font-medium">
              <CheckCircle2 size={18} /> Coolify config-এ কোনো সমস্যা পাওয়া যায়নি{audit.routing?.unknown ? " (routing পুরোপুরি যাচাই হয়নি — উপরে দেখুন)" : ""}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-gray-800 dark:text-slate-200">
                <AlertTriangle size={16} className="text-amber-500" /> {issues.length}টি সমস্যা পাওয়া গেছে
              </div>
              {issues.map((issue) => {
                const info = ISSUE_INFO[issue.type];
                const Icon = info.icon;
                const k = issueKey(issue);
                return (
                  <div
                    key={k}
                    className={`flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border p-4 ${TONE[info.tone]}`}
                  >
                    <label className="flex items-start gap-3 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selected.has(k)}
                        onChange={() => toggle(issue)}
                        className="mt-1 accent-rose-600"
                      />
                      <div>
                        <div className="font-mono text-sm font-semibold">{issue.host}</div>
                        <div className="text-sm font-medium mt-0.5">
                          {info.title}
                          {issue.shop && (
                            <span className="font-normal opacity-80"> · শপ: {issue.shop.name} ({issue.shop.slug})</span>
                          )}
                        </div>
                        {issue.actual && (
                          <p className="text-xs mt-1 font-medium">
                            এখন উত্তর দিচ্ছে: {issue.actual === "admin" ? "Admin app" : "Storefront app"}
                          </p>
                        )}
                        <p className="text-xs mt-1 opacity-80">{info.desc}</p>
                      </div>
                    </label>
                    <button
                      onClick={() => setConfirm([issue])}
                      disabled={fixing}
                      className="shrink-0 flex items-center justify-center gap-1.5 bg-white dark:bg-slate-900 border border-current/20 font-semibold px-3 py-1.5 rounded-lg text-sm hover:opacity-80 disabled:opacity-50"
                    >
                      <Icon size={14} /> {info.action}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {audit.protectedHosts?.length > 0 && (
            <p className="mt-6 text-xs text-gray-400 dark:text-slate-500">
              সুরক্ষিত (কখনো সরানো হবে না): {audit.protectedHosts.join(", ")}
            </p>
          )}
        </>
      ) : null}

      {/* CONFIRM MODAL */}
      {confirm && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900 dark:text-slate-100">নিশ্চিত করুন</h2>
              <button onClick={() => setConfirm(null)} className="text-gray-400 hover:text-gray-600">
                <X size={18} />
              </button>
            </div>
            <ul className="mt-3 space-y-1 text-sm text-gray-700 dark:text-slate-300">
              {confirm.map((i) => (
                <li key={issueKey(i)}>
                  <span className="font-mono">{i.host}</span> — {ISSUE_INFO[i.type].action}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">
              সংশ্লিষ্ট Coolify app restart হবে — কয়েক সেকেন্ডের জন্য সাইট/admin panel ধীর হতে পারে।
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setConfirm(null)}
                className="px-4 py-2 rounded-lg text-sm border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-200"
              >
                বাতিল
              </button>
              <button
                onClick={() => runFix(confirm)}
                disabled={fixing}
                className="px-4 py-2 rounded-lg text-sm font-semibold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {fixing ? "কাজ চলছে..." : "হ্যাঁ, করুন"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
