import { defineConfig } from "vitest/config";

import { resolveWorkspaceSrc } from "../../vitest/resolve-workspace-src";
import path from "node:path";

export default defineConfig({
  // Workspace imports resolve to src, never a stale dist (playa-0i3qp.11.51).
  plugins: [resolveWorkspaceSrc(path.resolve(__dirname, "../.."))],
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
