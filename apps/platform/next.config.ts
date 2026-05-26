import { withSentryConfig } from "@sentry/nextjs";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Platform app serves app.playaos.app — no portal routes, no marketing routes.
  // Portal packages (@playa-os/portal-data, /portal-ui, /portal-infra) are
  // intentionally excluded here — the platform app doesn't import them and
  // adding them would couple platform builds to portal package dependencies.
  transpilePackages: [
    "@playaos/ui",
    "@playaos/ui-default",
    "@playaos/ui-kit",
    "@playaos/sdk",
    "@playa-os/auth",
    "@playa-os/casl",
    "@playa-os/db",
    "@playaos/api-client",
    "@playa-os/shared",
  ],
};

const hasSentryAuthToken = Boolean(process.env.SENTRY_AUTH_TOKEN);

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG ?? "feeling-mindful",
  project: process.env.SENTRY_PROJECT ?? "playa-os",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  sourcemaps: {
    disable: !hasSentryAuthToken,
  },
  widenClientFileUpload: hasSentryAuthToken,
});
