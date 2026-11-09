import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.33: an archived event's shelters are read-only (ADR-132). Each shelter
 * writer has to check the row's event inside its own transaction, before it writes.
 *
 * This guard lists every function in the shelter domain files and the portal shelter surfaces
 * that issues an insert, update or delete. Each one is either guarded, which means the named
 * check comes before its first write, or exempt with a reason. A new writer fails here until it
 * is added to one of the two lists.
 */

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const WRITE = /\.(insert|update|delete)\(/;

const SCANNED = [
  "packages/portal-data/src/shelters/membership.ts",
  "packages/portal-data/src/shelters/social.ts",
  "packages/portal-data/src/shelters/payer-requests.ts",
  "packages/portal-data/src/shelters/owner.ts",
  "packages/portal-data/src/shelters/admin-operations.ts",
  "apps/portal/src/app/member/shelter/actions.ts",
  "apps/portal/src/app/api/member/shelter/route.ts",
  "apps/portal/src/app/member/onboarding/actions.ts",
  "apps/portal/src/app/admin/shelters/actions.ts",
];

const M = "packages/portal-data/src/shelters";
/** `file:function` → the archived-event check that must come before the function's first write. */
const GUARDED: Record<string, string> = {
  [`${M}/membership.ts:joinShelter`]: "assertEventWritable(",
  [`${M}/membership.ts:inviteToShelter`]: "assertEventWritable(",
  [`${M}/membership.ts:leaveShelter`]: "assertEventWritable(",
  [`${M}/membership.ts:respondToInvite`]: "assertEventWritable(",
  [`${M}/social.ts:requestShelterJoin`]: "assertEventWritable(",
  [`${M}/social.ts:releaseUnsentJoinRequest`]: "assertEventWritable(",
  [`${M}/social.ts:decideShelterJoin`]: "assertEventWritable(",
  [`${M}/payer-requests.ts:resolvePayerRequests`]: "assertEventWritable(",
  // Both also run an eligibility query, after the event lock (pinned below).
  [`${M}/payer-requests.ts:requestEventPayerShelter`]: "assertEventWritable(",
  [`${M}/owner.ts:createOwnedShelter`]: "assertEventWritable(",
  // ownShelter runs assertEventWritable after the ownership check (pinned below).
  [`${M}/owner.ts:updateOwnedShelter`]: "ownShelter(",
  [`${M}/owner.ts:deleteOwnedShelter`]: "ownShelter(",
  "apps/portal/src/app/member/shelter/actions.ts:createShelter": "assertEventWritable(",
  "apps/portal/src/app/member/shelter/actions.ts:updateShelter": "assertEventWritable(",
  "apps/portal/src/app/member/shelter/actions.ts:deleteShelter": "assertEventWritable(",
  // createShelterChecked holds the event FOR SHARE before its hooks, which run the eligibility query.
  "apps/portal/src/app/api/member/shelter/route.ts:POST": "createShelterChecked(",
  "apps/portal/src/app/api/member/shelter/route.ts:PATCH": "assertEventWritable(",
  "apps/portal/src/app/api/member/shelter/route.ts:DELETE": "assertEventWritable(",
  "apps/portal/src/app/member/onboarding/actions.ts:createShelterAndMarkWizardDone": "assertEventWritable(",
  "apps/portal/src/app/member/onboarding/actions.ts:createRvShelterAndMarkWizardDone": "assertEventWritable(",
  // Admin writers (PR3 of .11.2.33). `requireOperationsScope` refuses an archived event before the
  // write; these checks close the race with an archive that commits after it.
  [`${M}/admin-operations.ts:applyAdminShelterOperation`]: "assertEventWritable(",
  "apps/portal/src/app/admin/shelters/actions.ts:approveShelterAssignment": "lockShelterForWrite(",
  "apps/portal/src/app/admin/shelters/actions.ts:removeShelterAssignment": "lockShelterForWrite(",
  "apps/portal/src/app/admin/shelters/actions.ts:adminAssignToShelter": "lockShelterForWrite(",
  "apps/portal/src/app/admin/shelters/actions.ts:updateShelterPlacement": "lockShelterForWrite(",
  "apps/portal/src/app/admin/shelters/actions.ts:clearShelterPlacement": "lockShelterForWrite(",
  "apps/portal/src/app/admin/shelters/actions.ts:updateShelter": "assertEventWritable(",
  "apps/portal/src/app/admin/shelters/actions.ts:adminDeleteShelter": "lockShelterForWrite(",
};

/** Writers with no check of their own, and why that is safe. */
const EXEMPT: Record<string, string> = {
  [`${M}/payer-requests.ts:requestPayerShelter`]:
    "writes annual rows only; an event request goes to requestEventPayerShelter",
  [`${M}/owner.ts:assignShelterAddon`]: "runs on its caller's tx, after that caller's shelter check",
  // Onboarding writers that touch no shelter row: they update the member's profile, and any event
  // details go through updateMemberCampParticipationDetails, which checks the event itself.
  "apps/portal/src/app/member/onboarding/actions.ts:updateRequiredFields":
    "profile only; event details via the guarded updateMemberCampParticipationDetails",
  "apps/portal/src/app/member/onboarding/actions.ts:updateQuestionnaire":
    "profile only; event details via the guarded updateMemberCampParticipationDetails",
  "apps/portal/src/app/member/onboarding/actions.ts:setPasswordAndMarkDone": "profile only, no event row",
  "apps/portal/src/app/member/onboarding/actions.ts:skipPasswordGate": "profile only, no event row",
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

describe("shelter writers on archived events (playa-0i3qp.11.2.33)", () => {
  it("lists every writer as guarded or exempt", () => {
    const unlisted = writers.map((fn) => fn.key).filter((key) => !(key in GUARDED) && !(key in EXEMPT));
    expect(unlisted).toEqual([]);
  });

  it("names only functions that still exist", () => {
    const keys = new Set(all.map((fn) => fn.key));
    const stale = [...Object.keys(GUARDED), ...Object.keys(EXEMPT)].filter((key) => !keys.has(key));
    expect(stale).toEqual([]);
  });

  it("runs each guarded writer's check before its first write", () => {
    for (const fn of all.filter((candidate) => candidate.key in GUARDED)) {
      const guard = fn.body.indexOf(GUARDED[fn.key]);
      const write = fn.body.search(WRITE);
      expect(guard, `${fn.key} must call ${GUARDED[fn.key]}`).toBeGreaterThan(-1);
      if (write !== -1) expect(write, `${fn.key} writes before ${GUARDED[fn.key]}`).toBeGreaterThan(guard);
    }
  });

  it("keeps the owner helper's archived check after its ownership check", () => {
    const helper = all.find((fn) => fn.key === `${M}/owner.ts:ownShelter`)?.body ?? "";
    const ownership = helper.indexOf('"forbidden"');
    const guard = helper.indexOf("assertEventWritable(tx, actor.orgId, shelter.eventId)");
    expect(ownership).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(ownership);
  });

  // The eligibility join locks participation rows FOR SHARE starting from event_participations, so
  // without the event already locked it takes a participation before the event. A registration
  // takes the event before the participation, and the two deadlock (event-row-lock-order.md).
  // Rows that reference a profile (shelters, assignments, payer requests, add-on fees) take that
  // profile FOR KEY SHARE through their foreign keys, at the insert. A registration holds its
  // member's profile FOR UPDATE and then waits for the event, so a writer holding the event or the
  // shelter by then could deadlock with it. Each such writer locks the org, then its profiles in id
  // order, before the shelter or the event (event-row-lock-order.md).
  it("locks the org, then every referenced profile, before the shelter or the event", () => {
    const REFERENCES_PROFILE =
      /\.insert\((shelters|shelterAssignments|shelterPayerRequests|feeAssignments)\)|\b(assignShelterAddon|applyUserFeeAssignment)\(/;
    const PROFILE_LOCK = /\blockShelterProfiles\(|\.from\(profiles\)[^;]*?\.for\("(update|no key update)"\)/;
    // lockShelterForWrite (admin/shelters/actions.ts) locks the shelter, then the event.
    const SHELTER_OR_EVENT =
      /\bassertEventWritable\(|\bownShelter\(|\blockShelterForWrite\(|\.from\(shelters\)[^;]*?\.for\(/;
    // A writer whose rows are written inside createShelterChecked's hooks takes its locks there:
    // create-checked.test.ts pins the org, then the owner's profile, then the event.
    const referencing = all.filter(
      (fn) => fn.key in GUARDED && GUARDED[fn.key] !== "createShelterChecked(" && REFERENCES_PROFILE.test(fn.body),
    );
    expect(referencing.length).toBeGreaterThan(0);
    for (const fn of referencing) {
      const org = fn.body.indexOf("lockOrgKeyShare(");
      const profile = fn.body.search(PROFILE_LOCK);
      const first = fn.body.search(SHELTER_OR_EVENT);
      expect(org, `${fn.key} must take the org first`).toBeGreaterThan(-1);
      expect(profile, `${fn.key} must lock its profiles`).toBeGreaterThan(org);
      expect(first, `${fn.key} locks the shelter or event before its profiles`).toBeGreaterThan(profile);
    }
  });

  it("keeps the admin shelter helper's event check after its shelter lock", () => {
    const helper = all.find((fn) => fn.key === "apps/portal/src/app/admin/shelters/actions.ts:lockShelterForWrite");
    const body = helper?.body ?? "";
    const shelterLock = body.search(/\.from\(shelters\)[^;]*?\.for\(mode\)/);
    const guard = body.indexOf("assertEventWritable(tx, orgId, locked.eventId)");
    expect(shelterLock).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(shelterLock);
  });

  // lockShelterForWrite starts at the shelter, with no profile lock. That is safe only while the
  // writer references no profile through a foreign key: an UPDATE that leaves its foreign-key
  // columns unchanged runs no foreign-key check, and a DELETE never locks the row it references.
  // An insert, or setting a profile column, takes that profile FOR KEY SHARE after the shelter, so
  // such a writer has to lock the org and its profiles first (as adminAssignToShelter does).
  // Caveat: Postgres skips the unchanged-key check only for a row that this transaction did not
  // insert itself. Updating a row inserted earlier in the same transaction re-runs the check.
  it("keeps shelter-first admin writers off every profile foreign key", () => {
    const PROFILE_FK_SET = /\.set\(\{[^}]*\b(userId|ownerUserId|rvDuesPayerUserId)\b/;
    const shelterFirst = all.filter(
      (fn) => GUARDED[fn.key] === "lockShelterForWrite(" && !fn.body.includes("lockShelterProfiles("),
    );
    expect(shelterFirst.length).toBeGreaterThan(0);
    for (const fn of shelterFirst) {
      expect(fn.body, `${fn.key} inserts after a shelter-first lock`).not.toMatch(/\.insert\(/);
      expect(fn.body, `${fn.key} sets a profile column after a shelter-first lock`).not.toMatch(PROFILE_FK_SET);
    }
  });

  // FOR UPDATE on the shelter also blocks the FOR KEY SHARE that assignment and fee inserts take on
  // it, so admin writers lock it FOR NO KEY UPDATE. Only a delete, or a change to shelters.id,
  // needs FOR UPDATE.
  it("locks the shelter FOR UPDATE only to delete it", () => {
    const file = "apps/portal/src/app/admin/shelters/actions.ts";
    const helper = all.find((fn) => fn.key === `${file}:lockShelterForWrite`)?.body ?? "";
    expect(helper).toMatch(/mode: "no key update" \| "update" = "no key update"/);
    const forUpdate = all
      .filter((fn) => fn.key.startsWith(`${file}:`) && /lockShelterForWrite\([^)]*"update"\)/.test(fn.body))
      .map((fn) => fn.key);
    expect(forUpdate).toEqual([`${file}:adminDeleteShelter`]);
  });

  // The /api/v1/shelters writes that call @playa-os/db directly (playa-0i3qp.11.2.34 B2). Each runs
  // org, then any referenced profile, then its row FOR NO KEY UPDATE, then the event, then the write.
  describe("REST shelter writes (shelters/api-writes.ts)", () => {
    const API = functions(`${M}/api-writes.ts`);
    const DB = functions("packages/db/src/queries/shelters.ts");
    const body = (fns: Fn[], name: string) => fns.find((fn) => fn.key.endsWith(`:${name}`))?.body ?? "";

    it.each([
      ["updateShelterFields", "lockShelterInScope(", "updateShelterById("],
      ["assignMemberToShelterChecked", "lockShelterInScope(", "assignMemberToShelter("],
      ["updateMemberShelterStatusChecked", "lockMemberAssignmentInScope(", "updateMemberShelterStatus("],
    ])("%s locks the org, its row, then the event, before the write on the same tx", (name, rowLock, write) => {
      const fn = body(API, name);
      const org = fn.indexOf("lockOrgKeyShare(tx, orgId)");
      const row = fn.indexOf(rowLock);
      const event = fn.indexOf("assertEventWritable(tx, orgId,");
      const written = fn.indexOf(write);
      expect(org, `${name} must take the org first`).toBeGreaterThan(-1);
      expect(row).toBeGreaterThan(org);
      expect(event).toBeGreaterThan(row);
      expect(written).toBeGreaterThan(event);
      expect(fn.slice(written), `${name} must write on its tx`).toMatch(/^\w+\([^)]*\btx\)/);
    });

    it("locks the member's profile before the shelter for an assignment insert", () => {
      const fn = body(API, "assignMemberToShelterChecked");
      const profile = fn.indexOf("lockShelterProfiles(tx, orgId, [memberId])");
      expect(profile).toBeGreaterThan(fn.indexOf("lockOrgKeyShare("));
      expect(fn.indexOf("lockShelterInScope(")).toBeGreaterThan(profile);
    });

    // updateShelterFields and updateMemberShelterStatusChecked start at the row, with no profile
    // lock. That is safe only while their writes set no profile foreign key.
    it("keeps the row-first writes off every profile foreign key", () => {
      for (const name of ["updateShelterFields", "updateMemberShelterStatusChecked"]) {
        expect(body(API, name)).not.toMatch(/lockShelterProfiles\(/);
      }
      for (const name of ["updateShelterById", "updateMemberShelterStatus"]) {
        const fn = body(DB, name);
        expect(fn, `${name} inserts`).not.toMatch(/\.insert\(/);
        expect(fn, `${name} sets a profile column`).not.toMatch(
          /\bupdates\.(userId|ownerUserId|rvDuesPayerUserId)\b|\.set\(\{[^}]*\b(userId|ownerUserId|rvDuesPayerUserId)\b/,
        );
      }
    });

    it("locks the shelter and the assignment FOR NO KEY UPDATE, never FOR UPDATE", () => {
      for (const name of ["lockShelterInScope", "lockMemberAssignmentInScope"]) {
        expect(body(DB, name)).toMatch(/\.for\("no key update"\)/);
        expect(body(DB, name)).not.toMatch(/\.for\("update"\)/);
      }
    });
  });

  it("takes the event lock before every eligibility query", () => {
    const ELIGIBILITY = /\b(hasEventShelterEligibility|eligibleEventShelterProfileIds)\(/;
    for (const fn of all.filter((candidate) => ELIGIBILITY.test(candidate.body))) {
      const eligibility = fn.body.search(ELIGIBILITY);
      const lock = Math.max(
        fn.body.indexOf("assertEventWritable("),
        fn.body.indexOf("ownShelter("),
        fn.body.indexOf("lockShelterForWrite("),
        fn.body.indexOf("createShelterChecked("),
      );
      expect(lock, `${fn.key} must lock the event before its eligibility query`).toBeGreaterThan(-1);
      expect(eligibility, `${fn.key} queries eligibility before locking the event`).toBeGreaterThan(lock);
    }
  });
});
