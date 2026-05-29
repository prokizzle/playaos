import { withSentryConfig } from "@sentry/nextjs";
import createWithVercelToolbar from "@vercel/toolbar/plugins/next";
import { withAxiom } from "next-axiom";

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

// CSP for embed pages — keep in sync with src/lib/embed/security.ts.
// Duplication is unavoidable: next.config.mjs is plain ESM and cannot import TS files.
// A test in src/lib/embed/security.test.ts asserts both strings match.
const EMBED_CSP =
  "default-src 'none'; " +
  // 'unsafe-inline' required for Next.js App Router inline bootstrap/hydration scripts.
  "script-src 'self' 'unsafe-inline' https://js.stripe.com https://widgets.givebutter.com; " +
  "frame-src https://js.stripe.com https://widgets.givebutter.com; " +
  "connect-src 'self' https://api.stripe.com; " +
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: https:; " +
  "font-src 'self' data:; " +
  "form-action 'self' https://js.stripe.com; " +
  "frame-ancestors *;";

const EMBED_SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: EMBED_CSP },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: [
    "@playaos/api-client",
    "@playaos/ui",
    "@playaos/ui-default",
    "@playaos/ui-kit",
    "@playaos/sdk",
    "@playa-os/portal-data",
    "@playa-os/portal-ui",
    "@playa-os/portal-infra",
  ],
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
      ...supabaseRemotePattern,
    ],
  },
  async headers() {
    return [
      {
        // Embed page routes — the bare checkout widget and any future embed pages.
        source: "/checkout",
        headers: EMBED_SECURITY_HEADERS,
      },
      {
        // Future public embed API routes (/api/embed/v1/*).
        // These set CORS * to allow unauthenticated requests from any third-party site
        // that embeds the SDK. Authenticated embed endpoints must validate the embed JWT.
        source: "/api/embed/v1/:path*",
        headers: [
          ...EMBED_SECURITY_HEADERS,
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET, POST, OPTIONS" },
          { key: "Access-Control-Allow-Headers", value: "Content-Type, Authorization, X-Camp-Key" },
          { key: "Access-Control-Max-Age", value: "86400" },
        ],
      },
    ];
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
