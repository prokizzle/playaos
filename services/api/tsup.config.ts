import { defineConfig } from "tsup";

// Bundle the Hono app + every workspace dep (@playa-os/*) into a single ESM
// file. The Vercel function entry (api/[[...route]].ts) imports the bundle,
// not the source — so Vercel's framework adapter only has to compile that one
// tiny wrapper, and no bare workspace specifiers reach the function runtime
// (which would resolve them via package exports → src/*.ts and crash on
// extensionless imports, exactly what api.playaos.app was failing on).
export default defineConfig({
  entry: { app: "src/index.ts" },
  outDir: "dist",
  format: ["esm"],
  target: "es2022",
  bundle: true,
  noExternal: [/^@playa-os\//],
  sourcemap: true,
  clean: true,
  dts: false,
  splitting: false,
  external: [/^node:/],
});
