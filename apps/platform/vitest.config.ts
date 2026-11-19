import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

import { resolveWorkspaceSrc } from "../../vitest/resolve-workspace-src";
import path from "node:path";

export default defineConfig({
  // Workspace imports resolve to src, never a stale dist (playa-0i3qp.11.51): scripts/test-rls.sh
  // runs the importer writer suite (src/lib/migration-execute.integration.test.ts) through this config.
  plugins: [react(), resolveWorkspaceSrc(path.resolve(__dirname, "../.."))],
  test: {
    environment: "jsdom",
    globals: true,
    testTimeout: 10000,
    setupFiles: ["./src/test/setup.ts"],
    exclude: ["**/node_modules/**", "**/dist/**", ".next/**", "**/e2e/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // server-only throws outside RSC; stub it for vitest
      "server-only": path.resolve(__dirname, "../../packages/portal-infra/src/__test-shims__/server-only.ts"),
    },
  },
});
