import { withSentryConfig } from "@sentry/nextjs";
import createWithVercelToolbar from "@vercel/toolbar/plugins/next";
import { withAxiom } from "next-axiom";

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@playaos/ui", "@playaos/ui-default", "@playaos/ui-kit", "@playaos/sdk"],
  reactCompiler: true,
  experimental: {
    authInterrupts: true,
  },
  // Allow *.playaos.local hostnames for local dev (Caddy reverse proxy)
  allowedDevOrigins: ["playaos.local", "*.playaos.local"],
  compiler: {
    removeConsole: process.env.NODE_ENV === "production",
  },
  images: {
    remotePatterns: [
      { hostname: "www.gravatar.com" },
      { hostname: "*.public.blob.vercel-storage.com" },
      { hostname: "*.supabase.co" },
    ],
  },
};

const withVercelToolbar = createWithVercelToolbar();

export default withSentryConfig(withAxiom(withVercelToolbar(nextConfig)), {
  // For all available options, see:
  // https://www.npmjs.com/package/@sentry/webpack-plugin#options

  org: "feeling-mindful",

  project: "playa-os",

  authToken: process.env.SENTRY_AUTH_TOKEN,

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

  // Enables automatic instrumentation of Vercel Cron Monitors.
  automaticVercelMonitors: true,
});
