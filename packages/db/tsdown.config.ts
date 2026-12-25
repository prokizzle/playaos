import { defineConfig } from "tsdown";

// One bundle per exposed subpath in package.json `exports`. Bundling inlines
// relative imports into each output, sidestepping the extensionless-import
// problem raw tsc emits (which broke Node ESM resolution in services/api).
// Workspace siblings stay external — consumers resolve them via their own dist.
export default defineConfig({
  entry: [
    "src/index.ts",
    "src/client.ts",
    "src/schema/schema.ts",
    "src/schema/auth.ts",
    "src/schema/communities.ts",
    "src/schema/organizations.ts",
    "src/schema/profiles.ts",
    "src/schema/tenancy.ts",
    "src/schema/enums.ts",
    "src/schema/shelters.ts",
    "src/schema/shifts.ts",
    "src/schema/documents.ts",
    "src/schema/applications.ts",
    "src/schema/admin-teams.ts",
    "src/schema/bikes.ts",
    "src/schema/bm-sync.ts",
    "src/schema/camp-years.ts",
    "src/schema/events.ts",
    "src/schema/event-participation.ts",
    "src/schema/checklists.ts",
    "src/schema/commitments.ts",
    "src/schema/email.ts",
    "src/schema/interviews.ts",
    "src/schema/inventory.ts",
    "src/schema/kitchen.ts",
    "src/schema/listings.ts",
    "src/schema/meetings.ts",
    "src/schema/member-tags-groups.ts",
    "src/schema/oauth-security.ts",
    "src/schema/org-content.ts",
    "src/schema/packing.ts",
    "src/schema/payments.ts",
    "src/schema/push.ts",
    "src/schema/sap.ts",
    "src/schema/scheduled-jobs.ts",
    "src/schema/tasks.ts",
    "src/schema/vendors.ts",
    "src/schema/webhooks-integrations.ts",
    "src/schema/views.ts",
    "src/schema/relations.ts",
    "src/queries/index.ts",
    "src/plans.ts",
    "src/plan-limit-nouns.ts",
    "src/plan-limit-error.ts",
    "src/plan-limits.ts",
    "src/tx.ts",
    "src/org-lock.ts",
    "src/profile-status.ts",
    "src/schemas/index.ts",
    "src/testing/legacy-annual-seed.ts",
  ],
  format: ["esm"],
  // Every package here is `type: module`, so leaving extensions unfixed yields
  // .js for ESM and .cjs for CJS — the names package.json `exports` and the
  // published tarballs already use. tsdown's default (fixedExtension = platform
  // === "node") would emit .mjs/.d.mts and break every consumer.
  fixedExtension: false,
  // One list drives both JS and declarations: tsdown applies the same
  // externalization rules to .d.ts output, replacing tsup's separate
  // `dts.entry` + `dts.resolve` duplication of the entry list above.
  // No dts: this package is private:true and every `exports.types` already points at
  // ./src/*.ts, so consumers typecheck against source and the emitted declarations
  // were never read. Skipping them removes the slowest part of the build.
  dts: false,
  tsconfig: "tsconfig.build.json",
  clean: true,
  sourcemap: true,
  target: "es2022",
  deps: { neverBundle: [/^drizzle/, /^postgres/, /^zod/, /^dotenv/, /^@playa-os\//] },
});
