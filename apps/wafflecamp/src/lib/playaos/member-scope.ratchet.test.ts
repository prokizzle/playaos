// @vitest-environment node

import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Ratchet (#2509 review round 5): a member page or action that calls the PlayaOS API must read the
 * member shell's scope, the event the shell renders, or be listed below with the reason it does not.
 * A page that reads the configured year under a shell on another event shows and writes the wrong
 * event. Shrink this list; never grow it without a reason a reviewer can check.
 */
const SRC = fileURLToPath(new URL("../..", import.meta.url));
const MEMBER_DIR = join(SRC, "app/(portal)/member");

/** Calls the PlayaOS API on the member's behalf. */
const CALLS_PLAYAOS = /\b(getPlayaos|requirePlayaosMember)\(/;

/** Reads, or binds, the shell's scope through the one loader (or a parser of what it bound). */
const READS_SHELL_SCOPE =
  /\b(loadInSelectedScope|parsePageScope|parseChecklistScope|redirectToPortalInSelectedScope)\b/;

/**
 * Reads the request's raw selection: the decoded header, the cookie, or the proxy's inputs. Anything
 * that turns a selection into a read, a write or a URL must take the scope `loadInSelectedScope`
 * returns instead. A raw reader skips the recovery from a remembered pair the API refused, and lands
 * on the error page (#2509 review, r4560472283) or links to another event than the shell recovered to
 * (r4561183856). Scanned across the whole app, not only member pages: the second leak was a helper.
 */
const READS_RAW_SELECTION =
  /\b(getEventSelection|loadForEventSelection|eventSelectionScope|decodeEventSelection|selectEvent)\(|\bEVENT_SELECTION_(HEADER|COOKIE)\b/;
const RAW_SELECTION_READERS: Record<string, string> = {
  "app/(portal)/member/layout.tsx": "the shell: reads the selection once, through loadForEventSelection",
  "lib/playaos/member-page-scope.ts": "loadInSelectedScope, the one loader pages and helpers go through",
  "lib/playaos/member-shell-scope.ts": "loadForEventSelection, the recovery both of them run",
  "lib/playaos/event-selection.ts": "defines the selection codec and the cookie and header names",
  "lib/playaos/event-selection-server.ts": "getEventSelection decodes the header the proxy forwards",
  "lib/supabase/middleware.ts": "the proxy: turns the link or the cookie into the forwarded header",
  "lib/playaos/remember-event-selection.ts": "the server actions that write and clear the cookie",
};

function appSources(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .map((file) => file.split("\\").join("/"))
    .filter((file) => /\.(ts|tsx)$/.test(file) && !/\.test\.tsx?$/.test(file))
    .sort();
}

function rawSelectionReaders(): string[] {
  return appSources().filter((file) => READS_RAW_SELECTION.test(readFileSync(join(SRC, file), "utf8")));
}

const ALLOWLIST: Record<string, string> = {
  // Scoped by their own mechanism.
  "bike-interest/actions.ts": "binds the page's link or shell scope through bikeInterestScopeSchema (round 3)",
  "onboarding/actions.ts": "takes the gate snapshot's rendered scope as arguments from playaos-actions (round 4)",
  "onboarding/playaos-actions.ts": "parses the rendered scope bound into each action by the gate (round 4)",
  // Not event data: the API has no event scope for these.
  "profile/preferences-actions.ts": "notification preferences are per member, not per event",
  "settings/preferences/page.tsx": "notification preferences are per member, not per event",
  "pack-organizer/actions.ts": "bins are per member and address their own rows by id",
  "bikes/actions.ts": "a reservation request names its vendor listing; the API scopes it by that row",
  "meetings/actions.ts": "an RSVP addresses its meeting and date option by id; the API scopes it by that row",
  "summer-camp/actions.ts": "submit names its event id; cancel addresses its RSVP by id",
  // Still read the configured camp year: follow-ups reported on #2509, outside round 5's page set.
  "bikes/page.tsx": "follow-up: vendor page reads the configured year",
  "directory/page.tsx": "follow-up: dashboard read for the directory gate is unscoped",
  "important-dates/page.tsx": "follow-up: lists the configured year's dates",
  "meetings/page.tsx": "follow-up: lists the configured year's meetings",
  "pack-organizer/page.tsx": "follow-up: organizer list reads the configured year",
  "pack-organizer/[id]/page.tsx": "follow-up: organizer list reads the configured year",
  "profile/page.tsx": "follow-up: camp-year profile reads the configured year",
  "profile/actions.ts": "follow-up: camp-year profile writes the configured year",
  "profile/profile-editor-actions.ts": "follow-up: camp-year profile writes the configured year",
  "shifts/page.tsx": "follow-up: reads the configured year and shows its own ambiguous-year notice",
  "summer-camp/page.tsx": "follow-up: reads the configured year's summer camp",
};

const SCANNED = /(^|\/)(page\.tsx|route\.ts|actions\.ts|[a-z-]+-actions\.ts)$/;

function memberFiles(pattern = SCANNED): string[] {
  return readdirSync(MEMBER_DIR, { recursive: true, encoding: "utf8" })
    .map((file) => file.split("\\").join("/"))
    .filter((file) => pattern.test(file) && !file.includes(".test."))
    .sort();
}

function unscoped(): string[] {
  return memberFiles().filter((file) => {
    const source = readFileSync(join(MEMBER_DIR, file), "utf8");
    return CALLS_PLAYAOS.test(source) && !READS_SHELL_SCOPE.test(source);
  });
}

describe("member pages read the shell's scope", () => {
  it("scans the member tree", () => {
    expect(memberFiles().length).toBeGreaterThan(20);
    expect(relative(SRC, MEMBER_DIR)).toBe("app/(portal)/member");
  });

  it("every PlayaOS member caller reads the shell's scope or is allowlisted with a reason", () => {
    expect(unscoped().filter((file) => !(file in ALLOWLIST))).toEqual([]);
  });

  it("keeps no stale allowlist entry", () => {
    const current = new Set(unscoped());
    expect(Object.keys(ALLOWLIST).filter((file) => !current.has(file))).toEqual([]);
  });

  it("only the shell and the loader read the raw selection, anywhere in the app", () => {
    expect(rawSelectionReaders().filter((file) => !(file in RAW_SELECTION_READERS))).toEqual([]);
  });

  it("keeps no stale raw-selection reader entry", () => {
    const current = new Set(rawSelectionReaders());
    expect(Object.keys(RAW_SELECTION_READERS).filter((file) => !current.has(file))).toEqual([]);
  });

  it("reads the selection in the loader's file only inside loadInSelectedScope", () => {
    const source = readFileSync(join(SRC, "lib/playaos/member-page-scope.ts"), "utf8");
    expect(source.match(/\bgetEventSelection\(/g)).toHaveLength(1);
    expect(source.match(/\b(eventSelectionScope|decodeEventSelection)\(/g)).toBeNull();
  });

  it("gives every entry a reason", () => {
    expect(Object.entries(ALLOWLIST).filter(([, reason]) => reason.trim().length < 20)).toEqual([]);
  });
});
