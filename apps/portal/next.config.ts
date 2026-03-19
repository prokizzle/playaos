import type { NextConfig } from "next";

const zoneAdminMembersUrl = process.env.ZONE_ADMIN_MEMBERS_URL?.trim().replace(/\/+$/, "");

const nextConfig: NextConfig = {
  // Portal app fetches all data through @playa-os/api-client — no direct DB access
  output: "standalone",
  transpilePackages: ["@playa-os/ui", "@playa-os/auth", "@playa-os/api-client", "@playa-os/shared"],
  async rewrites() {
    // When ZONE_ADMIN_MEMBERS_URL is unset (e.g. local dev without the zone running),
    // skip the rewrite and let the portal serve /admin/members itself.
    if (!zoneAdminMembersUrl) return { beforeFiles: [] };

    return {
      beforeFiles: [
        {
          source: "/admin/members",
          destination: `${zoneAdminMembersUrl}/admin/members`,
        },
        {
          source: "/admin/members/:path*",
          destination: `${zoneAdminMembersUrl}/admin/members/:path*`,
        },
      ],
    };
  },
};

export default nextConfig;
