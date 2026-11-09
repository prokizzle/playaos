import { defineConfig } from "tsdown";

/** portal-data modules the MCP tools need on every install, bundled despite the rule below. */
const PORTAL_DATA_BUNDLED = [
  "applications/event-write-lock",
  "org/event-scope",
  "org/event-writable",
  "queries/active-year",
  "payments/event-dues-status",
  // The checked document and shelter creates (playa-0i3qp.11.2.43) and the two lock helpers they
  // call. Without them the npm CLI's create tools fail to resolve their lazy import.
  "documents/create-checked",
  "shelters/create-checked",
  "shelters/profile-lock",
  "participation/org-lock",
]
  // Escaped so each entry matches as a literal module path inside the regexes below.
  .map((path) => path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|");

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
  // The leaf modules in PORTAL_DATA_BUNDLED are the exception to the exception: the
  // event-scope resolver, active camp year and event dues status (ADR-132) back
  // playaos_get_org and every event-scoped read/write tool, and the archived-event write
  // check (org/event-writable, ADR-128/132) backs playaos_update_application, and the checked
  // creates back playaos_create_document and playaos_create_shelter, so the npm stdio CLI must
  // carry them. They import @playa-os/db, drizzle-orm and zod, plus (for
  // org/event-writable, the shelter create and org-lock) the pure error classes in
  // @playa-os/portal-infra/errors/errors (never the barrel, which pulls in the logger),
  // which pull in nothing beyond @playa-os/db. All of these are bundled. The bundled error
  // classes are a separate copy from the host's, so tool-helpers matches read-only errors by
  // code, never instanceof.
  deps: {
    neverBundle: [new RegExp(`^@playa-os/portal-data(?!/(?:${PORTAL_DATA_BUNDLED})$)(/|$)`)],
    // Bundle everything else — the negative lookahead lets the neverBundle rule above
    // win for the external portal-data modules, where a bare /.*/ would override it.
    alwaysBundle: [new RegExp(`^(?!@playa-os/portal-data(?!/(?:${PORTAL_DATA_BUNDLED})$)(/|$)).*`)],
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
