import { defineConfig } from "tsup";

export default defineConfig({
  entry: { sdk: "src/index.ts" },
  format: ["esm"],
  dts: true,
  sourcemap: true,
  minify: true,
  clean: true,
  target: "es2022",
  outDir: "dist",
  splitting: false,
  treeshake: true,
});
