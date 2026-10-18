import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const { execute, getActiveYear } = vi.hoisted(() => ({ execute: vi.fn(), getActiveYear: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { execute } }));
vi.mock("../queries/active-year", () => ({ getActiveYear }));

import { fetchAllMemberReadiness } from "./bulk";

beforeEach(() => {
  execute.mockReset().mockResolvedValue([]);
  getActiveYear.mockReset().mockResolvedValue({ year: 2026 });
});

it("bulk waiver readiness excludes signatures on unpublished waivers in the same camp year", async () => {
  await fetchAllMemberReadiness("org-1");
  const { sql, params } = new PgDialect().sqlToQuery(execute.mock.calls[0][0]);
  const waiverExists = sql.slice(sql.indexOf("EXISTS ("), sql.indexOf("AS has_signed_waiver"));
  expect(waiverExists).toContain("doc.published_at IS NOT NULL");
  expect(waiverExists).toContain("doc.is_active = true");
  expect(waiverExists).toContain("dsig.org_id =");
  expect(waiverExists).toContain("doc.org_id =");
  expect(waiverExists).toContain("doc.year =");
  expect(params).toEqual(expect.arrayContaining(["org-1", 2026]));
});
