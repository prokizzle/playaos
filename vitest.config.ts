import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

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
  plugins: [resolveAtAlias(), react()],
  test: {
    environment: "jsdom",
    globals: true,
    testTimeout: 10000,
    setupFiles: ["./src/test/setup.ts"],
    exclude: ["**/node_modules/**", "**/dist/**", ".next/**", "**/e2e/**", ".worktrees/**", ".claude/worktrees/**"],
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "json-summary"],
      // Enforce an 80% floor on packages that already clear it. Expand the include
      // list via PLA-211/212/213/918 once those surfaces can meet the same bar —
      // monorepo-wide coverage is ~45% today and would keep CI permanently red.
      include: ["packages/portal-infra/src/**", "packages/queue/src/**"],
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
      // Route @playa-os/casl through its source so vi.mock() intercepts work.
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
