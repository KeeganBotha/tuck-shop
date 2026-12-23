import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Source of truth for agent rules lives outside the repo (Desktop docs).
  agentRules: false,
  // create-next-app 16.5 enables cacheComponents by default; the suite does
  // not use it (PATTERNS §7: user-scoped pages are plainly dynamic, as in
  // Journal/Cards). Logged in the SPEC decisions, 2026-12-23.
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
