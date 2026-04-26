import { defineConfig } from "tsup";

export default defineConfig({
  entry: { cli: "src/cli.ts" },
  format: ["esm"],
  outDir: "dist",
  bundle: true,
  noExternal: [/.*/],
  banner: { js: "#!/usr/bin/env node" },
  splitting: false,
  clean: true,
  dts: false,
});
