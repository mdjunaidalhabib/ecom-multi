import { cache } from "react";
import { preload } from "react-dom";
import { headers } from "next/headers";
import LoginPortal from "../../../components/LoginPortal";

export const dynamic = "force-dynamic";

// ✅ শপের নিজস্ব admin ডোমেইন (admin.<shop domain>) বা `?shop=<slug>` থেকে
// শপের নাম/লোগো/ব্র্যান্ড রং — server-এ আনা হয় যাতে প্রথম paint থেকেই
// সঠিক ব্র্যান্ড দেখায় (কোনো generic → branded flash নেই)।
//
// ⚡ React cache(): generateMetadata আর page — দুজনেই এটা ডাকে; আগে প্রতি
// লোডে backend-এ দুটো আলাদা রিকোয়েস্ট যেত। এখন একই রিকোয়েস্টের ভেতরে
// একবারই fetch হয়, ফলাফল শেয়ার হয়।
const getPortalBranding = cache(async function getPortalBranding(shopSlug) {
  const backend = (process.env.BACKEND_API_URL || "").replace(/\/$/, "");
  if (!backend) return { shop: null, locked: false };

  const h = await headers();
  const host =
    h.get("x-forwarded-host")?.split(",")[0]?.trim() || h.get("host") || "";

  const query =
    shopSlug && /^[a-z0-9-]{1,80}$/i.test(shopSlug)
      ? `?shop=${encodeURIComponent(shopSlug)}`
      : "";

  try {
    const res = await fetch(`${backend}/admin-portal/branding${query}`, {
      headers: { "x-admin-host": host, accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return { shop: null, locked: false };
    const data = await res.json();
    return {
      shop: data?.shop || null,
      locked: !!data?.locked,
      suspension: data?.suspension || null,
      retired: !!data?.retired,
    };
  } catch {
    return { shop: null, locked: false };
  }
});

export async function generateMetadata({ searchParams }) {
  const params = await searchParams;
  const { shop, locked } = await getPortalBranding(params?.shop);

  // ✅ শপের নিজস্ব admin domain-এ iPhone/iPad-এর "Add to Home Screen" যেন
  // শপের নাম ও আইকনে হয় (Android/ডেস্কটপ manifest.webmanifest থেকে পায়)।
  // shared host-এ `?shop=` দিয়ে খুললে নয় — সেখানে অ্যাপটা সব শপের জন্য একটাই।
  const appTitle = locked && shop?.name ? `${shop.name} Admin` : null;
  const appleIcon = locked ? shop?.pwaIcon192 || "" : "";

  return {
    title: shop?.name ? `${shop.name} — Admin Login` : "Shop Admin Login",
    robots: { index: false, follow: false },
    ...(appTitle
      ? {
          applicationName: appTitle,
          appleWebApp: { capable: true, title: appTitle, statusBarStyle: "default" },
        }
      : {}),
    ...(shop?.favicon || appleIcon
      ? {
          icons: {
            // Next metadata-র `icons` পুরোটা বদলে যায় — favicon না থাকলে
            // layout-এর ডিফল্টটাই আবার দিতে হয়
            icon: shop?.favicon || [
              { url: "/favicon.ico", sizes: "any" },
              { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
            ],
            ...(appleIcon ? { apple: [{ url: appleIcon, sizes: "192x192" }] } : {}),
          },
        }
      : {}),
  };
}

export default async function AdminLoginPage({ searchParams }) {
  const params = await searchParams;
  const { shop, suspension, retired } = await getPortalBranding(params?.shop);

  // ⚡ লোগো HTML-এর <head> থেকেই ডাউনলোড শুরু — আগে JS hydrate হওয়ার পর
  // ক্লায়েন্টে new Image() দিয়ে লোড শুরু হতো, ততক্ষণ skeleton দেখাত
  if (shop?.logo) preload(shop.logo, { as: "image", fetchPriority: "high" });

  // ✅ সরানো/বদলানো পুরনো admin domain — login ফর্ম না দেখিয়ে স্পষ্ট বার্তা
  if (retired) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-xl ring-1 ring-slate-100">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-2xl">
            🔗
          </div>
          <h1 className="mt-5 text-xl font-bold text-slate-900">
            এই ঠিকানাটি আর সক্রিয় নেই
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-500">
            এই admin লিংকটি বদলানো বা বন্ধ করা হয়েছে। আপনার শপের নতুন admin
            লিংক পেতে Developer-এর সাথে যোগাযোগ করুন।
          </p>
        </div>
      </main>
    );
  }

  return (
    <LoginPortal
      endpoint="/api/admin/login"
      successPath="/admin/dashboard"
      brand={shop}
      initialSuspension={suspension}
    />
  );
}
