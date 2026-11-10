import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.33 (PR3a): an archived event's applications are read-only (ADR-132), admins
 * included. Each application writer checks the application's event inside its own transaction,
 * before it writes.
 *
 * This guard lists every function in the application domain files and the portal application
 * surfaces that issues an insert, update or delete. Each one is guarded (the named check comes
 * before its first write), or exempt with a reason. A new writer fails here until it is listed.
 * The interview booking writers joined in PR3b-A (playa-0i3qp.11.2.39); the applicant create paths
 * are PR3b-B.
 */

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const WRITE = /\.(insert|update|delete)\(/;

const D = "packages/portal-data/src/applications";
const P = "apps/portal/src/app/admin/applications";
const S = "packages/portal-data/src/scheduling";
const SCANNED = [
  `${D}/transition.ts`,
  `${D}/workflow.ts`,
  `${D}/annotations.ts`,
  `${D}/messaging.ts`,
  `${D}/receive-reply.ts`,
  `${P}/interview-actions.ts`,
  `${P}/invite-actions.ts`,
  `${P}/decision-actions.ts`,
  "apps/portal/src/app/api/admin/applications/[id]/route.ts",
  `${S}/booking.ts`,
  `${S}/bookings.ts`,
  `${S}/public-booking.ts`,
  `${S}/tokens.ts`,
];

/** `file:function` → the archived-event check that must come before the function's first write. */
const GUARDED: Record<string, string> = {
  [`${D}/transition.ts:transitionApplicationForOrg`]: "assertEventWritable(",
  // Phase 1 refuses an archived event before any write and before the invitation is sent: in the
  // lock for every operation but an invite or an interviewer reassignment, and for those once they
  // know the invitation was not already delivered (an accepted, unrecorded one is only recorded).
  [`${D}/workflow.ts:runApplicationWorkflow`]:
    'eventWritable: operation.action !== "invite" && operation.action !== "assign_interviewer"',
  // External side effect; refusal is the pre-send check; the send/archive race is accepted, and no
  // tx is held across the provider call (.11.2.59). The message row written after it is the audit
  // of a delivered message.
  [`${D}/messaging.ts:sendApplicationMessageForOrg`]: "assertEventWritable(",
  [`${P}/interview-actions.ts:assignInterviewer`]: "lockApplicationProfilesForWrite(",
  [`${P}/interview-actions.ts:writeUnlessArchived`]: "assertEventWritable(",
  [`${P}/interview-actions.ts:addRedFlag`]: "writeUnlessArchived(",
  [`${P}/interview-actions.ts:addInterviewNote`]: "writeUnlessArchived(",
  [`${P}/invite-actions.ts:sendInterviewInvite`]: "lockApplicationProfilesForWrite(",
  "apps/portal/src/app/api/admin/applications/[id]/route.ts:POST": "lockApplicationProfilesForWrite(",
  // A reschedule cancels the old booking in the same tx, after the check, so a refused one keeps it.
  [`${S}/booking.ts:createInterviewBooking`]: "lockApplicationProfilesForWrite(",
  [`${S}/bookings.ts:bookInTx`]: "lockApplicationProfilesForWrite(",
  // Its audit row follows the booking, which refused an archived event.
  [`${P}/interview-actions.ts:scheduleInterviewManually`]: "createInterviewBooking(",
};

/**
 * Cancelling an interview stays allowed on an archived event: interviewer time is an org-wide
 * resource shared across events, so freeing a slot must not wait on the event that booked it.
 */
const CANCEL_EXEMPT = "a cancel frees interviewer time, an org-wide resource shared across events";

/** Writers with no check of their own, and why that is safe. */
const EXEMPT: Record<string, string> = {
  [`${D}/transition.ts:seedMemberCommitmentsFromApplication`]:
    "runs on transitionApplicationForOrg's tx, after its event check",
  [`${D}/workflow.ts:sendAndRecordInvitation`]:
    "records an invitation already delivered; runApplicationWorkflow's phase 1 refused archived events before the send, or found the operation's receipt accepted",
  [`${D}/annotations.ts:addNote`]: "runs on the caller's tx inside withWritableApplicationEvent (services/api)",
  [`${D}/annotations.ts:setTags`]: "runs on the caller's tx inside withWritableApplicationEvent (services/api)",
  [`${D}/annotations.ts:setScore`]: "runs on the caller's tx inside withWritableApplicationEvent (services/api)",
  [`${D}/receive-reply.ts:receiveApplicationReply`]: "records an inbound reply the applicant already sent",
  [`${S}/booking.ts:cancelReplacedBooking`]: "runs on createInterviewBooking's tx, after its event check",
  [`${S}/bookings.ts:cancelBookingRow`]: "runs on bookInTx's tx after its event check, or on cancelBooking's",
  [`${S}/bookings.ts:cancelBooking`]: CANCEL_EXEMPT,
  [`${S}/public-booking.ts:cancelPublicInterview`]: CANCEL_EXEMPT,
  [`${S}/bookings.ts:syncBookingToCalendar`]:
    "stores the Google event id of a booking that already committed, after its own event check",
  [`${S}/tokens.ts:createBookingToken`]:
    "runs inside withWritableApplicationEvent (services/api), or records an invitation link already delivered (getInvitationBookingUrl)",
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

function body(key: string): string {
  const fn = all.find((candidate) => candidate.key === key);
  if (!fn) throw new Error(`missing ${key}`);
  return fn.body;
}

const all = SCANNED.flatMap(functions);
const writers = all.filter((fn) => WRITE.test(fn.body));

describe("application writers on archived events (playa-0i3qp.11.2.33)", () => {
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

  it("locks the applicant's profile before the application in a transition", () => {
    // Option (b) of the PR3a lattice review: writers that hold the applicant's profile and then
    // reach the application (the member application routes, a profile delete; promote-to-active and
    // the booking writers since the review) would deadlock with a transition that took the
    // application first.
    const transition = body(`${D}/transition.ts:transitionApplicationForOrg`);
    // lockApplicationProfiles takes org, profiles, then the application row, in that order.
    const locks = transition.indexOf("lockApplicationProfiles(");
    const cas = transition.indexOf(".update(applications)");
    const event = transition.indexOf("assertEventWritable(");
    expect(locks).toBeGreaterThan(-1);
    expect(transition.slice(0, locks)).not.toMatch(/\.for\(/);
    expect(event).toBeGreaterThan(locks);
    expect(cas).toBeGreaterThan(event);
  });

  it("resolves an auto-assigned interviewer before the profile locks", () => {
    const transition = body(`${D}/transition.ts:transitionApplicationForOrg`);
    expect(transition.indexOf("selectNextInterviewer(")).toBeGreaterThan(-1);
    expect(transition.indexOf("selectNextInterviewer(")).toBeLessThan(transition.indexOf("lockApplicationProfiles("));
    const invite = body(`${P}/invite-actions.ts:sendInterviewInvite`);
    expect(invite.indexOf("selectNextInterviewer(")).toBeGreaterThan(-1);
    expect(invite.indexOf("selectNextInterviewer(")).toBeLessThan(invite.indexOf("lockApplicationProfilesForWrite("));
  });

  it("locks org, profiles, then the application in the shared helper", () => {
    const source = readFileSync(join(REPO_ROOT, `${D}/profile-write-lock.ts`), "utf8");
    const fn = source.slice(source.indexOf("export async function lockApplicationProfiles("));
    const org = fn.indexOf("lockOrgKeyShare(");
    const profiles = fn.indexOf("lockShelterProfiles(");
    const application = fn.indexOf("lockApplicationForEventWrite(");
    expect(org).toBeGreaterThan(-1);
    expect(profiles).toBeGreaterThan(org);
    expect(application).toBeGreaterThan(profiles);
  });

  it("refuses an archived event for an invite or a reassignment unless its invitation was already delivered", () => {
    const fn = body(`${D}/workflow.ts:runApplicationWorkflow`);
    const receipt = fn.indexOf("getInvitationDeliverySelection(");
    const check = fn.indexOf(
      '(operation.action === "invite" || operation.action === "assign_interviewer") &&\n        priorSelection?.status !== "accepted"',
    );
    const guard = fn.indexOf("assertEventWritable(tx, orgId, locked.eventId)");
    const plan = fn.indexOf('kind: "invite"');
    expect(receipt).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(receipt);
    expect(guard).toBeGreaterThan(check);
    expect(plan).toBeGreaterThan(guard);
  });

  it("takes no row lock on the application before its profiles in the workflow", () => {
    // Both workflow transactions read the applicant unlocked, lock the profiles, then the application.
    for (const key of [`${D}/workflow.ts:runApplicationWorkflow`, `${D}/workflow.ts:sendAndRecordInvitation`]) {
      const fn = body(key);
      const profiles = fn.search(/lockApplicationWithApplicant\(/);
      expect(profiles, `${key} must lock its profiles`).toBeGreaterThan(-1);
      expect(fn.slice(0, profiles), `${key} locks a row before its profiles`).not.toMatch(/\.for\(/);
      expect(fn, `${key} must not lock a profile after the application`).not.toMatch(/\.for\("share"\)/);
    }
  });

  it.each([
    // Promote takes the profiles FOR UPDATE itself, so later per-profile writes re-lock, not upgrade.
    ["packages/portal-data/src/members/accounts-promote-to-active.ts", /\.from\(profiles\)[^;]*?\.for\("update"\)/],
    // The booking writer takes the event check with the locks (PR3b-A); the cancel does not.
    ["packages/portal-data/src/scheduling/booking.ts", /lockApplicationProfilesForWrite\(/],
    ["packages/portal-data/src/scheduling/public-booking.ts", /lockApplicationProfiles\(/],
  ])("locks profiles before the application in %s", (file, profileLock) => {
    // PR3a review: these took the application FOR UPDATE first, the inverse of a transition (40P01).
    const source = readFileSync(join(REPO_ROOT, file), "utf8");
    const transactions = source.split("dbAdmin.transaction(").slice(1);
    const writers = transactions.filter((tx) => tx.includes(".update(profiles)"));
    expect(writers.length, `${file} has a transaction that updates a profile`).toBeGreaterThan(0);
    for (const tx of writers) {
      const lock = tx.search(profileLock);
      expect(lock, `${file} must call ${profileLock}`).toBeGreaterThan(-1);
      expect(tx.slice(0, lock), `${file} locks a row before its profiles`).not.toMatch(/\.for\(/);
    }
  });

  it("locks the profile before deleting its applications in the admin profile delete", () => {
    // deleteProfile is EXEMPT from the archived check (account-level), but it must keep the order.
    // The action delegates to `deleteOrgProfile`, which locks the profile and its referees first.
    const action = readFileSync(join(REPO_ROOT, "apps/portal/src/app/admin/members/actions.ts"), "utf8");
    const start = action.indexOf("export async function deleteProfile");
    expect(action.slice(start, action.indexOf("\nexport ", start + 1))).toContain("deleteOrgProfile(");
    const fn = readFileSync(join(REPO_ROOT, "packages/portal-data/src/members/delete-profile.ts"), "utf8");
    const lock = fn.indexOf("lockProfilesForDelete(tx");
    expect(lock).toBeGreaterThan(-1);
    expect(fn.indexOf(".delete(applications)")).toBeGreaterThan(lock);
  });
});
