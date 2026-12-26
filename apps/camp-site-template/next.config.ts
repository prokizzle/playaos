import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The published PlayaOS packages are compiled from this workspace until they are on npm.
  transpilePackages: [
    "@playaos/api-client",
    "@playaos/embed-sdk",
    "@playaos/ui",
    "@playaos/ui-default",
    "@playaos/ui-kit",
  ],
  experimental: {
    ...(process.env.CI ? { cpus: 2 } : {}),
    // The UI barrels re-export every component; resolve only the ones this site imports.
    optimizePackageImports: ["@playaos/ui", "@playaos/ui-default", "@playaos/ui-kit"],
  },
};

export default nextConfig;
