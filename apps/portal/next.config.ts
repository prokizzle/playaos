import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Portal app fetches all data through @playa-os/api-client — no direct DB access
  output: "standalone",
};

export default nextConfig;
