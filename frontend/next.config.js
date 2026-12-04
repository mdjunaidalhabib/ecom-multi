/** @type {import('next').NextConfig} */

const backendApiUrl = process.env.BACKEND_API_URL || "http://localhost:4000";
const parsedBackendApiUrl = new URL(backendApiUrl);

// ✅ R2 public bucket URL (custom domain বা r2.dev) — নতুন সব image upload এখন এখানে যায়
const r2PublicUrl = process.env.R2_PUBLIC_URL ? new URL(process.env.R2_PUBLIC_URL) : null;

const securityHeaders = [
  // ✅ কোন app উত্তর দিচ্ছে — backend-এর Domain Health / live check এটা দেখে
  // ধরে ফেলে কোনো admin domain ভুল করে storefront-এ route হচ্ছে কিনা
  { key: "X-ECMS-App", value: "storefront" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self' https:",
      "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data: https://fonts.gstatic.com",
      "connect-src 'self' https: wss:",
      "frame-src 'self' https://www.googletagmanager.com",
      "upgrade-insecure-requests",
    ].join("; "),
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(self)",
  },
];

const nextConfig = {
  // ✅ Docker-এর জন্য: শুধু চালাতে যা লাগে সেটুকু .next/standalone-এ কপি হয় — image অনেক ছোট হয়
  output: "standalone",
  // রুটেও package-lock আছে, তাই tracing root এই অ্যাপের ফোল্ডারে আটকে রাখা হলো
  outputFileTracingRoot: __dirname,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: process.env.NEXT_PUBLIC_GOOGLE_IMAGE_HOST || "lh3.googleusercontent.com",
      },
      {
        protocol: parsedBackendApiUrl.protocol.replace(":", ""),
        hostname: parsedBackendApiUrl.hostname,
        port: parsedBackendApiUrl.port || undefined,
        pathname: "/uploads/**",
      },
      // ⚠️ পুরনো (migrate না করা) image URL গুলো এখনো res.cloudinary.com থেকে সার্ভ হয় —
      // Cloudinary অ্যাকাউন্ট চালু থাকা পর্যন্ত এই pattern রাখা দরকার।
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
        pathname: "/**",
      },
      ...(r2PublicUrl
        ? [
            {
              protocol: r2PublicUrl.protocol.replace(":", ""),
              hostname: r2PublicUrl.hostname,
              pathname: "/**",
            },
          ]
        : []),
    ],
  },
};

module.exports = nextConfig;
