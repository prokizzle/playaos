import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

import { lockEditProfiles } from "./profile-edit-locks";

const dialect = new PgDialect();
const ORG = "00000000-0000-4000-8000-000000000000";
const LOW = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HIGH = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

/** A transaction that records each locked profile id and mode, in order. */
function recordingTx(existing: string[]) {
  const locked: string[] = [];
  const tx = {
    select: vi.fn(() => {
      let id = "";
      const chain = {
        from: () => chain,
        where: (where: unknown) => {
          id = String(dialect.sqlToQuery(where as never).params[1]);
          return chain;
        },
        for: async (mode: string) => {
          locked.push(`${id} ${mode}`);
          return existing.includes(id) ? [{ id }] : [];
        },
      };
      return chain;
    }),
  };
  return { tx: tx as never, locked };
}

describe("lockEditProfiles", () => {
  it("locks the profile and its referrer in ascending id order", async () => {
    const { tx, locked } = recordingTx([LOW, HIGH]);
    await expect(lockEditProfiles(tx, ORG, HIGH, LOW)).resolves.toBe(true);
    expect(locked).toEqual([`${LOW} key share`, `${HIGH} update`]);
  });

  it("orders mixed-case ids by value, as Postgres compares uuids (#2366 review)", async () => {
    // Raw string order puts "BBBB…" before "aaaa…"; an edit of B (referrer a) and one of a
    // (referrer "BBBB…") would then lock in opposite orders and could deadlock.
    const a = recordingTx([LOW, HIGH]);
    const b = recordingTx([LOW, HIGH]);
    await lockEditProfiles(a.tx, ORG, LOW, HIGH.toUpperCase());
    await lockEditProfiles(b.tx, ORG, HIGH, LOW);
    expect(a.locked.map((entry) => entry.split(" ")[0])).toEqual([LOW, HIGH]);
    expect(b.locked.map((entry) => entry.split(" ")[0])).toEqual([LOW, HIGH]);
  });

  it("does not lock a referrer that is the profile itself, whatever its case", async () => {
    const { tx, locked } = recordingTx([LOW]);
    await expect(lockEditProfiles(tx, ORG, LOW, LOW.toUpperCase())).resolves.toBe(true);
    expect(locked).toEqual([`${LOW} update`]);
  });

  it("reports a profile missing from the org", async () => {
    const { tx } = recordingTx([HIGH]);
    await expect(lockEditProfiles(tx, ORG, LOW, HIGH)).resolves.toBe(false);
  });
});
