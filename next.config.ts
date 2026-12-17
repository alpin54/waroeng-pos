import type { NextConfig } from "next";

// Applied to every response. The POS and back office must never be framed by
// another site (clickjacking); browsers should not sniff types, leak full
// URLs (they carry invoice/report filters) or offer device APIs.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
]

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Attachments (≤4 MB, images shrunk in the browser) are sent to a server
  // action; the default limit is 1 MB. Vercel caps request bodies at 4.5 MB.
  experimental: {
    serverActions: { bodySizeLimit: "4.5mb" },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }]
  },
  // This app is entirely per-request (auth session, outlet-scoped data,
  // live inventory/financial figures), so static prerendering/PPR has no
  // upside here and Cache Components would force "use cache" boilerplate
  // onto pages that must never be cached across users.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
