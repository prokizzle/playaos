import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  // ESM-only — `@playaos/api-client` is ESM-only too, so a CJS bundle here
  // would emit `require("@playaos/api-client")` and fail at runtime with
  // ERR_REQUIRE_ESM for CJS consumers. Match the api-client's shape.
  format: ["esm"],
  // Every package here is `type: module`, so leaving extensions unfixed yields
  // .js for ESM and .cjs for CJS — the names package.json `exports` and the
  // published tarballs already use. tsdown's default (fixedExtension = platform
  // === "node") would emit .mjs/.d.mts and break every consumer.
  fixedExtension: false,
  // sourcemap:false — tsup emitted no .d.ts.map, and shipping one would add files
  // to the published tarballs that consumers never had.
  dts: { sourcemap: false },
  clean: true,
  sourcemap: true,
  target: "es2022",
  deps: { neverBundle: ["react", "@playaos/api-client"] },
});
