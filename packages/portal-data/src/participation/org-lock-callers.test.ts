import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.33 — every writer that reaches an annual or participation insert takes the org
 * row before the member's profile (context/knowledge/patterns/event-row-lock-order.md).
 *
 * Those inserts take the org FOR KEY SHARE through their `org_id` foreign key, late. A writer that
 * already holds the profile when it gets there closes a cycle with an admin member edit, which holds
 * the org FOR UPDATE and then waits for that profile (`40P01`). So a writer that locks or updates a
 * profile in the same transaction must call `lockOrgKeyShare` (or hold the org some other way) first.
 *
 * This guard pins every caller of the participation and annual writers across portal-data, the
 * portal app and services/api, and classifies each one. A new caller fails here until it is listed.
 *
 * **Textual limitation.** Row locks live in the tuple, not in `pg_locks`, so there is no runtime
 * check for their order. This test reads source text: it finds the nearest preceding
 * `function name(` as the enclosing function, and compares the first position of named lock calls
 * in it. It does not follow calls into other functions, see through arrow functions or aliases, or
 * know whether two calls share one transaction. A refactor that moves a lock into a helper can need
 * a new entry here; it cannot prove the order is right. The integration test
 * `org-and-event-lock-order.integration.test.ts` reproduces the real cycles.
 */

const PORTAL_DATA_SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = resolve(PORTAL_DATA_SRC, "../../..");
const ROOTS = ["packages/portal-data/src", "apps/portal/src", "services/api/src"];

const CALLS = [
  "writeParticipation(",
  // approval-participation.ts: writeParticipation plus pending → confirmed. Listed so its callers stay pinned.
  "writeConfirmedParticipation(",
  // shelters/wizard-done.ts: writeParticipation for the shelter wizard flag. Listed so its callers stay pinned.
  "writeShelterWizardDone(",
  "syncMainEventParticipation(",
  "lockAnnualYearRow(",
  // participation/write.ts: the temporary member_camp_years mirror (playa-0i3qp.11.5.9).
  "writeAnnualMirror(",
];
const ORG_TOKENS = [
  "lockOrgKeyShare(",
  "lockOrganization(", // own-profile-write.ts: its own org FOR KEY SHARE
  "runWithOrgLock(",
  "runWithCapGate(",
  "lockRegistration(",
];
/** Profile locks: an update, a `FOR UPDATE` read (a plain read locks nothing), or a lock helper. */
const PROFILE_LOCKS = [
  /\.update\(profiles\)/,
  /\.from\(profiles\)[^;]*?\.for\("(update|no key update)"\)/,
  /\blockProfileRow\(/,
  /\blockAnnualYearRow\(/,
  /\blockMemberYear\(/,
  /\blockOwner\(/, // shelters/owner.ts: the owner's profile FOR NO KEY UPDATE
  /\blockShelterProfiles\(/, // shelters/profile-lock.ts: every referenced profile, in id order
];

/**
 * The call site's enclosing function → the entry function, in the same file, that opens the
 * transaction. In the entry, an org token must come before every profile token.
 */
const ORG_FIRST: Record<string, string> = {
  "packages/portal-data/src/participation/write.ts:writeYearScope": "writeYearScope",
  "packages/portal-data/src/participation/write.ts:writeEventScope": "writeEventScope",
  "packages/portal-data/src/members/self-profile.ts:updateMemberSelfProfile": "updateMemberSelfProfile",
  "packages/portal-data/src/members/onboarding-update.ts:updateMemberOnboarding": "updateMemberOnboarding",
  "packages/portal-data/src/queries/member-groups-edit.ts:writeTravelDates": "updateGroupMemberProfile",
  "packages/portal-data/src/members/admin-full-profile-write.ts:writeAdminFullProfile": "writeAdminFullProfile",
  "packages/portal-data/src/shelters/payer-requests.ts:requestPayerShelter": "requestPayerShelter",
  "packages/portal-data/src/shelters/social.ts:requestShelterJoin": "requestShelterJoin",
  // playa-0i3qp.11.5.5: these reach writeParticipation through writeShelterWizardDone.
  "packages/portal-data/src/shelters/payer-requests.ts:requestEventPayerShelter": "requestEventPayerShelter",
  "packages/portal-data/src/shelters/owner.ts:createOwnedShelter": "createOwnedShelter",
  "packages/portal-data/src/members/admin-operations.ts:runAdminMemberOperation": "runAdminMemberOperation",
  "packages/portal-data/src/members/admin-import.ts:createAdminMember": "createAdminMember",
  "packages/portal-data/src/members/event-registration.ts:createParticipation": "registerForEvent",
  "packages/portal-data/src/members/accounts-promote-to-active.ts:promoteToActive": "promoteToActive",
  "packages/portal-data/src/participation/own-profile-write.ts:writeOwnProfile": "writeOwnProfile",
  // playa-0i3qp.11.5.9: the annual ticket and vehicle-pass REST writes.
  "packages/portal-data/src/participation/year-ticket-fields.ts:writeYearTicketFields": "writeYearTicketFields",
};

/**
 * `writeParticipation` is the first lock its transaction takes, and it takes the org itself
 * (`lockOrgKeyShare` first in both scopes). The enclosing function must lock no profile before it.
 */
const FIRST_LOCK: Record<string, string> = {
  "apps/portal/src/lib/write-rendered-scope.ts:writeScopeFields":
    "runs writeParticipation in its own transaction, with no earlier lock",
  "services/api/src/routes/v1/shared/event-ticket-fields.ts:writeEventTicketFields":
    "runs writeParticipation in its own transaction, with no earlier lock",
  // playa-0i3qp.11.5.9: the invite's attendance answer, after the profile insert committed.
  "apps/portal/src/app/admin/members/actions.ts:inviteUser":
    "runs writeParticipation in its own transaction, with no earlier lock",
  "packages/portal-data/src/members/provision.ts:provisionMembership":
    "inserts the profile (no lock on an existing row), then writeParticipation takes the org first",
  // playa-0i3qp.11.5.16: the importer's chunk. Before each row it only reads the application decision.
  // The first row's writeParticipation takes the org, held to commit, before any later row's profile.
  "packages/portal-data/src/participation/import-camp-years.ts:writeRow":
    "only reads an application before writeParticipation, which takes the org first",
};

/**
 * Excluded, with the reason. Each one is reviewed; none holds a profile lock before an insert that
 * checks the org foreign key.
 */
const EXCLUDED: Record<string, string> = {
  // Single statement, no transaction: the upsert holds no lock before its own foreign-key checks.
  // Those checks run as RI triggers in name order, and the org check sorts before the profile check
  // (verified on prod 2026-11-08 for member_camp_years, shelter_payer_requests and
  // event_participations). Fragile: trigger names follow constraint oids, so dropping and re-adding
  // an FK can flip the order. These are the legacy clock-year writers (`.11.34`).
  // Internal: the helpers themselves, called only from the writers above.
  "packages/portal-data/src/members/main-event-sync.ts:syncMainEventParticipation":
    "internal: the annual mirror, called only from the ORG_FIRST writers",
  // The annual history writer, called only from updateMemberSelfProfile (ORG_FIRST), which takes the
  // org before lockEditProfiles. Annual-only: it reaches no event (playa-0i3qp.11.5.4).
  "packages/portal-data/src/participation/write.ts:setAttendedYears":
    "internal: called only from updateMemberSelfProfile, which locks the org before the profiles",
  // Called only from transitionApplicationForOrg (transition.ts), which takes the org FOR UPDATE
  // (approval) before lockApplicationProfiles; the entry is in another file, so it is listed here.
  "packages/portal-data/src/applications/approval-participation.ts:writeApprovalParticipation":
    "internal: called only from transitionApplicationForOrg, which locks the org before the profiles",
  // Called from writeApprovalParticipation (above) and promoteToActive (ORG_FIRST). It locks nothing
  // before writeParticipation, which takes the org itself.
  // playa-0i3qp.11.59: lockApplicationProfilesForWrite (lockApplicationProfiles) takes the org KEY
  // SHARE before the applicant's profile, then writeParticipation takes the org again itself.
  "packages/portal-data/src/applications/event-waitlist.ts:waitlistApplicantForEvent":
    "lockApplicationProfilesForWrite locks the org before the profiles, before writeParticipation",
  "packages/portal-data/src/applications/approval-participation.ts:writeConfirmedParticipation":
    "internal: its callers take the org first; it takes no lock before writeParticipation",
  // playa-0i3qp.11.5.5: the shelter writers' wizard flag. Its callers are pinned through CALLS.
  "packages/portal-data/src/shelters/wizard-done.ts:writeShelterWizardDone":
    "internal: its callers take the org first; it takes no lock before writeParticipation",
};

/**
 * Writers that call none of the helpers above but still insert an `org_id` row after locking a
 * profile. Listed by hand: `file:function` → the entry function that must take the org first.
 */
const ORG_FIRST_DIRECT: Record<string, string> = {
  "packages/portal-data/src/shelters/owner.ts:updateOwnedShelter": "updateOwnedShelter",
  "packages/portal-data/src/shelters/membership.ts:joinShelter": "joinShelter",
  "packages/portal-data/src/shelters/membership.ts:inviteToShelter": "inviteToShelter",
  "packages/portal-data/src/shelters/payer-requests.ts:resolvePayerRequests": "resolvePayerRequests",
};

// apps/wafflecamp is not scanned: it writes through the Supabase client, never these helpers.

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

function enclosing(text: string, at: number): { name: string; start: number } {
  const matches = [...text.slice(0, at).matchAll(/function\s+(\w+)\s*\(/g)];
  const last = matches.at(-1);
  return { name: last?.[1] ?? "<top level>", start: last?.index ?? 0 };
}

/** `file:function` of every call, skipping each helper's own definition. */
function callSites(): Map<string, { file: string; text: string; at: number; start: number }> {
  const sites = new Map<string, { file: string; text: string; at: number; start: number }>();
  for (const root of ROOTS) {
    for (const path of sourceFiles(join(REPO_ROOT, root))) {
      const text = readFileSync(path, "utf8");
      const file = relative(REPO_ROOT, path);
      for (const call of CALLS) {
        for (let at = text.indexOf(call); at !== -1; at = text.indexOf(call, at + call.length)) {
          if (/function\s+$/.test(text.slice(Math.max(0, at - 16), at))) continue;
          const prev = text[at - 1] ?? "";
          if (/\w/.test(prev)) continue;
          const fn = enclosing(text, at);
          const key = `${file}:${fn.name}`;
          if (!sites.has(key)) sites.set(key, { file, text, at, start: fn.start });
        }
      }
    }
  }
  return sites;
}

/** The entry function's source, from its `function` keyword to the next top-level function. */
function functionBody(text: string, name: string): string {
  const start = text.search(new RegExp(`function\\s+${name}\\s*\\(`));
  if (start === -1) return "";
  const rest = text.slice(start + 1);
  const next = rest.search(/\n(export\s+)?(async\s+)?function\s/);
  return next === -1 ? text.slice(start) : text.slice(start, start + 1 + next);
}

function firstIndex(body: string, tokens: string[]): number {
  const found = tokens.map((token) => body.indexOf(token)).filter((index) => index !== -1);
  return found.length === 0 ? -1 : Math.min(...found);
}

function firstProfileLock(body: string): number {
  const found = PROFILE_LOCKS.map((pattern) => body.search(pattern)).filter((index) => index !== -1);
  return found.length === 0 ? -1 : Math.min(...found);
}

describe("org lock before profile (playa-0i3qp.11.2.33)", () => {
  const sites = callSites();

  it("classifies every caller of the participation and annual writers", () => {
    const listed = [...Object.keys(ORG_FIRST), ...Object.keys(FIRST_LOCK), ...Object.keys(EXCLUDED)].sort();
    expect([...sites.keys()].sort()).toEqual(listed);
  });

  it("takes the org before any profile lock in each ORG_FIRST entry", () => {
    for (const [key, entry] of Object.entries(ORG_FIRST)) {
      const site = sites.get(key);
      expect(site, key).toBeDefined();
      if (!site) continue;
      const body = functionBody(site.text, entry);
      expect(body, `${key}: entry ${entry} not found`).not.toBe("");
      const org = firstIndex(body, ORG_TOKENS);
      expect(org, `${key}: ${entry} takes no org lock`).toBeGreaterThan(-1);
      const profile = firstProfileLock(body);
      if (profile !== -1) expect(org, `${key}: ${entry} locks a profile before the org`).toBeLessThan(profile);
    }
  });

  it("takes the org before any profile lock in each hand-listed direct writer", () => {
    for (const [key, entry] of Object.entries(ORG_FIRST_DIRECT)) {
      const file = key.slice(0, key.lastIndexOf(":"));
      const body = functionBody(readFileSync(join(REPO_ROOT, file), "utf8"), entry);
      expect(body, `${key}: entry ${entry} not found`).not.toBe("");
      const org = firstIndex(body, ORG_TOKENS);
      expect(org, `${key}: ${entry} takes no org lock`).toBeGreaterThan(-1);
      const profile = firstProfileLock(body);
      if (profile !== -1) expect(org, `${key}: ${entry} locks a profile before the org`).toBeLessThan(profile);
    }
  });

  it("locks no profile before writeParticipation in each FIRST_LOCK caller", () => {
    for (const key of Object.keys(FIRST_LOCK)) {
      const site = sites.get(key);
      expect(site, key).toBeDefined();
      if (!site) continue;
      const before = site.text.slice(site.start, site.at);
      expect(firstProfileLock(before), `${key} locks a profile first`).toBe(-1);
    }
  });
});
