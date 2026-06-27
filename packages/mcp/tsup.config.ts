import { defineConfig } from "tsup";

const shared = {
  format: ["esm"] as const,
  outDir: "dist",
  bundle: true,
  noExternal: [/.*/],
  splitting: false,
  dts: false,
};

export default defineConfig([
  // CLI binary — needs the shebang so it can be executed directly.
  {
    ...shared,
    entry: { cli: "src/cli.ts" },
    banner: { js: "#!/usr/bin/env node" },
    clean: true,
  },
  // Library entrypoint (imported by hosts, e.g. mcp-handler) — NO shebang.
  {
    ...shared,
    entry: { index: "src/index.ts" },
    clean: false,
  },
]);
