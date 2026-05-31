import { defineConfig } from "tsup";

// Bundle the Vercel function entry directly into api/[[...route]].js with
// every @playa-os/* workspace dep inlined. The source TypeScript entry lives
// at src/handler-entry.ts so Vercel's framework adapter doesn't auto-pickup
// a `.ts` from api/ and run its own tsc over the workspace — every prior
// hotfix that left a `.ts` in api/ kept hitting that auto-compile and
// crashing on extensionless ESM imports inside packages/db/src.
export default defineConfig({
  entry: { "[[...route]]": "src/handler-entry.ts" },
  outDir: "api",
  format: ["esm"],
  target: "es2022",
  bundle: true,
  noExternal: [/^@playa-os\//],
  sourcemap: false,
  clean: false,
  dts: false,
  splitting: false,
  // @sentry/node ships native deps + OpenTelemetry submodules that confuse the
  // bundler — let Vercel install it via npm at build time instead of inlining.
  external: [/^node:/, /^@sentry\//],
});
