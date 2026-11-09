import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.43: the REST and MCP document and shelter creates refuse an archived event inside
 * the insert's transaction (ADR-132), in the lock order of
 * context/knowledge/patterns/event-row-lock-order.md. These pins read the source, so a refactor that
 * drops a lock, reorders one, or sends a caller back to the bare db insert fails here before it
 * reaches `pnpm test:rls`.
 */

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const read = (path: string) => readFileSync(join(REPO_ROOT, path), "utf8");

/** Assert each marker appears in `text`, in this order. */
function expectInOrder(text: string, markers: string[]) {
  let from = 0;
  for (const marker of markers) {
    const at = text.indexOf(marker, from);
    expect(at, `${marker} after position ${from}`).toBeGreaterThanOrEqual(0);
    from = at + marker.length;
  }
}

describe("document create (documents/create-checked.ts)", () => {
  it("takes the org, then the event, then inserts on the transaction", () => {
    const source = read("packages/portal-data/src/documents/create-checked.ts");
    expectInOrder(source, [
      "dbAdmin.transaction(",
      "lockOrgKeyShare(tx",
      "assertEventWritable(tx",
      "createDocument(input, tx)",
    ]);
  });
});

describe("shelter create (shelters/create-checked.ts)", () => {
  const source = read("packages/portal-data/src/shelters/create-checked.ts");

  it("takes the org, the owner profile, then the event, then inserts on the transaction", () => {
    // The insert's owner foreign key takes the profile FOR KEY SHARE. Reached after the event, it
    // could deadlock with a registration holding the profile and waiting for the event (40P01).
    expectInOrder(source, [
      "dbAdmin.transaction(",
      "lockOrgKeyShare(tx",
      "lockShelterProfiles(tx",
      "assertEventWritable(tx",
      "createShelter(orgId, row, tx)",
    ]);
  });

  it("answers not found for a missing owner before the event check", () => {
    expectInOrder(source, ["if (!locked.has(ownerUserId)) throw", "assertEventWritable("]);
  });

  it("locks and checks a lowercased owner id, so a mixed-case UUID finds its own lock", () => {
    expectInOrder(source, [
      "const ownerUserId = data.ownerUserId.toLowerCase()",
      "lockShelterProfiles(tx, orgId, [ownerUserId])",
    ]);
  });

  it("checks a year-only create's resolved event even when the row it stores is annual", () => {
    expect(source).toContain("assertEventWritable(tx, orgId, data.eventId ?? check.writableEventId ?? null)");
  });
});

describe("REST and MCP callers", () => {
  const callers = [
    ["services/api/src/routes/v1/documents.ts", "createDocumentChecked(", /\bcreateDocument\(/],
    ["services/api/src/routes/v1/shelters.ts", "createShelterChecked(", /\bcreateShelter\(/],
    ["packages/mcp/src/tools/write.ts", "createDocumentChecked(", /\bcreateDocument\(/],
    ["packages/mcp/src/tools/write.ts", "createShelterChecked(", /\bcreateShelter\(/],
  ] as const;

  it.each(callers)("%s calls %s, never the bare db insert", (path, checked, bare) => {
    const source = read(path);
    expect(source).toContain(checked);
    expect(source).not.toMatch(bare);
  });
});
