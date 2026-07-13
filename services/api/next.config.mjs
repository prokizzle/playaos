/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep native/binary deps external to the Next.js server bundle so they
  // resolve from the function's node_modules at runtime. Mirrors the
  // previous tsup `external` list (Sentry's OpenTelemetry submodules and
  // postgres's native parser confuse webpack/turbopack bundling).
  serverExternalPackages: ["@sentry/node", "postgres"],
  // Workspace packages whose source TypeScript is imported directly from
  // services/api (rather than a built `dist/`). Next must transpile these
  // through the same pipeline as our own code or it can't resolve their
  // extensionless ESM imports.
  transpilePackages: [
    "@playa-os/db",
    "@playa-os/shared",
    "@playa-os/auth",
    "@playa-os/portal-data",
    "@playa-os/portal-infra",
    "@playa-os/queue",
    "@playaos/api-client",
    "@playaos/mcp",
  ],
};

export default nextConfig;
