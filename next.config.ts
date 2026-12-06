import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A self-contained server in .next/standalone for the Docker image (Cloud Run).
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  // The click dashboard became the Report on Day 6.
  async redirects() {
    return [{ source: "/dashboard", destination: "/report", permanent: true }];
  },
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
