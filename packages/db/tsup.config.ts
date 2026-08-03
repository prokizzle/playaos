import { defineConfig } from "tsup";

// One bundle per exposed subpath in package.json `exports`. tsup's default
// bundling inlines relative imports into each output, sidestepping the
// extensionless-import problem raw tsc emits (which broke Node ESM resolution
// in services/api). Workspace siblings stay external — consumers resolve them
// via their own dist.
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
    "src/schema/views.ts",
    "src/schema/relations.ts",
    "src/queries/index.ts",
    "src/plans.ts",
    "src/plan-limit-nouns.ts",
    "src/plan-limit-error.ts",
    "src/plan-limits.ts",
    "src/schemas/index.ts",
  ],
  format: ["esm"],
  dts: {
    resolve: true,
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
      "src/schema/views.ts",
      "src/schema/relations.ts",
      "src/queries/index.ts",
      "src/plans.ts",
      "src/plan-limit-nouns.ts",
      "src/plan-limit-error.ts",
      "src/plan-limits.ts",
      "src/schemas/index.ts",
    ],
  },
  tsconfig: "tsconfig.build.json",
  clean: true,
  sourcemap: true,
  target: "es2022",
  external: [/^drizzle/, /^postgres/, /^zod/, /^dotenv/, /^@playa-os\//],
});
