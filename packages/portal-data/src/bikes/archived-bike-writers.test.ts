import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.40, playa-0i3qp.11.2.49: an archived event's bike rentals are read-only (ADR-132).
 * Each writer checks the rental's event inside its own transaction, before it writes.
 *
 * Every function in the bike writer modules, the portal bike actions and the annual reserve writers
 * that issues an insert, update or delete is either guarded (the named check comes before its first
 * write) or exempt with a reason. The portal actions are scanned so that a direct rental write there
 * fails here: checkout and reserve are thin adapters over `bikes/writers.ts`.
 */

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const WRITE = /\.(insert|update|delete)\(/;

const W = "packages/portal-data/src/bikes/writers.ts";
const OPS = "packages/portal-data/src/members/admin-bikes.ts";
const ADMIN = "apps/portal/src/app/admin/bikes/actions.ts";
const MEMBER = "apps/portal/src/app/member/bikes/actions.ts";
const SCANNED = [
  W,
  OPS,
  ADMIN,
  MEMBER,
  "packages/portal-data/src/bikes/cancel-rental.ts",
  "packages/portal-data/src/bikes/bike-status.ts",
  "packages/portal-data/src/members/bikes.ts",
  "apps/portal/src/app/api/member/bikes/route.ts",
];

/** `file:function` → the archived-event check that must come before the function's first write. */
const GUARDED: Record<string, string> = {
  [`${W}:reserveEventBike`]: "assertEventWritable(",
  [`${W}:checkoutBikeRental`]: "assertEventWritable(",
  [`${W}:assignEventBike`]: "assertEventWritable(",
  "packages/portal-data/src/bikes/cancel-rental.ts:cancelMemberBikeRental": "assertEventWritable(",
};

/** Writers with no check of their own, and why that is safe. */
const EXEMPT: Record<string, string> = {
  [`${OPS}:runAdminBikeOperation`]:
    "branch-level, pinned below: checkout delegates to checkoutBikeRental; rental_status checks the event; mark_paid and return are reconciliation; add and bike_status write org-level inventory",
  [`${ADMIN}:returnBike`]: "reconciliation: returns and deposit refunds happen after the event (playa-0i3qp.11.2.32)",
  [`${ADMIN}:addBikeToInventory`]: "bike inventory is org-level stock, with no event",
  [`${ADMIN}:updateBikeStatus`]: "bike inventory is org-level stock, with no event",
  "packages/portal-data/src/bikes/bike-status.ts:setBikeInventoryStatus":
    "bike inventory is org-level stock, with no event; shared by updateBikeStatus and v1 bike_status (playa-0i3qp.11.40)",
  "packages/portal-data/src/bikes/bike-status.ts:settleBikeReturn":
    "the bike half of a return, reconciliation: called by returnBike and v1 return inside their transaction (#2392)",
  "packages/portal-data/src/members/bikes.ts:reserveMemberFleetBike":
    "annual only: no event_id; a year migrated to an event is playa-0i3qp.11.39",
  "apps/portal/src/app/api/member/bikes/route.ts:POST":
    "annual only: no event_id; a year migrated to an event is playa-0i3qp.11.39",
};

interface Fn {
  key: string;
  body: string;
}

/** Top-level functions of a file, each body ending where the next top-level declaration starts. */
function functions(file: string): Fn[] {
  const text = readFileSync(join(REPO_ROOT, file), "utf8");
  const starts = [...text.matchAll(/^(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*[(<]/gm)];
  return starts.map((match, i) => ({
    key: `${file}:${match[1]}`,
    body: text.slice(match.index, starts[i + 1]?.index ?? text.length),
  }));
}

const all = SCANNED.flatMap(functions);
const writers = all.filter((fn) => WRITE.test(fn.body));
const body = (key: string) => all.find((fn) => fn.key === key)?.body ?? "";

/** The source of one `if (input.action === "<action>")` branch in the v1 operation. */
function branch(action: string): string {
  const fn = body(`${OPS}:runAdminBikeOperation`);
  const start = fn.indexOf(`if (input.action === "${action}")`);
  if (start === -1) return "";
  const next = fn.indexOf("if (input.action ===", start + 1);
  return fn.slice(start, next === -1 ? fn.length : next);
}

describe("bike writers on archived events (playa-0i3qp.11.2.40, playa-0i3qp.11.2.49)", () => {
  it("lists every writer as guarded or exempt", () => {
    const unlisted = writers.map((fn) => fn.key).filter((key) => !(key in GUARDED) && !(key in EXEMPT));
    expect(unlisted).toEqual([]);
  });

  it("names only functions that still exist", () => {
    const keys = new Set(all.map((fn) => fn.key));
    const stale = [...Object.keys(GUARDED), ...Object.keys(EXEMPT)].filter((key) => !keys.has(key));
    expect(stale).toEqual([]);
  });

  it("keeps checkout and reserve free of direct writes in the portal", () => {
    expect(body(`${ADMIN}:checkoutBike`)).not.toMatch(WRITE);
    expect(body(`${ADMIN}:checkoutBike`)).toContain("checkoutBikeRental(");
    expect(body(`${MEMBER}:reserveBike`)).not.toMatch(WRITE);
    expect(body(`${MEMBER}:reserveBike`)).toContain("reserveEventBike(");
  });

  it("runs each guarded writer's check before its first write, on its own transaction", () => {
    for (const fn of all.filter((candidate) => candidate.key in GUARDED)) {
      const guard = fn.body.indexOf(GUARDED[fn.key]);
      const write = fn.body.search(WRITE);
      expect(guard, `${fn.key} must call ${GUARDED[fn.key]}`).toBeGreaterThan(-1);
      expect(fn.body, `${fn.key} must run in a transaction`).toContain("dbAdmin.transaction(");
      if (write !== -1) expect(write, `${fn.key} writes before ${GUARDED[fn.key]}`).toBeGreaterThan(guard);
    }
  });

  // A rental references its member (and, on checkout, the admin) through profile foreign keys, which
  // take FOR KEY SHARE at the write. A registration holds its member's profile FOR UPDATE and then
  // waits for the event, so these writers lock the org, then the profile, before the row or the event.
  // Checkout reads the renter without a lock first, so its row is the locked rental read.
  it.each([
    [`${W}:reserveEventBike`, /\.from\(bikeRentals\)/],
    [`${W}:checkoutBikeRental`, /\.from\(bikeRentals\)[^;]*\.for\("no key update"\)/],
  ])("%s locks the org, then the profile, before the rental and the event", (key, row) => {
    const fn = body(key);
    const org = fn.indexOf("lockOrgKeyShare(");
    const profile = fn.indexOf("lockShelterProfiles(");
    expect(org).toBeGreaterThan(-1);
    expect(profile).toBeGreaterThan(org);
    expect(fn.search(row)).toBeGreaterThan(profile);
    expect(fn.indexOf("assertEventWritable(")).toBeGreaterThan(profile);
  });

  it("locks the renter's profile with the admin's on checkout, before the bike", () => {
    const fn = body(`${W}:checkoutBikeRental`);
    expect(fn).toMatch(/lockShelterProfiles\(tx, orgId, \[actorId, renter\.memberId\]\.sort\(\)\)/);
    expect(fn.indexOf("assertRentalCheckoutAllowed(")).toBeLessThan(fn.indexOf(".from(bikeInventory)"));
  });

  it("checks the member's participation after the event, as the lattice orders them", () => {
    const fn = body(`${W}:reserveEventBike`);
    const event = fn.indexOf("assertEventWritable(");
    const participation = fn.indexOf("lockActiveParticipation(");
    expect(participation).toBeGreaterThan(event);
    expect(fn.indexOf(".insert(")).toBeGreaterThan(participation);
  });

  it("lowercases every id the writers lock or compare", () => {
    expect(body(`${W}:reserveEventBike`)).toMatch(/profileId\.toLowerCase\(\)/);
    expect(body(`${W}:reserveEventBike`)).toMatch(/event\.id\.toLowerCase\(\)/);
    expect(body(`${W}:checkoutBikeRental`)).toMatch(/actorId\.toLowerCase\(\)/);
  });

  it("checks the event in the v1 status change, after the org and the rental, and only there", () => {
    const fn = body(`${OPS}:runAdminBikeOperation`);
    const org = fn.indexOf("lockOrgKeyShare(");
    const rental = fn.indexOf(".from(bikeRentals)");
    expect(org).toBeGreaterThan(-1);
    expect(rental).toBeGreaterThan(org);
    const status = branch("rental_status");
    expect(status.indexOf("assertEventWritable(")).toBeGreaterThan(-1);
    expect(status.search(WRITE)).toBeGreaterThan(status.indexOf("assertEventWritable("));
    expect(branch("checkout")).toContain("checkoutBikeRental(");
    expect(branch("checkout")).not.toMatch(WRITE);
    // Reconciliation and inventory: no event check.
    for (const action of ["mark_paid", "add", "bike_status"]) {
      expect(branch(action), action).not.toContain("assertEventWritable(");
    }
  });

  it("keeps the portal return on read access, as reconciliation", () => {
    expect(body(`${ADMIN}:returnBike`)).toContain('{ access: "read" }');
  });
});
