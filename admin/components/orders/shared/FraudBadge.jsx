"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ShieldCheck, ShieldAlert, ShieldQuestion, Shield } from "lucide-react";
import FraudCheckModal from "../modals/FraudCheckModal";
import { FRAUD_LEVELS, isCheckablePhone } from "./fraudCheck";
import useFraudAddon from "../../../hooks/useFraudAddon";

/** শপে Fraud Checker add-on চালু আছে কিনা (লোড না হওয়া পর্যন্ত false) */
export function useFraudCheckEnabled() {
  return Boolean(useFraudAddon()?.addon?.active);
}

const ICONS = {
  low: ShieldCheck,
  medium: ShieldAlert,
  high: ShieldAlert,
  new: ShieldQuestion,
};

function pillText(snap) {
  if (!snap?.level) return "Fraud Check";
  if (snap.level === "new") return FRAUD_LEVELS.new.short;
  return `${snap.score ?? 0}%`;
}

function tooltip(snap) {
  if (!snap?.level) return "কাস্টমারের কুরিয়ার হিস্ট্রি চেক করুন";
  const lvl = FRAUD_LEVELS[snap.level]?.label || snap.level;
  const parts = [lvl];
  if (snap.courierTotal) {
    parts.push(
      `কুরিয়ার: ${snap.courierSuccess}/${snap.courierTotal} ডেলিভার্ড, ${snap.courierCancelled} ফেরত`,
    );
  }
  // SteadFast-এর মতো শুধু-হার-দেওয়া কুরিয়ার থেকে আনুমানিক পার্সেল
  if (snap.courierApprox > (snap.courierTotal || 0)) {
    parts.push(
      `কুরিয়ারে আনুমানিক ${snap.courierApprox}টি পার্সেল, সফলতা ${Math.round(snap.courierRatio || 0)}%`,
    );
  }
  if (snap.courierReports > 0) {
    parts.push(`${snap.courierReports}টি ফ্রড রিপোর্ট`);
  }
  if (snap.shopDelivered || snap.shopCancelled) {
    parts.push(`এই শপে: ${snap.shopDelivered} ডেলিভার্ড, ${snap.shopCancelled} ফেরত`);
  }
  return parts.join(" • ");
}

/** শুধু দেখানোর জন্য (button-এর ভেতরে বসানো যায়) — ক্লিক হ্যান্ডেল করে না */
export function FraudPill({ snap, size = "sm" }) {
  const lvl = snap?.level ? FRAUD_LEVELS[snap.level] : null;
  const Icon = (snap?.level && ICONS[snap.level]) || Shield;
  const sz =
    size === "xs"
      ? "text-[9px] px-1.5 py-[1px] gap-0.5"
      : "text-[10px] px-2 py-0.5 gap-1";
  return (
    <span
      title={tooltip(snap)}
      className={`inline-flex items-center rounded-full border font-bold leading-none whitespace-nowrap ${sz} ${
        lvl
          ? lvl.pill
          : "bg-white text-gray-600 border-gray-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600"
      }`}
    >
      <Icon size={size === "xs" ? 10 : 12} />
      {pillText(snap)}
    </span>
  );
}

/**
 * 🛡️ অর্ডারের কাস্টমার fraud badge — ক্লিক করলে পূর্ণ রিপোর্ট (modal)।
 * শুধু Fraud Checker add-on চালু থাকা শপে দেখায়।
 * order.fraudCheck snapshot থাকলে ratio দেখায়, না থাকলে "Fraud Check" বাটন।
 * বৈধ বাংলাদেশি নাম্বার না থাকলে (অফলাইন সেল ইত্যাদি) কিছুই রেন্ডার করে না।
 */
export default function FraudBadge({ order, size = "sm", className = "" }) {
  const enabled = useFraudCheckEnabled();
  const [snap, setSnap] = useState(order?.fraudCheck || null);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  // লিস্ট রিফ্রেশে সার্ভার থেকে নতুন snapshot এলে সেটাই নাও
  const serverCheckedAt = order?.fraudCheck?.checkedAt;
  const serverLevel = order?.fraudCheck?.level;
  useEffect(() => {
    setSnap(order?.fraudCheck || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?._id, serverCheckedAt, serverLevel]);

  // add-on না থাকলে/মেয়াদ শেষ হলে কিছুই দেখানো হয় না (আগের snapshot থাকলেও)
  if (!enabled || !order || !isCheckablePhone(order.billing?.phone)) return null;

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className={`inline-flex rounded-full transition hover:brightness-95 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${className}`}
        aria-label="Courier fraud check"
      >
        <FraudPill snap={snap} size={size} />
      </button>

      {mounted &&
        open &&
        createPortal(
          <FraudCheckModal
            order={order}
            onClose={() => setOpen(false)}
            onChecked={(s) => s && setSnap(s)}
          />,
          document.body,
        )}
    </>
  );
}
