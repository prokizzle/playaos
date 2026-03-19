import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  basePath: "/admin/members",
  output: "standalone",
  transpilePackages: ["@playa-os/ui", "@playa-os/auth", "@playa-os/api-client", "@playa-os/shared"],
};

export default nextConfig;
