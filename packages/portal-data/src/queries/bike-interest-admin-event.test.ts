import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ select: vi.fn(), conditions: [] as unknown[], joins: [] as unknown[] }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: mocks.select } }));

import { listAdminBikeInterestForEvent } from "./bike-interest-admin-event";

const ORG = "org-a";
const EVENT = "event-b";
const dialect = new PgDialect();
const compile = (condition: unknown) => dialect.sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]);

const participant = {
  userId: "user-a",
  wantsBikeRental: true,
  bikeTypePreference: "ebike",
  detailsUpdatedAt: "2028-05-02T00:00:00Z",
  yearWantsBikeRental: false,
  yearBikeTypePreference: null,
  yearUpdatedAt: "2028-05-03T00:00:00Z",
  mainEventId: null,
  arrivalDate: "2028-08-24",
  attendanceResponse: "attending",
  transportMode: "car",
  shelterWizardDone: true,
  profiles: { name: "Ada", email: "ada@test" },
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

it("reads the event's own rows and binds every query to the org and the event", async () => {
  queue([participant]);
  queue([{ userId: "user-a" }]);
  queue([{ id: "doc", content: "<p>Sign</p>", filePath: null, externalUrl: null }]);
  queue([{ userId: "user-a", documentId: "doc" }]);

  const result = await listAdminBikeInterestForEvent(ORG, EVENT, 2028);

  expect(result).toEqual([
    {
      userId: "user-a",
      wantsBikeRental: true,
      bikeTypePreference: "ebike",
      arrivalDate: "2028-08-24",
      attendanceResponse: "attending",
      transportMode: "car",
      shelterWizardDone: true,
      profiles: { name: "Ada", email: "ada@test" },
      hasConfirmedShelter: true,
      hasUnsignedDocuments: false,
    },
  ]);
  const [participants, , docs, signatures] = mocks.conditions.map(compile);
  expect(participants.params).toEqual(expect.arrayContaining([ORG, EVENT, "not_attending"]));
  // The event's own documents, or the year's shared ones.
  expect(docs.params).toEqual(expect.arrayContaining([ORG, EVENT, 2028, "required"]));
  expect(docs.sql).toContain("is null");
  // A signature counts only when given for this event.
  expect(signatures.params).toEqual(expect.arrayContaining([ORG, EVENT, "doc"]));
  // The shelter join holds the shelter to this event, so another event's shelter never counts.
  expect(mocks.joins.map(compile).some((join) => join.params.includes(EVENT) && join.sql.includes("shelters"))).toBe(
    true,
  );
  for (const join of mocks.joins.map(compile)) expect(join.params).toContain(ORG);
});

it("takes a newer annual answer only for the year's main event", async () => {
  queue([participant, { ...participant, userId: "user-main", mainEventId: EVENT }]);
  queue([]);
  queue([]);

  const [other, main] = await listAdminBikeInterestForEvent(ORG, EVENT, 2028);

  expect(other).toMatchObject({ wantsBikeRental: true, bikeTypePreference: "ebike" });
  expect(main).toMatchObject({ userId: "user-main", wantsBikeRental: false, bikeTypePreference: null });
  // No required document: no signature lookup and no document gate.
  expect(mocks.select).toHaveBeenCalledTimes(3);
  expect(main.hasUnsignedDocuments).toBe(false);
});

it("flags an unsigned event document and no confirmed shelter", async () => {
  queue([participant]);
  queue([]);
  queue([{ id: "doc", content: null, filePath: "waiver.pdf", externalUrl: null }]);
  queue([]);

  const [row] = await listAdminBikeInterestForEvent(ORG, EVENT, 2028);

  expect(row).toMatchObject({ hasConfirmedShelter: false, hasUnsignedDocuments: true });
});

it("counts an anonymous embed signature as the member's, through their org's application", async () => {
  queue([participant]);
  queue([{ userId: "user-a" }]);
  queue([{ id: "doc", content: "<p>Sign</p>", filePath: null, externalUrl: null }]);
  // The embed row has no user; the query resolves its owner from the application.
  queue([{ userId: "user-a", documentId: "doc" }]);

  const [row] = await listAdminBikeInterestForEvent(ORG, EVENT, 2028);

  expect(row?.hasUnsignedDocuments).toBe(false);
  const signatureFields = mocks.select.mock.calls[3]?.[0] as { userId: unknown };
  const owner = compile(signatureFields.userId);
  expect(owner.sql).toContain("coalesce");
  expect(owner.sql).toContain('"applications"."user_id"');
  // The application join is held to the org, so another camp's application never names an owner.
  const applicationJoin = mocks.joins.map(compile).find((join) => join.sql.includes('"applications"'));
  expect(applicationJoin?.params).toContain(ORG);
  // The event filter stays: a signature for another event never counts.
  expect(compile(mocks.conditions[3]).params).toEqual(expect.arrayContaining([ORG, EVENT, "doc"]));
});
