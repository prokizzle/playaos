import { defineConfig } from "tsdown";

const shared = {
  format: ["esm"] as const,
  // Every package here is `type: module`, so leaving extensions unfixed yields
  // .js for ESM and .cjs for CJS — the names package.json `exports` and the
  // published tarballs already use. tsdown's default (fixedExtension = platform
  // === "node") would emit .mjs/.d.mts and break every consumer.
  fixedExtension: false,
  outDir: "dist",
  // Bundle every workspace/npm dep inline so the CLI + hosted lib have no runtime
  // node_modules requirement — EXCEPT `@playa-os/portal-data`. Its domain-write
  // functions (used only by the camp-admin write tools) drag in react-email, the
  // queue client, and Resend, which balloon the bundle ~4x. The only consumer of
  // those tools is `services/api`, which already lists `@playa-os/portal-data` in
  // `transpilePackages` and resolves it directly — so we keep it external here.
  deps: {
    neverBundle: [/^@playa-os\/portal-data(\/|$)/],
    // Bundle everything EXCEPT @playa-os/portal-data — the negative lookahead lets
    // the neverBundle rule above win for it, where a bare /.*/ would override it.
    alwaysBundle: [/^(?!@playa-os\/portal-data(\/|$)).*/],
    // Declarations must REFERENCE the MCP SDK rather than inline it. Consumers pass a
    // server built from their own @modelcontextprotocol/server, so an inlined structural
    // copy is a different nominal type and every registerX(server) call stops type-checking
    // (services/api). Inlining also blew index.d.ts from 112 lines to 9,376. The JS bundle
    // still inlines the SDK — that is what keeps the CLI free of runtime deps (ADR-066).
    dts: { neverBundle: [/^@modelcontextprotocol\//] },
  },
};

export default defineConfig([
  // CLI binary — needs the shebang so it can be executed directly.
  // No dts: the library types come from the index entry below (PLA-985).
  {
    ...shared,
    entry: { cli: "src/cli.ts" },
    banner: { js: "#!/usr/bin/env node" },
    // The build script rimrafs dist once before tsdown starts, so neither config
    // cleans (a clean here would race the other config's write into the same outDir).
    clean: false,
    dts: false,
  },
  // Library entrypoint (imported by hosts, e.g. mcp-handler) — NO shebang.
  {
    ...shared,
    entry: { index: "src/index.ts" },
    clean: false,
    // PLA-985: ship .d.ts in the published tarball.
    // sourcemap:false — tsup emitted no .d.ts.map, and shipping one would add files
    // to the published tarballs that consumers never had.
    dts: { sourcemap: false },
  },
]);
