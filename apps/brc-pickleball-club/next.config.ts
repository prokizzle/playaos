import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import { publicStorageHostname } from "./lib/playaos/storage";

// PostHog reverse proxy: browser → /ingest/* → PostHog cloud.
// First-party hostname defeats ad blockers; assets host is derived so
// switching clouds (US ↔ EU) only requires changing NEXT_PUBLIC_POSTHOG_HOST.
const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://us.i.posthog.com";
const posthogAssetsHost = posthogHost.replace(".i.posthog.com", "-assets.i.posthog.com");

const storageHostname = publicStorageHostname();
const nextConfig: NextConfig = {
  images: {
    remotePatterns: storageHostname
      ? [{ protocol: "https", hostname: storageHostname, port: "", pathname: "/storage/v1/object/public/**" }]
      : [],
  },
  transpilePackages: ["@playaos/api-client", "@playaos/react", "@playaos/ui", "@playaos/ui-default", "@playaos/ui-kit"],
  // @playaos/ui@0.1.0 (and its @playaos/ui-default sibling) ship a barrel index
  // that statically re-exports every component (InterviewScheduler,
  // DirectoryProfileCard, Canvas, …). Importing just the DataTable or
  // MemberShellLayout would otherwise force the bundler to resolve those
  // siblings and their deps (@tanstack/react-form, lucide brand icons, dnd) —
  // @tanstack/react-form isn't installed, so the unoptimized barrel breaks the
  // build. optimizePackageImports rewrites the barrel import to the specific
  // modules we use, so unused siblings are never resolved or bundled.
  experimental: {
    ...(process.env.CI ? { cpus: 2 } : {}),
    optimizePackageImports: ["@playaos/ui", "@playaos/ui-default", "@playaos/ui-kit"],
  },
  async rewrites() {
    return [
      {
        source: "/ingest/static/:path*",
        destination: `${posthogAssetsHost}/static/:path*`,
      },
      {
        source: "/ingest/:path*",
        destination: `${posthogHost}/:path*`,
      },
    ];
  },
  // PostHog ingestion is sensitive to trailing-slash normalization.
  skipTrailingSlashRedirect: true,
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  // Only print logs for uploading source maps in CI.
  silent: !process.env.CI,
  // Skip source-map upload locally when the auth token is missing.
  sourcemaps: {
    disable: !process.env.SENTRY_AUTH_TOKEN,
  },
  // Keep Sentry's own build-time telemetry off until org explicitly opts in.
  telemetry: false,
});
