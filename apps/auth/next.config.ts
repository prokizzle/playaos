import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@playa-os/auth", "@playa-os/db"],
};

export default nextConfig;
