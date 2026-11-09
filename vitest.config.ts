import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

import { resolveWorkspaceSrc } from "./vitest/resolve-workspace-src";
import fs from "node:fs";
import path from "node:path";

function resolveAtAlias() {
  return {
    name: "resolve-at-alias",
    enforce: "pre" as const,
    resolveId(id: string) {
      if (!id.startsWith("@/")) return;
      const rel = id.slice(2);
      const bases = ["./src", "./apps/portal/src", "./apps/platform/src", "./apps/auth/src"];
      const suffixes = ["", ".ts", ".tsx", "/index.ts"];
      for (const base of bases) {
        for (const suffix of suffixes) {
          const candidate = path.resolve(__dirname, base, rel + suffix);
          try {
            if (fs.statSync(candidate).isFile()) {
              return candidate;
            }
          } catch {
            // continue
          }
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [resolveAtAlias(), resolveWorkspaceSrc(__dirname), react()],
  test: {
    environment: "jsdom",
    globals: true,
    testTimeout: 10000,
    setupFiles: ["./src/test/setup.ts"],
    // `vitest run --changed <ref>` (PR CI) runs only tests whose import graph reaches a changed
    // file. A change to any of these files can alter every test, so it forces the full suite.
    // Setting this option replaces Vitest's defaults, so package.json and configs are restated.
    // Plain globs on purpose: picomatch never matches a `*/**` tail against a file, so Vitest's
    // own default `**/{vitest,vite}.config.*/**` silently matches no config file.
    forceRerunTriggers: [
      "**/package.json",
      "**/pnpm-lock.yaml",
      "**/tsconfig*.json",
      "**/vitest.config.*",
      "**/vite.config.*",
      "**/vitest.setup.*",
      "**/src/test/setup.*",
      // Shared config helpers (resolveWorkspaceSrc): they shape module resolution for every suite.
      "**/vitest/*.ts",
    ],
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      ".next/**",
      "**/e2e/**",
      ".worktrees/**",
      ".claude/worktrees/**",
      "apps/wafflecamp/**",
      "apps/wafflecamp-mobile/**",
      "scripts/ci/*.test.mjs",
      "apps/brc-pickleball-club/**",
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "json-summary"],
      // Enforce an 80% floor on packages that already clear it. Expand the include list as
      // surfaces reach the bar — monorepo-wide coverage is ~57% (statements) today, so a
      // blanket include would keep CI permanently red. Measured per-surface ranking and the
      // next candidates (packages/ui at ~78% branches, packages/mcp at ~76%) are on PLA-918.
      include: [
        "packages/portal-infra/src/**",
        "packages/queue/src/**",
        // PLA-918: joined the gate once getDefaultOrgId and the transient-retry branches
        // were covered — this is the auth gate, so it should not be allowed to regress.
        "packages/portal-auth/src/**",
        "packages/ui-kit/src/**",
      ],
      exclude: [
        "node_modules/**",
        "src/test/**",
        "**/*.d.ts",
        "**/*.config.*",
        "**/types/**",
        "**/*.test.ts",
        "**/*.test.tsx",
        "**/__tests__/**",
        "**/__test-shims__/**",
        // Client realtime hooks + supabase admin helper are exercised in app
        // integration, not unit tests — including them tanks the gated floor.
        "packages/portal-infra/src/realtime/**",
        "packages/portal-infra/src/supabase/**",
      ],
      // Flat keys — Vitest treats a nested `global: {…}` as a glob named "global",
      // so the previous 90% nested block never enforced anything (PLA-210).
      thresholds: {
        statements: 80,
        branches: 80,
        functions: 80,
        lines: 80,
      },
    },
  },
  resolve: {
    alias: {
      // Edge Function consumers import zod via esm.sh; redirect for vitest (Node).
      "https://esm.sh/zod@3.23.8": path.resolve(__dirname, "./node_modules/zod"),
      "@/lib/auth-admin-client": path.resolve(__dirname, "./apps/platform/src/lib/auth-admin-client.ts"),
      "@/lib/auth-app-client": path.resolve(__dirname, "./apps/platform/src/lib/auth-app-client.ts"),
      "@/lib/platform-auth": path.resolve(__dirname, "./apps/platform/src/lib/platform-auth.ts"),
      "@/lib/google-oauth-state": path.resolve(__dirname, "./apps/platform/src/lib/google-oauth-state.ts"),
      // apps/portal's `@/config/camp` re-exports the portal-data config; route it to source
      // so portal unit tests (e.g. lib/branding/site-images) resolve under the root runner.
      "@/config/camp": path.resolve(__dirname, "./packages/portal-data/src/config/camp.ts"),
      // Generic `@/` aliases are handled by the resolveAtAlias plugin above.
      // More-specific subpath first: string aliases are prefix-matched in order.
      "@playaos/api-client/schemas": path.resolve(__dirname, "./packages/api-client/src/applications-schema.ts"),
      "@playaos/api-client": path.resolve(__dirname, "./packages/api-client/src/index.ts"),
      "@playaos/sdk": path.resolve(__dirname, "./packages/sdk/src/index.ts"),
      // Workspace packages that still resolve to `dist/` are handled by resolveWorkspaceSrc()
      // above, which derives the mapping from each package's own `exports` field (PLA-1047).
      // Route @playa-os/casl through its source so vi.mock() intercepts work.
      "@playa-os/casl/features": path.resolve(__dirname, "./packages/casl/src/features.ts"),
      "@playa-os/casl/presets": path.resolve(__dirname, "./packages/casl/src/presets.ts"),
      "@playa-os/casl/abilities": path.resolve(__dirname, "./packages/casl/src/abilities.ts"),
      "@playa-os/casl": path.resolve(__dirname, "./packages/casl/src/index.ts"),
      // New extracted packages — route sub-path imports to their src/ directories.
      "@playa-os/portal-infra": path.resolve(__dirname, "./packages/portal-infra/src"),
      "@playa-os/portal-data": path.resolve(__dirname, "./packages/portal-data/src"),
      "@playa-os/portal-ui": path.resolve(__dirname, "./packages/portal-ui/src"),
      // server-only throws on any non-RSC import, including vitest. Stub it.
      "server-only": path.resolve(__dirname, "./packages/portal-infra/src/__test-shims__/server-only.ts"),
    },
  },
});
