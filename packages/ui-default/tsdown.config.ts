import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    admin: "src/admin.ts",
    payments: "src/payments.ts",
    index: "src/index.ts",
    onboarding: "src/onboarding.ts",
    profile: "src/profile.ts",
    shifts: "src/shifts.ts",
  },
  // Preserve client boundaries for interactive workflows without changing the server-safe main entry.
  banner: ({ fileName }) =>
    fileName.startsWith("onboarding.") ||
    fileName.startsWith("admin.") ||
    fileName.startsWith("payments.") ||
    fileName.startsWith("profile.") ||
    fileName.startsWith("shifts.")
      ? { js: '"use client";' }
      : undefined,
  format: ["esm", "cjs"],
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
  deps: { neverBundle: ["react", "@playaos/ui"] },
});
