import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    maxWorkers: 2,
    exclude: ["**/node_modules/**", "**/.next/**", "**/dist/**", "**/e2e/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "."),
      "@playaos/api-client": path.resolve(import.meta.dirname, "../../packages/api-client/src/index.ts"),
      "server-only": path.resolve(import.meta.dirname, "../../packages/portal-infra/src/__test-shims__/server-only.ts"),
    },
  },
});
