import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { sdk: "src/index.ts" },
  // esm for npm/bundler consumers; iife (dist/sdk.global.js) is the classic
  // <script src> CDN build that self-registers the custom elements on load —
  // the "paste one script tag into any CMS" model. globalName exposes the
  // SDK helpers as window.PlayaOS for non-module pages.
  format: ["esm", "iife"],
  // Every package here is `type: module`, so leaving extensions unfixed yields
  // .js for ESM and .cjs for CJS — the names package.json `exports` and the
  // published tarballs already use. tsdown's default (fixedExtension = platform
  // === "node") would emit .mjs/.d.mts and break every consumer.
  fixedExtension: false,
  globalName: "PlayaOS",
  // sourcemap:false — tsup emitted no .d.ts.map, and shipping one would add files
  // to the published tarballs that consumers never had.
  dts: { sourcemap: false },
  sourcemap: true,
  minify: true,
  clean: true,
  target: "es2022",
  outDir: "dist",
  treeshake: true,
  // package.json `unpkg`/`jsdelivr` point at dist/sdk.global.js — the CDN URL people
  // paste into a CMS. tsdown names iife output sdk.iife.js by default, so rename it
  // back rather than invalidate every published script tag.
  outputOptions(options, format) {
    if (format === "iife") return { ...options, entryFileNames: "[name].global.js" };
  },
});
