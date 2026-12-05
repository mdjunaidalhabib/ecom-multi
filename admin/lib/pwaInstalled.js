/**
 * ✅ ইনস্টল করা PWA শনাক্ত করা ও ব্রাউজার থেকে সেটা খোলা — Navbar/Footer-এর
 * "অ্যাপ ইনস্টল" বাটন অ্যাপ ইনস্টল থাকলে "অ্যাপ ইনস্টল করা আছে" হয়ে যায়,
 * আর ক্লিকে অ্যাপে চলে যায়।
 *
 * ⚠️ frontend/lib/pwaInstalled.js-এ এই ফাইলেরই কপি আছে — দুটো একসাথে বদলাবেন।
 */

/**
 * এই ডিভাইসে অ্যাপটা ইনস্টল করা আছে কিনা (Chrome/Edge — Android ও ডেস্কটপ)।
 * manifest-এর related_applications-এ নিজের manifest URL দেওয়া থাকতে হয়
 * (src/app/manifest.webmanifest/route.js)। API না থাকলে (iPhone, Firefox) → false।
 */
export async function detectInstalledApp() {
  try {
    if (typeof navigator === "undefined" || !navigator.getInstalledRelatedApps) return false;
    const apps = await navigator.getInstalledRelatedApps();
    return Array.isArray(apps) && apps.length > 0;
  } catch {
    return false;
  }
}

function isAndroid() {
  return /android/i.test(navigator.userAgent || "");
}

/**
 * ব্রাউজার থেকে ইনস্টল করা অ্যাপ খোলার চেষ্টা।
 *
 *   • Android Chrome: ইনস্টল করা অ্যাপ (WebAPK) নিজের scope-এর https লিংক
 *     handle করে — intent:// লিংক দিলে Android সরাসরি অ্যাপটাই খোলে।
 *   • ডেস্কটপ/iPhone: ব্রাউজার কোনো ওয়েবসাইটকে অ্যাপ খুলতে দেয় না।
 *
 * পেজ hidden হয়ে গেলে (অ্যাপ সামনে চলে এসেছে) → true, নাহলে false — তখন
 * কলার "হোম স্ক্রিন থেকে খুলুন" নির্দেশনা দেখায়।
 *
 * @param {string} url - অ্যাপের ভেতরে যে পেজ খুলবে (scope-এর ভেতরে, absolute বা relative)
 */
export function openInstalledApp(url = "/") {
  if (typeof window === "undefined" || !isAndroid()) return Promise.resolve(false);

  const target = new URL(url, window.location.href);
  const intentUrl =
    `intent://${target.host}${target.pathname}${target.search}` +
    `#Intent;scheme=${target.protocol.replace(":", "")};end`;

  return new Promise((resolve) => {
    let done = false;
    const finish = (opened) => {
      if (done) return;
      done = true;
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("blur", onHide);
      resolve(opened);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden" || !document.hasFocus()) finish(true);
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("blur", onHide);

    window.location.href = intentUrl;
    setTimeout(() => finish(false), 1800);
  });
}
