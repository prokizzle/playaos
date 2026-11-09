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
  "apps/portal/src/app/member/shelter/actions.ts",
  "apps/portal/src/app/api/member/shelter/route.ts",
  "apps/portal/src/app/member/onboarding/actions.ts",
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
  "apps/portal/src/app/api/member/shelter/route.ts:PATCH": "assertEventWritable(",
  "apps/portal/src/app/api/member/shelter/route.ts:DELETE": "assertEventWritable(",
  "apps/portal/src/app/member/onboarding/actions.ts:createShelterAndMarkWizardDone": "assertEventWritable(",
  "apps/portal/src/app/member/onboarding/actions.ts:createRvShelterAndMarkWizardDone": "assertEventWritable(",
};

/** Writers with no check of their own, and why that is safe. */
const EXEMPT: Record<string, string> = {
  [`${M}/payer-requests.ts:requestPayerShelter`]:
    "writes annual rows only; an event request goes to requestEventPayerShelter",
  [`${M}/owner.ts:assignShelterAddon`]: "runs on its caller's tx, after that caller's shelter check",
  "apps/portal/src/app/api/member/shelter/route.ts:POST": "creates annual rows only (event_id null)",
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
    const SHELTER_OR_EVENT = /\bassertEventWritable\(|\bownShelter\(|\.from\(shelters\)[^;]*?\.for\(/;
    const referencing = all.filter((fn) => fn.key in GUARDED && REFERENCES_PROFILE.test(fn.body));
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

  it("takes the event lock before every eligibility query", () => {
    const ELIGIBILITY = /\b(hasEventShelterEligibility|eligibleEventShelterProfileIds)\(/;
    for (const fn of all.filter((candidate) => ELIGIBILITY.test(candidate.body))) {
      const eligibility = fn.body.search(ELIGIBILITY);
      const lock = Math.max(fn.body.indexOf("assertEventWritable("), fn.body.indexOf("ownShelter("));
      expect(lock, `${fn.key} must lock the event before its eligibility query`).toBeGreaterThan(-1);
      expect(eligibility, `${fn.key} queries eligibility before locking the event`).toBeGreaterThan(lock);
    }
  });
});
