import { defineConfig } from "vitest/config";

import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
  resolve: {
    alias: {
      // `server-only` throws on any non-RSC import, including vitest. Stub it.
      "server-only": path.resolve(__dirname, "./src/__test-shims__/server-only.ts"),
    },
  },
});
