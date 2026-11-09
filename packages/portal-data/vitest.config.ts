import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

import { resolveWorkspaceSrc } from "../../vitest/resolve-workspace-src";
import path from "node:path";

export default defineConfig({
  // Workspace imports resolve to src, never a stale dist (playa-0i3qp.11.51).
  plugins: [resolveWorkspaceSrc(path.resolve(__dirname, "../..")), react()],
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
