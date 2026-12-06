import { useEffect, useState } from "react";

// 🛡️ এই শপের Fraud Checker add-on অবস্থা (প্যাকেজ, মেয়াদ, কত চেক বাকি)।
// অর্ডার লিস্টের প্রতিটা badge এই হুক ব্যবহার করে, তাই useShopFeatures-এর
// মতোই module-level cache + in-flight promise — পেজে ১০০টা অর্ডার থাকলেও
// API একবারই কল হয়। চেক করার পর নতুন usage এলে setFraudAddon() দিয়ে সব
// subscriber একসাথে আপডেট হয়।

let cache = null; // { data } | null
let inFlight = null;
const listeners = new Set();

function emit(data) {
  cache = { data };
  listeners.forEach((fn) => fn(data));
}

function fetchStatusOnce() {
  if (cache) return Promise.resolve(cache.data);
  if (inFlight) return inFlight;
  inFlight = fetch("/api/admin/fraud-check/status", { credentials: "include", cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      const shaped = data?.ok ? data : { addon: { active: false }, packages: [] };
      cache = { data: shaped };
      return shaped;
    })
    .catch(() => ({ addon: { active: false }, packages: [] }))
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

/** চেক রেসপন্সে আসা নতুন addon summary দিয়ে সবাইকে আপডেট */
export function setFraudAddon(addon) {
  if (!addon) return;
  emit({ ...(cache?.data || {}), addon });
}

/**
 * নতুন অর্ডারে অটো-চেক চালু/বন্ধ (শপের সেটিং, ডিফল্ট বন্ধ)। সার্ভারে সেভ
 * হলে সব subscriber আপডেট হয়; ব্যর্থ হলে Error throw করে।
 */
export async function saveFraudAutoCheck(autoCheck) {
  const res = await fetch("/api/admin/fraud-check/settings", {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ autoCheck }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || data?.message || "সেটিংস সেভ করা যায়নি");
  }
  emit({ ...(cache?.data || {}), autoCheck: Boolean(data.autoCheck) });
  return data.autoCheck;
}

/** প্যাকেজ বদলানোর পর (বা 403 পেলে) আবার সার্ভার থেকে আনতে */
export function refreshFraudAddon() {
  cache = null;
  return fetchStatusOnce().then((d) => {
    emit(d);
    return d;
  });
}

/**
 * @returns {null | { addon, packages, providerName, courierEnabled }}
 *   null = এখনো লোড হয়নি (তখন badge লুকানো থাকে, flicker এড়াতে)
 */
export default function useFraudAddon() {
  const [state, setState] = useState(cache?.data || null);

  useEffect(() => {
    listeners.add(setState);
    fetchStatusOnce().then(setState);
    return () => listeners.delete(setState);
  }, []);

  return state;
}
