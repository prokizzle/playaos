import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    maxWorkers: process.env.CI ? 4 : 2,
    pool: "forks",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    exclude: ["node_modules/**", ".next/**", "e2e/**", ".worktrees/**", ".claude/**"],
    testTimeout: 10_000,
    // @playaos/ui / ui-default / ui-kit ship ESM whose relative imports are
    // extensionless (bundlers resolve them; Node ESM does not). Vite inlines
    // these packages so its resolver loads them instead of Node's.
    server: {
      deps: {
        inline: [/@playaos\//],
      },
    },
    coverage: {
      provider: "v8",
      // `lcov` writes coverage/lcov.info, which Sonar's JS/TS analyzer
      // ingests via sonar.javascript.lcov.reportPaths. The other reporters
      // remain for local/dev viewing and the existing ratchet pipeline.
      reporter: ["text", "json", "html", "cobertura", "lcov"],
      exclude: ["node_modules/**", "src/test/**", "**/*.d.ts", "**/*.config.*", "**/types/**"],
      // Two-tier coverage policy:
      //
      //   1. The thresholds below (90/90/92/90) are *aspirational dev targets*
      //      surfaced when you run `pnpm test:coverage` locally. They never
      //      run in CI — the Tests workflow uses `pnpm test -- --run` (no
      //      coverage flag), so these numbers are dev guidance only. Vitest
      //      WILL fail a `--coverage` run that doesn't meet them, so don't
      //      drop them without a plan.
      //   2. The *enforced floor* is `coverage/ratchet.json`, applied by
      //      `scripts/coverage-ratchet.mjs` via `pnpm test:coverage:ratchet`.
      //      That floor moves up as coverage improves and never down.
      //
      // Aim for the targets here; you only need to clear the ratchet to merge.
      // When raising the ratchet, remember to also update
      // `coverage/ratchet.json` in the same commit.
      thresholds: {
        global: {
          statements: 90,
          branches: 90,
          functions: 92,
          lines: 90,
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
