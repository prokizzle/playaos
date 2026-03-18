import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Portal app fetches all data through @playa-os/api-client — no direct DB access
  output: "standalone",
  transpilePackages: ["@playa-os/ui", "@playa-os/auth", "@playa-os/api-client", "@playa-os/shared"],
};

export default nextConfig;
