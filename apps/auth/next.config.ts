import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: [
    "@playa-os/auth",
    "@playa-os/db",
    "@playa-os/shared",
    "@playaos/auth-ui",
    "@playaos/ui",
    "@playaos/ui-kit",
  ],
};

export default nextConfig;
