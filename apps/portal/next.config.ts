import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

// Pin next/image to THIS Supabase project's public storage path. A bare
// `*.supabase.co` wildcard would let the optimizer be abused as an open
// image proxy for any Supabase project. Falls back to no Supabase pattern
// when the env var is unset (test/dev) — branding then renders the default.
const supabaseHost = (() => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return undefined;
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
})();

const nextConfig: NextConfig = {
  output: "standalone",
  // Vercel's 8 GB build machine OOMs (exit 137) during next build's built-in
  // type check. CI's Type Check job already runs `tsc --noEmit` for this
  // package on every PR, so skip the duplicate pass on Vercel only. Local and
  // CI builds still type-check.
  typescript: { ignoreBuildErrors: Boolean(process.env.VERCEL) },
  transpilePackages: [
    "@playaos/ui",
    "@playaos/ui-default",
    "@playaos/ui-kit",
    "@playaos/sdk",
    "@playa-os/auth",
    "@playa-os/shared",
    "@playa-os/portal-data",
    "@playa-os/portal-ui",
    "@playa-os/portal-infra",
    "@playa-os/portal-auth",
    "@playa-os/queue",
  ],
  // Portal sanitizer allowlists *.supabase.co (Supabase Storage); next/image
  // is pinned to this project's host + public storage path (see supabaseHost).
  // Gravatar is always allowed — used as fallback avatar when no profile photo.
  images: {
    remotePatterns: [
      ...(supabaseHost
        ? [{ protocol: "https" as const, hostname: supabaseHost, pathname: "/storage/v1/object/public/**" }]
        : []),
      { protocol: "https" as const, hostname: "www.gravatar.com", pathname: "/avatar/**" },
    ],
  },
};

// Source-map upload needs both the org slug and an auth token. There is no default org: without
// SENTRY_ORG the build still succeeds, it just skips the upload.
const canUploadSourceMaps = Boolean(process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG);

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT ?? "playa-os",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  sourcemaps: {
    disable: !canUploadSourceMaps,
  },
  widenClientFileUpload: canUploadSourceMaps,
});
