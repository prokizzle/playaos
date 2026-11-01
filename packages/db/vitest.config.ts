import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    testTimeout: 10000,
    hookTimeout: 30_000,
    setupFiles: ["./src/test/setup.ts"],
    exclude: ["**/node_modules/**", ".next/**", "e2e/**"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      exclude: [
        "node_modules/**",
        "src/test/**",
        "**/*.d.ts",
        "**/*.config.*",
        "**/types/**",
        "src/lib/drizzle/schema/schema.ts",
        "src/lib/drizzle/schema/relations.ts",
        "src/lib/drizzle/index.ts",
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
      "server-only": path.resolve(__dirname, "../portal-infra/src/__test-shims__/server-only.ts"),
    },
  },
});
