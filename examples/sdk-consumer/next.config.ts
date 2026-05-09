import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@playaos/sdk", "@playaos/api-client"],
};

export default nextConfig;
