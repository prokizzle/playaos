/** Own checklist writes lock in lattice order and refuse an archived event (ADR-132, playa-0i3qp.11.3.6). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  log: [] as string[],
  item: [] as { eventId: string | null }[],
  profile: [] as { id: string }[],
  participation: [] as { id: string }[],
  writable: vi.fn(),
  upsert: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

/** A tx whose reads log in call order, so the tests can pin the lock order. */
const tx = {
  select: () => ({
    from: (table: unknown) => ({
      where: () => ({
        for: (mode: string) => {
          const isProfile = table === profiles;
          m.log.push(`${isProfile ? "profile" : "item"} for ${mode}`);
          return Promise.resolve(isProfile ? m.profile : m.item);
        },
        limit: () => {
          m.log.push("participation");
          return Promise.resolve(m.participation);
        },
      }),
    }),
  }),
};

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: (fn: (t: unknown) => Promise<unknown>) => fn(tx) },
}));
vi.mock("@playa-os/db", () => ({
  upsertOnboardingProgress: (...a: unknown[]) => {
    m.log.push("write");
    return m.upsert(...a);
  },
  createMemberCustomChecklistItem: (...a: unknown[]) => {
    m.log.push("write");
    return m.create(...a);
  },
  updateMemberCustomChecklistItem: (...a: unknown[]) => {
    m.log.push("write");
    return m.update(...a);
  },
  deleteMemberCustomChecklistItem: (...a: unknown[]) => {
    m.log.push("write");
    return m.remove(...a);
  },
}));
vi.mock("../participation/org-lock", () => ({
  lockOrgKeyShare: async () => {
    m.log.push("org key share");
  },
}));
vi.mock("../org/event-writable", () => ({
  assertEventWritable: async (...a: unknown[]) => {
    m.log.push("event share");
    return m.writable(...a);
  },
}));

import { profiles } from "@playa-os/db/schema";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors";

const writes = await import("./member-checklist-writes");

const actor = { orgId: "org-1", profileId: "member-1" };
const EVENT = { eventId: "event-a" };

beforeEach(() => {
  m.log.length = 0;
  m.item = [{ eventId: "event-a" }];
  m.profile = [{ id: "member-1" }];
  m.participation = [{ id: "part-1" }];
  for (const fn of [m.writable, m.upsert, m.create, m.update, m.remove]) fn.mockReset();
  m.upsert.mockResolvedValue({ ok: true, value: { id: "p" } });
  m.create.mockResolvedValue({ id: "c" });
  m.update.mockResolvedValue({ id: "c" });
  m.remove.mockResolvedValue({ id: "c" });
});

describe("progress and create (no existing row)", () => {
  it.each([
    ["progress", () => writes.setOwnOnboardingProgress(actor, { itemId: "i", completed: true, scope: EVENT })],
    ["create", () => writes.createOwnCustomChecklistItem(actor, { categoryId: "c", name: "n", scope: EVENT })],
  ])("%s locks org, then the profile, then the event, then checks participation, then writes", async (_name, run) => {
    await run();
    expect(m.log).toEqual(["org key share", "profile for key share", "event share", "participation", "write"]);
    expect(m.writable).toHaveBeenCalledWith(tx, "org-1", "event-a");
  });

  it("writes the event scope through to the row", async () => {
    await writes.setOwnOnboardingProgress(actor, { itemId: "i", completed: true, scope: EVENT });
    expect(m.upsert).toHaveBeenCalledWith(
      { orgId: "org-1", userId: "member-1", itemId: "i", completed: true, eventId: "event-a" },
      tx,
    );
  });

  it("refuses an archived event before the participation check or the write", async () => {
    m.writable.mockRejectedValue(new EventReadOnlyError("event-a"));
    await expect(
      writes.createOwnCustomChecklistItem(actor, { categoryId: "c", name: "n", scope: EVENT }),
    ).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(m.log).toEqual(["org key share", "profile for key share", "event share"]);
  });

  it("refuses a member with no participation in the event", async () => {
    m.participation = [];
    await expect(
      writes.setOwnOnboardingProgress(actor, { itemId: "i", completed: true, scope: EVENT }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it("takes no event lock on the annual path", async () => {
    await writes.createOwnCustomChecklistItem(actor, { categoryId: "c", name: "n", scope: { year: 2026 } });
    expect(m.log).toEqual(["org key share", "profile for key share", "write"]);
    expect(m.create).toHaveBeenCalledWith(
      { orgId: "org-1", userId: "member-1", categoryId: "c", name: "n", year: 2026 },
      tx,
    );
  });
});

describe("profile lock", () => {
  it.each([
    ["progress", () => writes.setOwnOnboardingProgress(actor, { itemId: "i", completed: true, scope: EVENT })],
    ["create", () => writes.createOwnCustomChecklistItem(actor, { categoryId: "c", name: "n", scope: EVENT })],
    ["update", () => writes.updateOwnCustomChecklistItem(actor, { itemId: "i", completed: true })],
    ["delete", () => writes.deleteOwnCustomChecklistItem(actor, { itemId: "i" })],
  ])("%s refuses a profile outside the org before locking anything else", async (_name, run) => {
    m.profile = [];
    await expect(run()).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(m.log).toEqual(["org key share", "profile for key share"]);
  });
});

describe("custom item update and delete (existing row)", () => {
  it.each([
    ["update", () => writes.updateOwnCustomChecklistItem(actor, { itemId: "i", completed: true })],
    ["delete", () => writes.deleteOwnCustomChecklistItem(actor, { itemId: "i" })],
  ])("%s locks org, then the profile, then the item, then its event, then checks participation", async (_name, run) => {
    await run();
    expect(m.log).toEqual([
      "org key share",
      "profile for key share",
      "item for update",
      "event share",
      "participation",
      "write",
    ]);
    expect(m.writable).toHaveBeenCalledWith(tx, "org-1", "event-a");
  });

  it("refuses an item of an archived event (403 EVENT_READ_ONLY)", async () => {
    m.writable.mockRejectedValue(new EventReadOnlyError("event-a"));
    await expect(writes.deleteOwnCustomChecklistItem(actor, { itemId: "i" })).rejects.toBeInstanceOf(
      EventReadOnlyError,
    );
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("returns null for an item that is not the member's, writing nothing", async () => {
    m.item = [];
    expect(await writes.updateOwnCustomChecklistItem(actor, { itemId: "i", completed: true })).toBeNull();
    expect(m.log).toEqual(["org key share", "profile for key share", "item for update"]);
  });

  it("takes no event lock for an annual item", async () => {
    m.item = [{ eventId: null }];
    await writes.updateOwnCustomChecklistItem(actor, { itemId: "i", completed: false });
    expect(m.log).toEqual(["org key share", "profile for key share", "item for update", "write"]);
  });
});
