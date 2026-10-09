import { memberCampYears } from "@playa-os/db/schema";
import { PgDialect, type SelectedFields } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ select: vi.fn(), conditions: [] as unknown[], joins: [] as unknown[] }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: mocks.select } }));

import { listAdminBikeInterest } from "./bike-interest-admin";

const profile = {
  name: "Ada",
  email: "ada@test",
  firstName: "Ada",
  lastName: "L",
  phone: "1",
  emergencyContactName: "E",
  emergencyContactPhone: "2",
  dietaryRestrictions: ["vegan"],
  tshirtSize: "M",
  onboardingPasswordDone: true,
};
const row = {
  userId: "user-a",
  wantsBikeRental: null,
  bikeTypePreference: "legacy-type",
  arrivalDate: "2027-08-20",
  attendanceResponse: null,
  transportMode: "bus",
  shelterWizardDone: false,
  profiles: profile,
};
function queue(rows: unknown[]) {
  mocks.select.mockImplementationOnce(() => {
    const chain = {
      from: () => chain,
      leftJoin: (_t: unknown, condition: unknown) => {
        mocks.joins.push(condition);
        return chain;
      },
      innerJoin: (_t: unknown, condition: unknown) => {
        mocks.joins.push(condition);
        return chain;
      },
      where: (condition: unknown) => {
        mocks.conditions.push(condition);
        return Promise.resolve(rows);
      },
    };
    return chain;
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.conditions.length = 0;
  mocks.joins.length = 0;
});
it("preserves full readiness fields and counts every signable required document", async () => {
  queue([row]);
  queue([{ userId: "user-a" }]);
  queue([
    { id: "html", content: "<p>Required</p>", filePath: null, externalUrl: null },
    { id: "file", content: null, filePath: "file.pdf", externalUrl: null },
    { id: "broken", content: "  ", filePath: null, externalUrl: null },
  ]);
  queue([{ userId: "user-a", documentId: "html" }]);
  const result = await listAdminBikeInterest("org-a", 2027);
  expect(result).toEqual([{ ...row, hasConfirmedShelter: true, hasUnsignedDocuments: true }]);
  const dialect = new PgDialect();
  for (const condition of mocks.conditions) {
    const query = dialect.sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]);
    expect(query.params).toContain("org-a");
  }
  for (const condition of mocks.joins) {
    const query = dialect.sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]);
    expect(query.params).toContain("org-a");
  }
});
it("ignores broken documents and treats duplicate signatures as one signature", async () => {
  queue([row, { ...row, userId: "user-b", profiles: null }]);
  queue([]);
  queue([
    { id: "valid", content: null, filePath: null, externalUrl: "https://doc.test" },
    { id: "broken", content: null, filePath: null, externalUrl: null },
  ]);
  queue([
    { userId: "user-a", documentId: "valid" },
    { userId: "user-a", documentId: "valid" },
  ]);
  expect(await listAdminBikeInterest("org-a", 2027)).toEqual([
    { ...row, hasConfirmedShelter: false, hasUnsignedDocuments: false },
    { ...row, userId: "user-b", profiles: null, hasConfirmedShelter: false, hasUnsignedDocuments: true },
  ]);
});
it("has no document gate when no renderable required document exists", async () => {
  queue([row]);
  queue([]);
  queue([{ id: "broken", content: { sections: [] }, filePath: null, externalUrl: null }]);
  expect(await listAdminBikeInterest("org-a", 2027)).toEqual([
    { ...row, hasConfirmedShelter: false, hasUnsignedDocuments: false },
  ]);
  expect(mocks.select).toHaveBeenCalledTimes(3);
});
it("fails visibly rather than silently treating query errors as ready", async () => {
  mocks.select.mockImplementation(() => {
    throw new Error("database unavailable");
  });
  await expect(listAdminBikeInterest("org-a", 2027)).rejects.toThrow("database unavailable");
});
it("preserves the gate for section-backed required documents", async () => {
  queue([row]);
  queue([]);
  queue([
    {
      id: "sections",
      content: { title: "Agreement", sections: [{ id: "s1", heading: "Rules", body: "Agree" }] },
      filePath: null,
      externalUrl: null,
    },
  ]);
  queue([]);
  expect(await listAdminBikeInterest("org-a", 2027)).toEqual([
    { ...row, hasConfirmedShelter: false, hasUnsignedDocuments: true },
  ]);
  const dialect = new PgDialect();
  const compiled = mocks.conditions.map((condition) =>
    dialect.sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]),
  );
  expect(compiled[0].params).toContain(2027);
  expect(compiled[0].params).toContain("not_attending");
  expect(compiled[0].sql).toContain("is null");
  expect(compiled[1].params).toContain("confirmed");
  expect(compiled[2].params).toContain(2027);
  expect(compiled[2].params).toContain(true);
  expect(compiled[2].params).toContain("required");
  expect(compiled[3].params).toContain("sections");
});

it("compiles a tenant-bound inner profile join so malformed cross-org camp-year rows cannot expose foreign profile IDs", async () => {
  const database = drizzle.mock();
  let compiled: { sql: string; params: unknown[] } | undefined;
  mocks.select.mockImplementationOnce((selection: SelectedFields) => {
    const query = database.select(selection).from(memberCampYears);
    const chain = {
      from: () => chain,
      leftJoin: (
        table: typeof import("@playa-os/db/schema").profiles,
        condition: Parameters<typeof query.leftJoin>[1],
      ) => {
        query.leftJoin(table, condition);
        return chain;
      },
      innerJoin: (
        table: typeof import("@playa-os/db/schema").profiles,
        condition: Parameters<typeof query.innerJoin>[1],
      ) => {
        query.innerJoin(table, condition);
        return chain;
      },
      where: (condition: Parameters<typeof query.where>[0]) => {
        compiled = query.where(condition).toSQL();
        return Promise.resolve([]);
      },
    };
    return chain;
  });
  queue([]);
  queue([]);
  expect(await listAdminBikeInterest("org-a", 2027)).toEqual([]);
  expect(compiled?.sql).toMatch(
    /inner join "profiles" on \("profiles"\."id" = "member_camp_years"\."user_id" and "profiles"\."org_id" = \$\d+\)/,
  );
  expect(compiled?.sql).not.toContain('left join "profiles"');
  expect(compiled?.params.filter((param) => param === "org-a")).toHaveLength(2);
});
