import { defineConfig } from "tsup";

export default defineConfig({
  entry: { sdk: "src/index.ts" },
  // esm for npm/bundler consumers; iife (dist/sdk.global.js) is the classic
  // <script src> CDN build that self-registers the custom elements on load —
  // the "paste one script tag into any CMS" model. globalName exposes the
  // SDK helpers as window.PlayaOS for non-module pages.
  format: ["esm", "iife"],
  globalName: "PlayaOS",
  dts: true,
  sourcemap: true,
  minify: true,
  clean: true,
  target: "es2022",
  outDir: "dist",
  splitting: false,
  treeshake: true,
});
