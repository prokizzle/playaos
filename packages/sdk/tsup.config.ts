import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  // ESM-only — `@playaos/api-client` is ESM-only too, so a CJS bundle here
  // would emit `require("@playaos/api-client")` and fail at runtime with
  // ERR_REQUIRE_ESM for CJS consumers. Match the api-client's shape.
  format: ["esm"],
  dts: true,
  clean: true,
  sourcemap: true,
  target: "es2022",
  external: ["react", "@playaos/api-client"],
});
