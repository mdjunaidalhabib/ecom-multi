import "./globals.css";
import { Hind_Siliguri } from "next/font/google";
import PWAProvider from "../../components/pwa/PWAProvider.jsx";
import PWAStatusBanners from "../../components/pwa/PWAStatusBanners.jsx";
import ThemeProvider from "../../components/ThemeProvider.jsx";

export const metadata = {
  title: "Dashboard | Admin Panel",
  applicationName: "Shop Admin",
  // ✅ শপ অনুযায়ী dynamic manifest (দেখুন src/app/manifest.webmanifest/route.js)
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: {
    capable: true,
    title: "Shop Admin",
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false },
};

// theme-color পরে dark mode অনুযায়ী PWAProvider বদলে দেয়
export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
};

// ✅ React hydrate করার আগেই localStorage থেকে থিম পড়ে html এ dark class
// বসিয়ে দেয় — এতে পেজ লোডের সময় থিম flash দেখা যায় না। কোনো preference
// সেভ করা না থাকলে ডিফল্ট সবসময় light (system preference অনুসরণ করা হয় না)।
// ✅ Invoice renderer-এর ফন্ট — build-এর সময় ডাউনলোড হয়ে নিজের ডোমেইন থেকে
// serve হয়। preload: false → শুধু যে পেজে ফন্টটা আসলে ব্যবহার হয় (invoice
// preview), সেখানেই ব্রাউজার ফাইল নামায়; বাকি পেজে কোনো খরচ নেই।
const hindSiliguri = Hind_Siliguri({
  subsets: ["bengali", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  preload: false,
  variable: "--font-hind-siliguri",
});

// ✅ ব্রাউজারের install prompt অনেক সময় React hydrate হওয়ার আগেই চলে আসে
// (বিশেষ করে হালকা login পেজে) — তখন PWAProvider-এর listener সেটা পায় না
// আর "অ্যাপ ইনস্টল" বাটন একবারে ক্লিকে কাজ করে না। তাই আগেই ধরে রাখা হয়।
const EARLY_INSTALL_PROMPT_SCRIPT = `window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__adminInstallEvent=e;});window.addEventListener('appinstalled',function(){window.__adminInstallEvent=null;});`;

const NO_FLASH_THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('admin-theme');if(t==='dark'){document.documentElement.classList.add('dark');}}catch(e){}})();`;

export default function AdminLayout({ children }) {
  return (
    <html lang="en" className={hindSiliguri.variable} suppressHydrationWarning>
      <head>
        {/* ✅ Invoice renderer "Hind Siliguri" ফন্ট নাম দিয়ে টেক্সট আঁকে, কিন্তু
        এই ফন্ট আগে কোথাও লোডই হতো না — ব্রাউজার নিঃশব্দে Arial-এ fallback করত
        (তাই লাইভ প্রিভিউ ঠিক দেখাত), কিন্তু html2canvas না-থাকা ফন্ট-নেম রিজলভ
        করতে গিয়ে ভুল metrics দিয়ে টেক্সট আঁকত — ডাউনলোড করা PDF-এ টেক্সট/bg
        মিসঅ্যালাইন হওয়ার আসল কারণ ছিল এটাই। */}
        {/* ⚡ এখন next/font দিয়ে self-host করা হয় (নিচে hindSiliguri) — আগের
        fonts.googleapis.com লিংক render-blocking ছিল, আর CSP-র style-src
        'self' production-এ সেটা আটকে দিত (ফন্ট আসলে লোডই হতো না)। */}
        <script dangerouslySetInnerHTML={{ __html: NO_FLASH_THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: EARLY_INSTALL_PROMPT_SCRIPT }} />
      </head>

      <body suppressHydrationWarning>
        <ThemeProvider>
          {/* ✅ PWA: SW, install prompt, অফলাইন/আপডেট নোটিশ */}
          <PWAProvider>
            <PWAStatusBanners />

            <div className="flex h-screen bg-pink-50 dark:bg-slate-950 transition-colors">
              <div className="flex-1 flex flex-col min-w-0">
                <main>{children}</main>
              </div>
            </div>
          </PWAProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
