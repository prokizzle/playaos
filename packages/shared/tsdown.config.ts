import { defineConfig } from "tsdown";

// Mirrors packages/db/tsdown.config.ts — keeps every exported subpath as its own
// ESM bundle so Node ESM resolution works in services/api without requiring
// consumers to also transpile @playa-os/shared.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/developer-setup.ts",
    "src/shifts.ts",
    "src/playa.ts",
    "src/storage.ts",
    "src/embed.ts",
    "src/types.ts",
    "src/supabase-timeout.ts",
    "src/supabase-cache-headers.ts",
  ],
  format: ["esm"],
  // Every package here is `type: module`, so leaving extensions unfixed yields
  // .js for ESM and .cjs for CJS — the names package.json `exports` and the
  // published tarballs already use. tsdown's default (fixedExtension = platform
  // === "node") would emit .mjs/.d.mts and break every consumer.
  fixedExtension: false,
  // No dts: this package is private:true and every `exports.types` already points at
  // ./src/*.ts, so consumers typecheck against source and the emitted declarations
  // were never read. Skipping them removes the slowest part of the build.
  dts: false,
  tsconfig: "tsconfig.build.json",
  clean: true,
  sourcemap: true,
  target: "es2022",
  deps: { neverBundle: [/^@aws-sdk/, /^@playa-os\//] },
});
