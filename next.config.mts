import type { NextConfig } from "next";

// The app's public address. Behind a proxy that doesn't pass it on as X-Forwarded-Host (such as the
// Cloudflare Worker in deploy/), Server Actions would otherwise reject forms sent from it.
const publicHost = process.env.BETTER_AUTH_URL ? new URL(process.env.BETTER_AUTH_URL).host : null;

// Sent with every response. A full Content-Security-Policy for scripts would need a nonce per
// request (made in the proxy), which makes every page render on request; not done yet.
const SECURITY_HEADERS = [
  // No other site may show the app in a frame, so it can't trick a click onto Delete or Remove
  // member through an invisible overlay (clickjacking). The second is for older browsers.
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  // Files are only used as the type the server says (no guessing a text file is a script).
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Other sites see only the domain we came from, never a path (a reset link's token is in one).
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Features the app never uses stay off, even for scripts that get in somehow.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  // Browsers that have seen the site over https use only https for the next two years. Ignored on
  // plain http (local development). Not includeSubDomains: that would bind every subdomain (mail
  // sending ones too) to https, and browsers keep it for the whole two years.
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

const nextConfig: NextConfig = {
  devIndicators: false,
  images: {
    // Profile pictures of people who sign in with Google.
    remotePatterns: [{ protocol: "https", hostname: "lh3.googleusercontent.com" }],
  },
  experimental: {
    serverActions: {
      allowedOrigins: publicHost ? [publicHost] : [],
    },
  },
  async redirects() {
    // Notifications used to have their own page; they're now a pop-up behind the bell on the dashboard.
    // The Bank page became part of Finances.
    return [
      { source: "/notifications", destination: "/", permanent: false },
      { source: "/bank", destination: "/budget", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        // Marks answers as coming from this app, so deploy/cloudflare-worker.js can tell them from a
        // tunnel's error page and show its "offline" page instead.
        source: "/:path*",
        headers: [{ key: "x-household-app", value: "1" }, ...SECURITY_HEADERS],
      },
    ];
  },
};

export default nextConfig;
