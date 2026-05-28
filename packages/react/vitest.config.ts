import { defineConfig } from "vitest/config";

import path from "node:path";

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    coverage: {
      provider: "v8",
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
  resolve: {
    alias: {
      // More-specific subpath first: string aliases are prefix-matched in order.
      "@playaos/api-client/schemas": path.resolve(__dirname, "../api-client/src/applications-schema.ts"),
      "@playaos/api-client": path.resolve(__dirname, "../api-client/src/index.ts"),
    },
  },
});
