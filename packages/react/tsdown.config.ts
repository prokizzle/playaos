import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  // sourcemap:false — tsup emitted no .d.ts.map, and shipping one would add files
  // to the published tarballs that consumers never had.
  dts: { sourcemap: false },
  clean: true,
  sourcemap: true,
  target: "es2022",
  // Every package here is `type: module`, so leaving extensions unfixed yields
  // .js for ESM and .cjs for CJS — the names package.json `exports` and the
  // published tarballs already use. tsdown's default (fixedExtension = platform
  // === "node") would emit .mjs/.d.mts and break every consumer.
  fixedExtension: false,
  deps: {
    neverBundle: ["react", "@tanstack/react-query", "@playaos/api-client", "@playaos/api-client/schemas"],
  },
});
