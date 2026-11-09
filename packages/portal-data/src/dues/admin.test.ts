import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  order: [] as string[],
  org: vi.fn(),
  profiles: vi.fn(),
  writable: vi.fn(),
}));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: m.org }));
vi.mock("../shelters/profile-lock", () => ({ lockShelterProfiles: m.profiles }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: m.writable }));

import { createDuesRecord } from "./admin";

type Collection = { eventId: string | null; campYear: number | null };

/** A client whose transaction records the collection lock and the insert in `m.order`. */
function client(collection: Collection | undefined) {
  const insertValues = vi.fn();
  const tx = {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () => ({
            for: (mode: string) => {
              m.order.push(`collection:${mode}`);
              return Promise.resolve(collection ? [collection] : []);
            },
          }),
        }),
      }),
    }),
    insert: () => ({
      values: (values: unknown) => {
        m.order.push("insert");
        insertValues(values);
        return { returning: () => Promise.resolve([{ id: "pay-1" }]) };
      },
    }),
  };
  const transaction = vi.fn((fn: (t: typeof tx) => unknown) => fn(tx));
  return { db: { transaction } as unknown as Parameters<typeof createDuesRecord>[0], insertValues };
}

const input = { userId: "user-1", amount: 100, duesCollectionId: "col-1" };

beforeEach(() => {
  m.order.length = 0;
  m.org.mockReset().mockImplementation(async () => m.order.push("org"));
  m.profiles.mockReset().mockImplementation(async (_tx, _org, ids: string[]) => {
    m.order.push(`profiles:${ids.join(",")}`);
    return new Set(ids);
  });
  m.writable.mockReset().mockImplementation(async (_tx, _org, eventId: string | null) => {
    m.order.push(`event:${eventId}`);
  });
});

describe("createDuesRecord (playa-0i3qp.11.2.46, ADR-132)", () => {
  it("locks org, profile, collection, then the collection's event, before the insert", async () => {
    const { db, insertValues } = client({ eventId: "ev-1", campYear: null });

    expect(await createDuesRecord(db, "org-1", input)).toEqual({ ok: true, paymentId: "pay-1" });

    expect(m.order).toEqual(["org", "profiles:user-1", "collection:key share", "event:ev-1", "insert"]);
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        userId: "user-1",
        paymentStatus: "pending",
        duesCollectionId: "col-1",
      }),
    );
  });

  it("refuses a collection of an archived event and inserts nothing", async () => {
    const { db, insertValues } = client({ eventId: "ev-1", campYear: null });
    m.writable.mockRejectedValueOnce(new EventReadOnlyError("ev-1"));

    await expect(createDuesRecord(db, "org-1", input)).rejects.toMatchObject({
      code: "EVENT_READ_ONLY",
      extra: { eventId: "ev-1" },
    });
    expect(insertValues).not.toHaveBeenCalled();
  });

  it("checks an annual collection's null event, which is always writable", async () => {
    const { db } = client({ eventId: null, campYear: 2030 });

    expect(await createDuesRecord(db, "org-1", input, { year: 2030 })).toEqual({ ok: true, paymentId: "pay-1" });
    expect(m.writable).toHaveBeenCalledWith(expect.anything(), "org-1", null);
  });

  it("takes no collection or event lock for a record without a collection", async () => {
    const { db } = client(undefined);

    expect(await createDuesRecord(db, "org-1", { userId: "user-1", amount: 50 })).toEqual({
      ok: true,
      paymentId: "pay-1",
    });
    expect(m.order).toEqual(["org", "profiles:user-1", "insert"]);
    expect(m.writable).not.toHaveBeenCalled();
  });

  it("reports a member outside the organization and inserts nothing", async () => {
    const { db, insertValues } = client({ eventId: "ev-1", campYear: null });
    m.profiles.mockResolvedValueOnce(new Set());

    expect(await createDuesRecord(db, "org-1", input)).toEqual({ ok: false, reason: "member_not_found" });
    expect(insertValues).not.toHaveBeenCalled();
  });

  it("reports a collection outside the organization as not found", async () => {
    const { db, insertValues } = client(undefined);

    expect(await createDuesRecord(db, "org-1", input, { year: 2030 })).toEqual({
      ok: false,
      reason: "collection_not_found",
    });
    expect(insertValues).not.toHaveBeenCalled();
  });

  it.each([
    [
      "an event scope, on another event's collection",
      { year: 2030, eventId: "ev-1" },
      { eventId: "ev-2", campYear: 2030 },
    ],
    ["an event scope, on an annual collection", { year: 2030, eventId: "ev-1" }, { eventId: null, campYear: 2030 }],
    ["an annual scope, on another year's collection", { year: 2030 }, { eventId: null, campYear: 2029 }],
    ["an annual scope, on an event's collection", { year: 2030 }, { eventId: "ev-1", campYear: 2030 }],
  ])("refuses %s before the event check", async (_label, scope, collection) => {
    const { db, insertValues } = client(collection);

    expect(await createDuesRecord(db, "org-1", input, scope)).toEqual({ ok: false, reason: "out_of_scope" });
    expect(m.writable).not.toHaveBeenCalled();
    expect(insertValues).not.toHaveBeenCalled();
  });

  it("accepts any collection of the organization when no scope is sent", async () => {
    const { db } = client({ eventId: "ev-1", campYear: 2030 });

    expect(await createDuesRecord(db, "org-1", input)).toEqual({ ok: true, paymentId: "pay-1" });
  });

  it("validates the amount before opening a transaction", async () => {
    const { db } = client(undefined);

    await expect(createDuesRecord(db, "org-1", { userId: "user-1", amount: -1 })).rejects.toThrow();
    expect((db as unknown as { transaction: ReturnType<typeof vi.fn> }).transaction).not.toHaveBeenCalled();
  });
});
