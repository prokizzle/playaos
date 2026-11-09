import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.40: an archived event's kitchen and shopping rows are read-only (ADR-132). Each
 * writer checks the row's event inside its own transaction, before it writes.
 *
 * Every function in the writer modules and the portal kitchen and shopping actions that issues an
 * insert, update or delete is either guarded (the named check comes before its first write) or
 * exempt with a reason. The portal actions are scanned so that a direct write there fails here: they
 * are thin adapters over the portal-data writers.
 */

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const WRITE = /\.(insert|update|delete)\(/;

const K = "packages/portal-data/src/kitchen/writers.ts";
const S = "packages/portal-data/src/shopping/writers.ts";
const SCANNED = [K, S, "apps/portal/src/app/admin/kitchen/actions.ts", "apps/portal/src/app/admin/shopping/actions.ts"];

/** `file:function` → the archived-event check that must come before the function's first write. */
const GUARDED: Record<string, string> = {
  [`${K}:createMenuItem`]: "assertEventWritable(",
  [`${K}:updateMenuItem`]: "assertEventWritable(",
  [`${K}:deactivateMenuItem`]: "assertEventWritable(",
  [`${K}:addIngredient`]: "assertEventWritable(",
  [`${K}:removeIngredient`]: "assertEventWritable(",
  [`${K}:saveDailyNotes`]: "assertEventWritable(",
  [`${S}:addShoppingItem`]: "assertEventWritable(",
  [`${S}:updateShoppingItem`]: "assertEventWritable(",
  [`${S}:toggleShoppingItem`]: "assertEventWritable(",
  [`${S}:deleteShoppingItem`]: "assertEventWritable(",
  // Writes through linkToInventory, after the check.
  [`${S}:convertShoppingItemInScope`]: "assertEventWritable(",
};

/** Writers with no check of their own, and why that is safe. */
const EXEMPT: Record<string, string> = {
  [`${S}:linkToInventory`]:
    "runs on its caller's tx: after convertShoppingItemInScope's event check, or for the reconciliation path",
  [`${S}:defaultLocation`]: "inventory locations are org-level stock, with no event",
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

describe("kitchen and shopping writers on archived events (playa-0i3qp.11.2.40)", () => {
  it("lists every writer as guarded or exempt", () => {
    const unlisted = writers.map((fn) => fn.key).filter((key) => !(key in GUARDED) && !(key in EXEMPT));
    expect(unlisted).toEqual([]);
  });

  it("names only functions that still exist", () => {
    const keys = new Set(all.map((fn) => fn.key));
    const stale = [...Object.keys(GUARDED), ...Object.keys(EXEMPT)].filter((key) => !keys.has(key));
    expect(stale).toEqual([]);
  });

  it("keeps the portal actions free of direct writes", () => {
    const direct = writers.map((fn) => fn.key).filter((key) => key.startsWith("apps/"));
    expect(direct).toEqual([]);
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

  // A row that references a profile (created_by, assignee_id) takes that profile FOR KEY SHARE at the
  // write. A registration holds its member's profile FOR UPDATE and then waits for the event, so these
  // writers lock the org, then the profile, before any row or event (event-row-lock-order.md).
  it.each([
    [`${K}:createMenuItem`, "lockOrgAndActor("],
    [`${K}:saveDailyNotes`, "lockOrgAndActor("],
    [`${S}:updateShoppingItem`, "lockShelterProfiles("],
  ])("%s locks the profile before the row and the event", (key, profileLock) => {
    const fn = body(key);
    const profile = fn.indexOf(profileLock);
    const event = fn.indexOf("assertEventWritable(");
    expect(profile).toBeGreaterThan(-1);
    expect(event).toBeGreaterThan(profile);
    const row = fn.search(/lockShoppingItem\(|\.from\(kitchenDailyNotes\)/);
    if (row !== -1) expect(row).toBeGreaterThan(profile);
  });

  it("takes the org before the actor's profile", () => {
    const fn = body(`${K}:lockOrgAndActor`);
    expect(fn.indexOf("lockOrgKeyShare(")).toBeGreaterThan(-1);
    expect(fn.indexOf("lockShelterProfiles(")).toBeGreaterThan(fn.indexOf("lockOrgKeyShare("));
  });

  it("checks the assignee's participation after the event, as the lattice orders them", () => {
    const fn = body(`${S}:updateShoppingItem`);
    const row = fn.indexOf("lockShoppingItem(");
    const event = fn.indexOf("assertEventWritable(");
    const participation = fn.indexOf("lockActiveParticipation(");
    expect(fn.indexOf("lockOrgKeyShare(")).toBeLessThan(row);
    expect(event).toBeGreaterThan(row);
    expect(participation).toBeGreaterThan(event);
    expect(fn.indexOf(".update(")).toBeGreaterThan(participation);
  });

  it("holds the assignee's participation FOR SHARE, so an attendance answer in flight blocks it", () => {
    // KEY SHARE does not conflict with the NO KEY UPDATE setMemberEventAttendance takes.
    const helper = readFileSync(
      join(REPO_ROOT, "packages/portal-data/src/participation/active-participation-lock.ts"),
      "utf8",
    );
    expect(helper).toMatch(/\.for\("share"\)/);
  });

  it("locks a row FOR UPDATE only to delete it", () => {
    // FOR UPDATE would block the FOR KEY SHARE an ingredient insert takes on its menu item.
    expect(body(`${K}:lockMenuItem`)).toMatch(/\.for\("no key update"\)/);
    expect(body(`${S}:lockShoppingItem`)).toMatch(/mode: "no key update" \| "update" = "no key update"/);
    const forUpdate = all.filter((fn) => /\.for\("update"|lockShoppingItem\([^;]*"update"\)/.test(fn.body));
    expect(forUpdate.map((fn) => fn.key).sort()).toEqual([`${K}:removeIngredient`, `${S}:deleteShoppingItem`]);
  });

  it("keeps the inventory-page conversion exempt, and only for purchased, unlinked rows", () => {
    const fn = body(`${S}:convertPurchasedShoppingItem`);
    expect(fn).not.toContain("assertEventWritable(");
    expect(fn).toContain('eq(shoppingItems.status, "completed")');
    expect(fn).toContain("isNull(shoppingItems.inventoryItemId)");
  });
});
