import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    testTimeout: 10000,
    setupFiles: ["./src/test/setup.ts"],
    exclude: ["**/node_modules/**", "**/dist/**", ".next/**", "**/e2e/**", ".worktrees/**"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html", "lcov"],
      exclude: [
        "node_modules/**",
        "src/test/**",
        "**/*.d.ts",
        "**/*.config.*",
        "**/types/**",
        "src/lib/drizzle/schema/schema.ts",
        "src/lib/drizzle/schema/relations.ts",
        "src/lib/drizzle/index.ts",
        // Declarative Drizzle schema (no runtime logic to unit-test); keeps global thresholds meaningful.
        "packages/db/src/schema/**",
      ],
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
      "@playaos/api-client": path.resolve(__dirname, "./packages/api-client/src/index.ts"),
      "@playaos/sdk": path.resolve(__dirname, "./packages/sdk/src/index.ts"),
      // Route @playa-os/casl through its source so vi.mock() intercepts work.
      "@playa-os/casl": path.resolve(__dirname, "./packages/casl/src/index.ts"),
    },
  },
});
