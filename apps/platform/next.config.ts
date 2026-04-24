import { withSentryConfig } from "@sentry/nextjs";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Platform app serves app.playaos.app — no portal routes, no marketing routes.
  // All data fetching goes through the API service via @playa-os/api-client.
  transpilePackages: ["@playa-os/ui", "@playa-os/auth", "@playa-os/api-client", "@playa-os/shared"],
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
