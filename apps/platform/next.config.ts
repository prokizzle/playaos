import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Platform app serves app.playaos.app — no portal routes, no marketing routes.
  // All data fetching goes through the API service via @playa-os/api-client.
  transpilePackages: ["@playa-os/ui", "@playa-os/auth", "@playa-os/api-client", "@playa-os/shared"],
};

export default nextConfig;
