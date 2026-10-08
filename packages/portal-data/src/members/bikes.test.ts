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
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: mocks.tx } }));

import { reserveMemberFleetBike } from "./bikes";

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
  mocks.where.mockReturnValue({ for: () => Promise.resolve([{ id: "profile" }]) });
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
it("fails without a camp year instead of using server clock", async () => {
  mocks.year.mockResolvedValue(undefined);
  await expect(reserveMemberFleetBike({ ...input, year: undefined })).rejects.toThrow("Camp year not found");
  expect(mocks.values).not.toHaveBeenCalled();
});
