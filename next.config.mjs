import { withSentryConfig } from "@sentry/nextjs/config";
import createWithVercelToolbar from "@vercel/toolbar/plugins/next";
import { createMDX } from "fumadocs-mdx/next";

// Pin next/image to THIS Supabase project's public storage path so the
// optimizer can't be abused as an open image proxy for arbitrary Supabase
// projects. Falls back to no Supabase pattern when the env var is unset.
const supabaseHost = (() => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return undefined;
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
})();
const supabaseRemotePattern = supabaseHost
  ? [{ hostname: supabaseHost, pathname: "/storage/v1/object/public/**" }]
  : [];

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: [
    "@playaos/api-client",
    "@playaos/ui",
    "@playaos/ui-default",
    "@playaos/ui-kit",
    "@playaos/sdk",
    "@playa-os/db",
    "@playa-os/shared",
    "@playa-os/portal-data",
    "@playa-os/queue",
  ],
  // `postgres` (used transitively via @playa-os/db) is a native driver — keep it
  // out of the webpack bundle so it loads at runtime in server components.
  serverExternalPackages: ["postgres"],
  reactCompiler: true,
  // CI runners are 12Gi-capped containers on a 20-core host. Next sizes its
  // build workers from the host CPU count, so cap them there to bound peak RSS.
  // Keep in sync with --max-old-space-size in .github/workflows/ci.yml:
  // (cpus + 1 parent) x heap cap must stay well below the container limit.
  ...(process.env.CI ? { experimental: { cpus: 3 } } : {}),
  // Allow *.playaos.local hostnames for local dev (Caddy reverse proxy)
  allowedDevOrigins: ["playaos.local", "*.playaos.local"],
  compiler: {
    removeConsole: process.env.NODE_ENV === "production",
  },
  images: {
    remotePatterns: [
      { hostname: "www.gravatar.com" },
      { hostname: "*.public.blob.vercel-storage.com" },
      ...supabaseRemotePattern,
    ],
  },
  async headers() {
    return [];
  },
  // The /pricing page was removed when platform billing was retired; keep old links working.
  async redirects() {
    return [{ source: "/pricing", destination: "/", permanent: true }];
  },
};

const withVercelToolbar = createWithVercelToolbar();

const withMDX = createMDX();

export default withMDX(
  withSentryConfig(withVercelToolbar(nextConfig), {
    // For all available options, see:
    // https://www.npmjs.com/package/@sentry/webpack-plugin#options

    // No default org: without SENTRY_ORG (or SENTRY_AUTH_TOKEN) the build skips source-map upload.
    org: process.env.SENTRY_ORG,

    project: "playa-os",

    authToken: process.env.SENTRY_AUTH_TOKEN,

    sourcemaps: {
      disable: !(process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG),
    },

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
  }),
);
