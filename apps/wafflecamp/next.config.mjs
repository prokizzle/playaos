import { withSentryConfig } from "@sentry/nextjs";
import { withAxiom } from "next-axiom";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactCompiler: true,
  transpilePackages: ["@playaos/api-client", "@playaos/ui", "@playaos/ui-default", "@playaos/ui-kit"],
  experimental: {
    ...(process.env.CI ? { cpus: 2 } : {}),
    // Vercel discards this oversized cache; skip persisting data that cannot be reused.
    ...(process.env.VERCEL ? { turbopackFileSystemCacheForBuild: false } : {}),
    authInterrupts: true,
    serverActions: {
      bodySizeLimit: "4mb",
    },
  },
  compiler: {
    removeConsole: process.env.NODE_ENV === "production",
  },
  images: {
    remotePatterns: [
      { hostname: "www.gravatar.com" },
      { hostname: "*.supabase.co" },
      { hostname: "auth.wafflecamp.com" },
      { hostname: "127.0.0.1", port: "54321" },
      { hostname: "cdn.sanity.io" },
    ],
  },
  async redirects() {
    return [
      {
        source: "/dashboard",
        destination: "/member/dashboard",
        permanent: false,
      },
      {
        source: "/joinus",
        destination: "/join",
        permanent: true,
      },
      {
        source: "/join-us",
        destination: "/join",
        permanent: true,
      },
    ];
  },
};

export default withSentryConfig(withAxiom(nextConfig), {
  // For all available options, see:
  // https://www.npmjs.com/package/@sentry/webpack-plugin#options

  org: "feeling-mindful",

  project: "waffles-admin",

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,

  // For all available options, see:
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/

  // Upload a larger set of source maps for prettier stack traces (increases build time)
  widenClientFileUpload: true,

  // Route browser requests to Sentry through a Next.js rewrite to circumvent ad-blockers.
  // This can increase your server load as well as your hosting bill.
  // Note: Check that the configured route will not match with your Next.js middleware, otherwise reporting of client-
  // side errors will fail.
  tunnelRoute: "/monitoring",

  webpack: {
    // Enables automatic instrumentation of Vercel Cron Monitors. (Does not yet work with App Router route handlers.)
    // See the following for more information:
    // https://docs.sentry.io/product/crons/
    // https://vercel.com/docs/cron-jobs
    automaticVercelMonitors: true,

    // Tree-shaking options for reducing bundle size
    treeshake: {
      // Automatically tree-shake Sentry logger statements to reduce bundle size
      removeDebugLogging: true,
    },
  },
});
