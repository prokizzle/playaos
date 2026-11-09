import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.40: SAP writes refuse an archived event inside their own transaction (ADR-132),
 * in the lock order of context/knowledge/patterns/event-row-lock-order.md. The REST routes and
 * portal actions resolve the event in write mode first, but that is only a pre-check. These pins
 * read the source, so a refactor that drops a lock or reorders it fails here before
 * `pnpm test:rls`.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (file: string) => readFileSync(join(HERE, file), "utf8");
const sapSource = read("sap.ts");
const portalActions = read("../../../../apps/portal/src/app/admin/sap/actions.ts");

/** The body of one top-level function, up to the next top-level function. */
function body(source: string, name: string): string {
  const start = source.search(new RegExp(`\\n(export )?(async )?function ${name}\\(`));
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

describe("SAP writers (queries/sap.ts)", () => {
  it("allocation upsert: org KEY SHARE, event SHARE, then the write, all on the transaction", () => {
    const fn = body(sapSource, "updateSapAllocation");
    expectInOrder(fn, [
      "dbAdmin.transaction(",
      "lockOrgKeyShare(",
      "assertEventWritable(",
      "tx.insert(sapAllocations)",
    ]);
    expect(fn).not.toMatch(/dbAdmin\s*\.(insert|update)\(/);
  });

  it("day upsert: org KEY SHARE, day key, event SHARE, then the day row lock", () => {
    expectInOrder(body(sapSource, "upsertSapDayAllocation"), [
      "lockOrgKeyShare(",
      "lockSapDayKey(",
      "assertEventWritable(",
      '.for("update")',
      ".insert(sapDayAllocations)",
    ]);
  });

  it("assignment create: org, member profile, day key, event, participation KEY SHARE, day row, insert", () => {
    const fn = body(sapSource, "createSapAssignment");
    expectInOrder(fn, [
      "dbAdmin.transaction(",
      "input.userId.toLowerCase()",
      "lockOrgKeyShare(",
      "lockShelterProfiles(tx, orgId, [userId])",
      "if (!locked.has(userId)) throw",
      "lockSapDayKey(",
      "assertEventWritable(",
      '.for("key share")',
      "assertSapDayCapacity(",
      ".insert(sapAssignments)",
    ]);
    // The member and participant checks run under those locks, not before the transaction.
    expect(fn).not.toContain("dbAdmin.query");
  });

  it("assignment update: row lock, day key, the row's own event, then the update; no org or profile lock", () => {
    const fn = body(sapSource, "updateSapAssignment");
    expectInOrder(fn, [
      '.for("update")',
      "lockSapDayKey(",
      "assertEventWritable(tx, orgId, current.eventId",
      ".update(sapAssignments)",
    ]);
    // The update changes no foreign-key column, so it may start at the row (lock-order doc).
    expect(fn).not.toContain("lockOrgKeyShare(");
    expect(fn).not.toContain("lockShelterProfiles(");
  });

  it("assignment delete: row lock, the row's event, then the delete", () => {
    expectInOrder(body(sapSource, "deleteSapAssignment"), [
      "dbAdmin.transaction(",
      '.for("update")',
      "if (!row) throw",
      "assertEventWritable(tx, orgId, row.eventId",
      "tx.delete(sapAssignments)",
    ]);
  });

  it("day delete: day key, the row's event, then the delete", () => {
    expectInOrder(body(sapSource, "deleteSapDayAllocation"), [
      "lockSapDayKey(",
      "assertEventWritable(tx, orgId, row.eventId",
      ".delete(sapDayAllocations)",
    ]);
  });

  it("the capacity check leaves the day key to its caller, which takes it before the event SHARE", () => {
    expect(body(sapSource, "assertSapDayCapacity")).not.toContain("lockSapDayKey(");
  });
});

describe("portal deleteDayAllocation (apps/portal/src/app/admin/sap/actions.ts)", () => {
  it("takes the day key, then the event SHARE, then the row lock and the delete", () => {
    expectInOrder(body(portalActions, "deleteDayAllocation"), [
      "dbAdmin.transaction(",
      "lockSapDayKey(",
      "assertEventWritable(",
      '.for("update")',
      ".delete(sapDayAllocations)",
    ]);
  });
});
