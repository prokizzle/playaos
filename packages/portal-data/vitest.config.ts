import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@playa-os/portal-data": path.resolve(__dirname, "./src"),
      "@playa-os/portal-auth": path.resolve(__dirname, "../portal-auth/src"),
      "@playa-os/portal-infra": path.resolve(__dirname, "../portal-infra/src"),
      "server-only": path.resolve(__dirname, "../portal-infra/src/__test-shims__/server-only.ts"),
    },
  },
});
