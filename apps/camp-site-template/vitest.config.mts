import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    maxWorkers: 2,
    pool: "forks",
    exclude: ["**/node_modules/**", "**/.next/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "."),
      // `server-only` throws outside a React Server Components bundle; tests import server modules directly.
      "server-only": path.resolve(import.meta.dirname, "test/server-only.ts"),
    },
  },
});
