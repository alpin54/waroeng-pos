import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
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
