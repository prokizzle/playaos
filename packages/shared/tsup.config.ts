import { defineConfig } from "tsup";

// Mirrors packages/db/tsup.config.ts — keeps every exported subpath as its own
// ESM bundle so Node ESM resolution works in services/api without requiring
// consumers to also transpile @playa-os/shared.
export default defineConfig({
  entry: ["src/index.ts", "src/shifts.ts", "src/playa.ts", "src/storage.ts", "src/embed.ts", "src/types.ts"],
  format: ["esm"],
  dts: {
    resolve: true,
    entry: ["src/index.ts", "src/shifts.ts", "src/playa.ts", "src/storage.ts", "src/embed.ts", "src/types.ts"],
  },
  tsconfig: "tsconfig.build.json",
  clean: true,
  sourcemap: true,
  target: "es2022",
  external: [/^@aws-sdk/, /^@playa-os\//],
});
