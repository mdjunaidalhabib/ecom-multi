import { NextResponse } from "next/server";

const SUPER_ADMIN_URL = process.env.SUPER_ADMIN_URL || "http://localhost:3002";
const BACKEND_API_URL = (process.env.BACKEND_API_URL || "").replace(/\/$/, "");

// ✅ পুরনো/সরানো admin domain — host-টা backend-এ যাচাই করা হয় (DB-ই সত্যের
// উৎস: platform host, শপের বর্তমান adminDomain বা wildcard subdomain)।
// ফলাফল host প্রতি ৬০ সেকেন্ড cache থাকে যাতে প্রতিটা page-এ backend কল না হয়।
const HOST_STATUS_TTL_MS = 60 * 1000;
const hostStatusCache = new Map();

function getRequestHost(req) {
  return (
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host") ||
    ""
  )
    .toLowerCase()
    .split(":")[0];
}

async function isHostRecognized(host) {
  if (
    !BACKEND_API_URL ||
    !host ||
    host === "localhost" ||
    /^[\d.]+$/.test(host)
  ) {
    return true;
  }

  const cached = hostStatusCache.get(host);
  if (cached && cached.expires > Date.now()) return cached.recognized;

  try {
    const res = await fetch(`${BACKEND_API_URL}/admin-portal/host-status`, {
      headers: { "x-admin-host": host, accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    // backend সমস্যায় বৈধ ব্যবহারকারীদের আটকানো হবে না (fail-open)
    if (!res.ok) return true;
    const recognized = (await res.json())?.recognized !== false;
    hostStatusCache.set(host, {
      recognized,
      expires: Date.now() + HOST_STATUS_TTL_MS,
    });
    return recognized;
  } catch {
    return true;
  }
}

const RETIRED_HTML = `<!DOCTYPE html>
<html lang="bn"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>এই ঠিকানাটি আর সক্রিয় নেই</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;padding:16px;box-sizing:border-box}
.card{max-width:420px;width:100%;background:#fff;border-radius:16px;padding:32px;text-align:center;box-shadow:0 10px 30px rgba(15,23,42,.08);border:1px solid #f1f5f9}
.icon{width:56px;height:56px;margin:0 auto;border-radius:50%;background:#fef3c7;display:flex;align-items:center;justify-content:center;font-size:26px}
h1{margin:20px 0 0;font-size:20px;color:#0f172a}
p{margin:12px 0 0;font-size:14px;line-height:1.7;color:#64748b}
</style></head>
<body><div class="card"><div class="icon">🔗</div>
<h1>এই ঠিকানাটি আর সক্রিয় নেই</h1>
<p>এই admin লিংকটি বদলানো বা বন্ধ করা হয়েছে। আপনার শপের নতুন admin লিংক পেতে Developer-এর সাথে যোগাযোগ করুন।</p>
</div></body></html>`;

function retiredHostResponse(pathname) {
  const response = pathname.startsWith("/api/")
    ? NextResponse.json(
        {
          success: false,
          errorType: "ADMIN_HOST_RETIRED",
          message:
            "এই admin ঠিকানাটি আর ব্যবহার করা হয় না। আপনার শপের নতুন admin লিংক থেকে লগইন করুন।",
        },
        { status: 403 },
      )
    : new NextResponse(RETIRED_HTML, {
        status: 410,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
        },
      });

  // লগইন করা থাকলেও এই domain-এর session মুছে ফেলা হয় (logout)
  for (const name of ["admin_token", "active_shop_id"]) {
    response.cookies.set(name, "", {
      path: "/",
      expires: new Date(0),
      sameSite: "lax",
    });
  }
  return response;
}

function decodeJwtPayload(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

function getSession(token) {
  if (!token) return null;

  const payload = decodeJwtPayload(token);
  if (!payload?.exp || !payload?.role) return null;

  const now = Math.floor(Date.now() / 1000);
  return payload.exp > now ? payload : null;
}

function redirectWithClearedCookie(url) {
  const response = NextResponse.redirect(url);
  response.cookies.set("admin_token", "", {
    path: "/",
    expires: new Date(0),
    sameSite: "lax",
  });
  return response;
}

export async function proxy(req) {
  const { pathname, origin } = req.nextUrl;

  // ✅ অনুমোদিত নয় এমন host (পুরনো/সরানো admin domain) — পুরো সাইট বন্ধ,
  // লগইন করা থাকলেও cookie মুছে লগআউট
  if (!(await isHostRecognized(getRequestHost(req)))) {
    return retiredHostResponse(pathname);
  }

  // ⚡ রুট "/" — আগে ক্লায়েন্ট পেজ লোড → JS → /api/admin/verify → তারপর
  // router.push হতো (৩ ধাপ অপেক্ষা)। এখন JWT কুকি দেখে সার্ভারেই সরাসরি
  // redirect (আসল যাচাই dashboard-এ AdminSessionGuard/backend করে)।
  if (pathname === "/") {
    const rootSession = getSession(req.cookies.get("admin_token")?.value || "");
    if (rootSession && rootSession.role !== "superadmin") {
      return NextResponse.redirect(`${origin}/admin/dashboard`);
    }
    return NextResponse.redirect(`${origin}/login`);
  }

  // নিচের session লজিক শুধু /admin আর /login-এর জন্য
  const isAdminLogin = pathname === "/login";
  if (!isAdminLogin && !pathname.startsWith("/admin")) {
    return NextResponse.next();
  }

  const token = req.cookies.get("admin_token")?.value || "";
  const session = getSession(token);

  const isForcedShopAccessLogin =
    isAdminLogin && req.nextUrl.searchParams.get("shopAccess") === "blocked";

  // A logged-in shop admin/staff shouldn't remain on the login page.
  if (isAdminLogin) {
    // A shop can be deleted/suspended while its old JWT is still present in
    // the browser. Let the session guard force-open the login page and clear
    // that stale cookie instead of bouncing back to /admin/dashboard.
    if (isForcedShopAccessLogin) {
      const response = NextResponse.next();
      response.cookies.set("admin_token", "", {
        path: "/",
        expires: new Date(0),
        sameSite: "lax",
      });
      return response;
    }

    if (!session) return NextResponse.next();

    // A superadmin JWT under the "admin_token" name is only ever a leftover
    // from before super-admin got its own cookie name — this app no longer
    // issues that combination. Bounce to the super-admin app and wipe the
    // stale cookie on the way out so it doesn't keep triggering this branch.
    if (session.role === "superadmin") {
      return redirectWithClearedCookie(`${SUPER_ADMIN_URL}/dashboard`);
    }

    return NextResponse.redirect(`${origin}/admin/dashboard`);
  }

  // Shop admin/staff portal.
  if (!session) {
    return redirectWithClearedCookie(`${origin}/login`);
  }

  if (session.role === "superadmin") {
    return redirectWithClearedCookie(`${SUPER_ADMIN_URL}/dashboard`);
  }

  return NextResponse.next();
}

export const config = {
  // static asset ছাড়া সব — পুরনো domain-এ কোনো page/API-ই চলবে না
  //
  // ⚡ PWA ফাইল (manifest, SW, আইকন, offline পেজ) বাদ — এগুলোর জন্যও আগে
  // backend-এ host-status কল (৩ সেকেন্ড পর্যন্ত) হতো, ফলে Chrome-এর
  // installability চেক আর install prompt দেরিতে আসত। পুরনো domain-এ পেজই
  // খোলে না, তাই এগুলো খোলা থাকলে কোনো ক্ষতি নেই।
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icons/|admin-sw\\.js|manifest\\.webmanifest|offline\\.html).*)",
  ],
};
