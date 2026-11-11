import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tx: vi.fn(),
  year: vi.fn(),
  type: vi.fn(),
  rental: vi.fn(),
  doc: vi.fn(),
  sig: vi.fn(),
  select: vi.fn(),
  values: vi.fn(),
  where: vi.fn(),
  legacy: vi.fn(),
  orgLock: vi.fn(),
  memberLock: vi.fn(),
  activeType: vi.fn(),
  eventWaiver: vi.fn(),
  reserveEvent: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: mocks.tx, query: { bikeTypes: { findFirst: mocks.activeType } } },
}));
vi.mock("../bikes/waiver-scope", () => ({ loadBikeWaiverStatus: mocks.eventWaiver }));
vi.mock("../bikes/writers", () => ({ reserveEventBike: mocks.reserveEvent }));
vi.mock("../participation/org-lock", () => ({ lockOrgShare: mocks.orgLock }));

import { reserveMemberFleetBike, YEAR_MOVED_TO_EVENT } from "./bikes";

const input = { orgId: "org", profileId: "profile", bikeTypeId: "type", year: 2028 };
const tx = {
  query: {
    campYears: { findFirst: mocks.year },
    bikeTypes: { findFirst: mocks.type },
    bikeRentals: { findFirst: mocks.rental },
    documents: { findFirst: mocks.doc },
    documentSignatures: { findFirst: mocks.sig },
  },
  select: mocks.select,
  insert: () => ({ values: mocks.values }),
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.tx.mockImplementation((fn) => fn(tx));
  mocks.year.mockResolvedValue({ year: 2028 });
  mocks.type.mockResolvedValue({ id: "type", depositAmount: "100.00" });
  mocks.doc.mockResolvedValue({ id: "waiver" });
  mocks.sig.mockResolvedValue({ id: "signature" });
  mocks.select.mockReturnValue({ from: () => ({ where: mocks.where }) });
  mocks.orgLock.mockResolvedValue(undefined);
  mocks.memberLock.mockResolvedValue([{ id: "profile" }]);
  mocks.where.mockReturnValue({ for: mocks.memberLock, limit: mocks.legacy });
  mocks.legacy.mockResolvedValue([]);
  mocks.values.mockReturnValue({ returning: () => Promise.resolve([{ id: "rental", status: "pending_payment" }]) });
});
it("uses tenant/year signature and deposit while serializing member reservations", async () => {
  expect(await reserveMemberFleetBike(input)).toEqual({
    id: "rental",
    status: "pending_payment",
    depositAmount: 100,
    waiverSigned: true,
  });
  expect(mocks.values).toHaveBeenCalledWith(
    expect.objectContaining({
      orgId: "org",
      memberId: "profile",
      typeId: "type",
      year: 2028,
      status: "pending_payment",
      depositAmount: "100.00",
      waiverDocumentId: "waiver",
    }),
  );
  const dialect = new PgDialect();
  expect(dialect.sqlToQuery(mocks.where.mock.calls[0][0]).params).toEqual(["profile", "org"]);
  // The org, on the reservation's tx, before the member's profile FOR UPDATE and the legacy read.
  expect(mocks.orgLock).toHaveBeenCalledWith(tx, "org");
  expect(mocks.memberLock).toHaveBeenCalledWith("update");
  expect(mocks.orgLock.mock.invocationCallOrder[0]).toBeLessThan(mocks.memberLock.mock.invocationCallOrder[0]);
  expect(mocks.memberLock.mock.invocationCallOrder[0]).toBeLessThan(mocks.legacy.mock.invocationCallOrder[0]);
  expect(dialect.sqlToQuery(mocks.doc.mock.calls[0][0].where).params).toEqual(["org", 2028, "bike_waiver", true]);
  expect(dialect.sqlToQuery(mocks.sig.mock.calls[0][0].where).params).toEqual(["org", "waiver", "profile"]);
});
it("queues unsigned member without pretending waiver is signed", async () => {
  mocks.sig.mockResolvedValue(undefined);
  await reserveMemberFleetBike(input);
  expect(mocks.values).toHaveBeenCalledWith(
    expect.objectContaining({ status: "pending_waiver", waiverSignedAt: null, waiverDocumentId: null }),
  );
});
it("rejects active duplicate before writing", async () => {
  mocks.rental.mockResolvedValue({ id: "existing" });
  await expect(reserveMemberFleetBike(input)).rejects.toThrow("active bike reservation");
  expect(mocks.values).not.toHaveBeenCalled();
});
it("rejects missing or inactive foreign bike type", async () => {
  mocks.type.mockResolvedValue(undefined);
  await expect(reserveMemberFleetBike(input)).rejects.toThrow("Bike type not found");
  expect(mocks.values).not.toHaveBeenCalled();
});
it("fails when the caller's year has no camp year row instead of using server clock", async () => {
  mocks.year.mockResolvedValue(undefined);
  await expect(reserveMemberFleetBike(input)).rejects.toThrow("Camp year not found");
  expect(mocks.values).not.toHaveBeenCalled();
});
it("refuses an annual reservation for a year that has become an event, writing nothing", async () => {
  mocks.legacy.mockResolvedValue([{ eventId: "event" }]);
  await expect(reserveMemberFleetBike(input)).rejects.toMatchObject({
    code: "validation",
    message: YEAR_MOVED_TO_EVENT,
  });
  expect(mocks.values).not.toHaveBeenCalled();
  // The legacy lookup is keyed to the tenant and the resolved year. Find it by its predicate, not its call position.
  const dialect = new PgDialect();
  const legacyLookups = mocks.where.mock.calls
    .map(([predicate]) => dialect.sqlToQuery(predicate))
    .filter((query) => query.sql.includes('"legacy_camp_year_details"."source_year"'));
  expect(legacyLookups).toHaveLength(1);
  expect(legacyLookups[0].params).toEqual(["org", 2028]);
});

it("reserves in an event through the portal's event writer, with the event's waiver", async () => {
  const scope = { kind: "event", event: { id: "event" }, year: 2027 };
  mocks.activeType.mockResolvedValue({ id: "type" });
  mocks.eventWaiver.mockResolvedValue({ documentId: "event-waiver", signed: false });
  mocks.reserveEvent.mockResolvedValue({ id: "rental", status: "pending_waiver", depositAmount: "75.00" });

  expect(await reserveMemberFleetBike({ ...input, year: 2027, eventId: "event" })).toEqual({
    id: "rental",
    status: "pending_waiver",
    depositAmount: 75,
    waiverSigned: false,
  });
  expect(mocks.eventWaiver).toHaveBeenCalledWith("org", "profile", scope);
  expect(mocks.reserveEvent).toHaveBeenCalledWith("org", scope, "profile", "type", {
    documentId: "event-waiver",
    signed: false,
  });
  // The annual writer and its legacy-year guard never run on the event path.
  expect(mocks.tx).not.toHaveBeenCalled();
});
it("refuses an inactive or foreign bike type before the event writer", async () => {
  mocks.activeType.mockResolvedValue(undefined);
  await expect(reserveMemberFleetBike({ ...input, year: 2027, eventId: "event" })).rejects.toThrow(
    "Bike type not found",
  );
  expect(mocks.reserveEvent).not.toHaveBeenCalled();
});
