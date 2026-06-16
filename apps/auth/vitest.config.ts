import { defineConfig } from "vitest/config";

import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    testTimeout: 10000,
    exclude: ["**/node_modules/**", "**/.next/**", "**/dist/**", "**/e2e/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // server-only throws on any non-RSC import, including vitest. Stub it.
      "server-only": path.resolve(__dirname, "../../packages/portal-infra/src/__test-shims__/server-only.ts"),
    },
  },
});
