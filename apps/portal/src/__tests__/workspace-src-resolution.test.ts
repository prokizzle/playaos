import * as dbSchemaViaPackage from "@playa-os/db/schema";
import * as sharedViaPackage from "@playa-os/shared";
import { describe, expect, it } from "vitest";

import * as dbSchemaSource from "../../../../packages/db/src/schema/schema";
import * as sharedSource from "../../../../packages/shared/src/index";

/**
 * This package's vitest config resolves workspace imports to their TypeScript source, not to the
 * package's last `dist` build (playa-0i3qp.11.51). scripts/test-rls.sh runs these suites through
 * `pnpm --filter <pkg> exec vitest`, which loads this config, and a stale `dist` once made an RLS
 * run test pre-merge code. If the import through the package name were served from `dist`, it
 * would be a different module instance from the source file, and these checks fail.
 */
describe("workspace imports resolve to src (playa-0i3qp.11.51)", () => {
  it("@playa-os/db/schema is the source module", () => {
    expect(dbSchemaViaPackage).toBe(dbSchemaSource);
  });

  it("@playa-os/shared is the source module", () => {
    expect(sharedViaPackage).toBe(sharedSource);
  });
});
