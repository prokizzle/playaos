import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@playa-os/auth", "@playa-os/db", "@playaos/ui", "@playaos/ui-default", "@playaos/ui-kit"],
};

export default nextConfig;
