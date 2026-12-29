import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: [
    "@playa-os/auth",
    "@playa-os/db",
    "@playa-os/portal-data",
    "@playa-os/portal-infra",
    "@playaos/ui",
    "@playaos/ui-default",
    "@playaos/ui-kit",
  ],
  // supabase/config.toml sets site_url to http://127.0.0.1:3000, so the OAuth consent redirect
  // lands on 127.0.0.1 rather than localhost. Next dev treats that as an unrecognised
  // cross-origin dev host and refuses to serve HMR to it, which leaves the page unhydrated —
  // the sign-in form then submits natively instead of running its client-side handler, and no
  // session is ever established. Dev-only; ignored by `next build`.
  allowedDevOrigins: ["127.0.0.1", "localhost", "auth.playaos.local", "*.playaos.local"],
};

// Source-map upload needs both the org slug and an auth token. There is no default org: without
// SENTRY_ORG the build still succeeds, it just skips the upload.
const canUploadSourceMaps = Boolean(process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG);

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT ?? "playa-os-auth",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  sourcemaps: {
    disable: !canUploadSourceMaps,
  },
  widenClientFileUpload: canUploadSourceMaps,
});
