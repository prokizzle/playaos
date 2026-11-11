/**
 * Which `@playa-os/portal-data` modules the MCP package bundles, and which it leaves external.
 *
 * tsdown.config.ts keeps portal-data external by default, because its domain writers pull in
 * react-email, the queue client and the email providers. The npm stdio CLI has no portal-data
 * install, so every module a CLI tool lazy-imports must be bundled. `portal-data-bundled.test.ts`
 * fails when a tool imports a module that is in neither list, and when a bundled module reaches the
 * errors barrel, the logger, email or the queue. `scripts/check-dist-imports.ts` fails the build
 * when the built output still imports a `@playa-os/*` module that is not listed as external.
 *
 * This file is plain data with erasable types only, so Node can load it directly from the script.
 */

/** Bundled into the CLI and the library, so the npm install resolves them (playa-0i3qp.11.2.51). */
export const PORTAL_DATA_BUNDLED: readonly string[] = [
  "applications/event-write-lock",
  "org/event-scope",
  "org/event-writable",
  "settings/camp-year-lifecycle-reads",
  "payments/event-dues-status",
  // The checked document and shelter creates (playa-0i3qp.11.2.43) and the two lock helpers they
  // call. Without them the npm CLI's create tools fail to resolve their lazy import.
  "documents/create-checked",
  "shelters/create-checked",
  "shelters/profile-lock",
  "participation/org-lock",
  // playaos_signup_shift, playaos_list_groups and playaos_create_group (playa-0i3qp.11.2.51).
  "shifts/signup-guards",
  "queries/member-groups-admin",
];

export interface ExternalPortalDataModule {
  /** Why the module stays out of the bundle. */
  reason: string;
  /** The only MCP source files allowed to import it, relative to packages/mcp/src. */
  importedFrom: readonly string[];
}

/** Imported by the MCP package but deliberately left external. */
export const PORTAL_DATA_EXTERNAL: Readonly<Record<string, ExternalPortalDataModule>> = {
  "applications/transition": {
    reason:
      "Reached only by playaos_approve_member, which registerCampWriteTools registers and only the hosted " +
      "MCP (services/api) calls. It sends camp email through the queue and the email providers, which must " +
      "stay out of the npm CLI on user machines. createServer never registers the camp tools " +
      "(playa-0i3qp.11.2.51).",
    importedFrom: ["tools/camp-write.ts"],
  },
};
