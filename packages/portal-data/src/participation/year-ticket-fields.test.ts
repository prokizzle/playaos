import { InvalidMemberError } from "@playa-os/db";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { calls, selects, lockOrgKeyShare, writeParticipation } = vi.hoisted(() => {
  const calls: string[] = [];
  return {
    calls,
    /** One queued result per `tx.select()`, in call order: the profile check, then the annual row. */
    selects: [] as unknown[][],
    lockOrgKeyShare: vi.fn(async () => {
      calls.push("lockOrgKeyShare");
    }),
    writeParticipation: vi.fn(async () => {
      calls.push("writeParticipation");
    }),
  };
});

function fakeTx() {
  return {
    select: () => {
      const rows = selects.shift() ?? [];
      const chain = {
        from: () => chain,
        where: () => chain,
        for: (mode: string) => {
          calls.push(`select for ${mode}`);
          return Promise.resolve(rows);
        },
        limit: () => {
          calls.push("select annual row");
          return Promise.resolve(rows);
        },
      };
      return chain;
    },
  };
}

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: (run: (tx: unknown) => Promise<unknown>) => run(fakeTx()) },
}));
vi.mock("./org-lock", () => ({ lockOrgKeyShare }));
vi.mock("./write", () => ({ writeParticipation }));

import { writeYearTicketFields } from "./year-ticket-fields";

const ORG = "11111111-1111-4111-8111-111111111111";
const MEMBER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ROW = { orgId: ORG, userId: MEMBER, year: 2027, ticketStatus: "have_ticket" };

describe("writeYearTicketFields", () => {
  beforeEach(() => {
    calls.length = 0;
    selects.length = 0;
    lockOrgKeyShare.mockClear();
    writeParticipation.mockClear();
  });

  it("locks the org, then the profile, then writes in year scope without creating, and returns the annual row", async () => {
    selects.push([{ id: MEMBER }], [ROW]);

    const row = await writeYearTicketFields(ORG, MEMBER, 2027, { ticketStatus: "have_ticket" });

    expect(row).toEqual(ROW);
    expect(calls).toEqual(["lockOrgKeyShare", "select for update", "writeParticipation", "select annual row"]);
    expect(writeParticipation).toHaveBeenCalledWith(
      expect.anything(),
      { orgId: ORG, profileId: MEMBER, scope: { year: 2027 } },
      { ticketStatus: "have_ticket" },
      { create: false },
    );
  });

  it("rejects a member outside the org before writing", async () => {
    selects.push([]);

    await expect(writeYearTicketFields(ORG, MEMBER, 2027, { vehiclePassStatus: "have_pass" })).rejects.toBeInstanceOf(
      InvalidMemberError,
    );
    expect(writeParticipation).not.toHaveBeenCalled();
  });

  it("fails loudly when the write leaves no annual row", async () => {
    selects.push([{ id: MEMBER }], []);

    await expect(writeYearTicketFields(ORG, MEMBER, 2027, {})).rejects.toThrow("Camp-year write returned no row");
  });
});
