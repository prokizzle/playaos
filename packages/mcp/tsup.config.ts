import { defineConfig } from "tsup";

const shared = {
  format: ["esm"] as const,
  outDir: "dist",
  bundle: true,
  // Bundle every workspace/npm dep inline so the CLI + hosted lib have no runtime
  // node_modules requirement — EXCEPT `@playa-os/portal-data`. Its domain-write
  // functions (used only by the camp-admin write tools) drag in react-email, the
  // queue client, and Resend, which balloon the bundle ~4x. The only consumer of
  // those tools is `services/api`, which already lists `@playa-os/portal-data` in
  // `transpilePackages` and resolves it directly — so we keep it external here.
  external: [/^@playa-os\/portal-data(\/|$)/],
  // Bundle everything EXCEPT @playa-os/portal-data (the negative lookahead lets the
  // `external` rule above win for it — a bare `[/.*/]` would override `external`).
  noExternal: [/^(?!@playa-os\/portal-data(\/|$)).*/],
  splitting: false,
  dts: false,
};

export default defineConfig([
  // CLI binary — needs the shebang so it can be executed directly.
  {
    ...shared,
    entry: { cli: "src/cli.ts" },
    banner: { js: "#!/usr/bin/env node" },
    clean: true,
  },
  // Library entrypoint (imported by hosts, e.g. mcp-handler) — NO shebang.
  {
    ...shared,
    entry: { index: "src/index.ts" },
    clean: false,
  },
]);
