import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  sourcemap: true,
  target: "es2022",
  // Inject the scoped <ApplicationForm> stylesheet at runtime so consumers need
  // no CSS import and no Tailwind config — true drop-in.
  injectStyle: true,
  external: ["react", "@tanstack/react-query", "@playaos/api-client", "@playaos/api-client/schemas"],
});
