import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Branding image actions validate files at 5MB; allow multipart overhead
      // past Next's 1MB default so users see the app-level validation instead of 413s.
      bodySizeLimit: "6mb",
    },
  },
  // Platform app serves app.playaos.app — no portal routes, no marketing routes.
  // @playa-os/portal-infra is included only for its /storage helper (branding
  // image uploads); @playa-os/portal-data and /portal-ui remain excluded.
  transpilePackages: [
    "@playaos/ui",
    "@playaos/ui-default",
    "@playaos/ui-kit",
    "@playaos/sdk",
    "@playa-os/auth",
    "@playa-os/casl",
    "@playa-os/db",
    "@playa-os/portal-infra",
    "@playaos/api-client",
    "@playa-os/shared",
  ],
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
