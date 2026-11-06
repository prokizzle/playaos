import { defineConfig } from "vitest/config";

import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // server-only throws on any non-RSC import, including vitest. Stub it as the root config does.
      "server-only": path.resolve(__dirname, "../../packages/portal-infra/src/__test-shims__/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    globals: true,
    exclude: ["**/node_modules/**", ".next/**"],
  },
});
