import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.42: finance configuration writes refuse an archived event inside their own
 * transaction (ADR-132), in the lock order of context/knowledge/patterns/event-row-lock-order.md.
 * These pins read the source, so a refactor that drops a lock, reorders it, or widens a lock mode
 * fails here before it reaches `pnpm test:rls`.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (file: string) => readFileSync(join(HERE, file), "utf8");

/** The body of one top-level function, up to the next top-level function. */
function body(source: string, name: string): string {
  const start = source.search(new RegExp(`\\n(export )?async function ${name}\\(`));
  if (start < 0) throw new Error(`function ${name} not found`);
  const rest = source.slice(start + 1);
  const next = rest.slice(1).search(/\n(export )?(async )?function \w+\(/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

/** Assert each marker appears in `text`, in this order. */
function expectInOrder(text: string, markers: string[]) {
  let from = 0;
  for (const marker of markers) {
    const at = text.indexOf(marker, from);
    expect(at, `${marker} after position ${from}`).toBeGreaterThanOrEqual(0);
    from = at + marker.length;
  }
}

describe("fee tier edit (settings/admin.ts updateFeeTier)", () => {
  const fn = body(read("admin.ts"), "updateFeeTier");

  it("locks the tier FOR NO KEY UPDATE, then checks the event, then updates", () => {
    expectInOrder(fn, ['.for("no key update")', "assertEventWritable(", ".update(feeTiers)"]);
    expect(fn).not.toContain('.for("update")');
  });

  it("answers not found before the update when the lock finds no tier", () => {
    expectInOrder(fn, ["if (!tier) throw", ".update(feeTiers)"]);
  });

  it("changes no foreign-key column, so it needs no org or profile lock first", () => {
    // fee_tiers' foreign keys are org_id and event_id. An UPDATE that leaves both unchanged runs no
    // RI check, which is what lets this writer start at the tier row (shelter-first rule).
    const set = fn.slice(fn.indexOf(".set("), fn.indexOf(".where(where)", fn.indexOf(".set(")));
    expect(set).not.toMatch(/\b(orgId|eventId)\b/);
    expect(fn).not.toContain("lockOrgKeyShare(");
  });
});

describe("Givebutter widgets (settings/givebutter-widgets-admin.ts)", () => {
  const source = read("givebutter-widgets-admin.ts");

  it("upserts after the org KEY SHARE and the event check", () => {
    expectInOrder(body(source, "upsertWidget"), ["lockOrgKeyShare(", "assertEventWritable(", ".insert("]);
  });

  it("deletes and toggles after the widget NO KEY UPDATE lock and its event check", () => {
    const fn = body(source, "changeWidget");
    expectInOrder(fn, ['.for("no key update")', "if (!widget) throw", "assertEventWritable(", ".delete("]);
    expectInOrder(fn, ['.for("no key update")', "assertEventWritable(", ".update("]);
  });

  it("never takes a widget FOR UPDATE: no table references givebutter_widgets", () => {
    expect(source).not.toContain('.for("update")');
  });
});

describe("Givebutter tier mapping (settings/givebutter-catalog-admin.ts)", () => {
  it("takes the org KEY SHARE, then the campaign lock, then the tier's event, before the mapping insert", () => {
    const fn = body(read("givebutter-catalog-admin.ts"), "updateAdminGivebutterCatalog");
    const tx = fn.slice(fn.indexOf("dbAdmin.transaction("));
    expectInOrder(tx, [
      "lockOrgKeyShare(",
      "pg_advisory_xact_lock",
      "assertEventWritable(",
      ".insert(givebutterTierMappings)",
    ]);
  });
});

describe("manual dues create (dues/admin.ts createDuesRecord, playa-0i3qp.11.2.46)", () => {
  const fn = body(read("../dues/admin.ts"), "createDuesRecord");

  it("locks org, profile, collection KEY SHARE, then the collection's event, before the insert", () => {
    expectInOrder(fn, [
      "client.transaction(",
      "lockOrgKeyShare(",
      "lockShelterProfiles(",
      '.for("key share")',
      "collectionInScope(",
      "assertEventWritable(tx, orgId, collection.eventId)",
      ".insert(payments)",
    ]);
  });

  it("takes the collection FOR KEY SHARE only, as its foreign key does, so concurrent creates do not serialize", () => {
    expect(fn).not.toMatch(/\.for\("(update|no key update|share)"\)/);
  });
});

describe("dues update (dues/admin.ts updateDuesRecord, playa-0i3qp.11.2.47)", () => {
  const fn = body(read("../dues/admin.ts"), "updateDuesRecord");
  const check = body(read("../dues/admin.ts"), "assertBilledEventsWritable");

  it("locks the payment NO KEY UPDATE, then checks billed events, before the update", () => {
    expectInOrder(fn, [
      "client.transaction(",
      '.for("no key update")',
      "duesPatch(",
      "assertBilledEventsWritable(tx, orgId, existing)",
      ".update(payments)",
    ]);
  });

  it("takes the collection KEY SHARE, then every event of the collection and the lines in one call", () => {
    expectInOrder(check, ['.for("key share")', ".from(duesPayments)", "assertEventsWritable(tx, orgId, eventIds)"]);
  });
});
