import { defineConfig } from "tsup";

// Mirrors packages/db/tsup.config.ts — one ESM bundle per exported subpath so
// Node ESM resolution works in services/api without requiring consumers to
// also transpile @playa-os/auth.
export default defineConfig({
  entry: ["src/index.ts", "src/admin-roles.ts", "src/supabase.ts"],
  format: ["esm"],
  dts: { resolve: true, entry: ["src/index.ts", "src/admin-roles.ts", "src/supabase.ts"] },
  tsconfig: "tsconfig.build.json",
  clean: true,
  sourcemap: true,
  target: "es2022",
  external: [/^jose/, /^next/, /^@playa-os\//],
});
