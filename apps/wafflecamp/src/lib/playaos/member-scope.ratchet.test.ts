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
  /\b(loadInSelectedScope|parsePageScope|parseChecklistScope|parseRenderedYear|redirectToPortalInSelectedScope)\b/;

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
  "bikes/actions.ts": "a reservation request names its vendor listing; the API scopes it by that row",
  "meetings/actions.ts": "an RSVP addresses its meeting and date option by id; the API scopes it by that row",
  "summer-camp/actions.ts": "submit names its event id; cancel addresses its RSVP by id",
  "bikes/page.tsx": "DustJunkie catalog, waiver and reservations are camp-wide; the API takes no event scope",
  // The legacy members backend only: the page renders ProfileForm (`updateProfile`, `getMember`) only
  // when there is no canonical profile, and the legacy tables have no events. The PlayaOS editor's
  // camp-year reads and writes are profile-editor-actions.ts, which binds the rendered scope.
  "profile/actions.ts": "legacy members backend writer; its tables have no events (playa-0i3qp.11.140)",
};

/*
 * The check is per file, not per call (playa-0i3qp.11.140): a file that reads the shell's scope once
 * passes, so a second, unscoped PlayaOS read in it is not caught here. A per-call check needs a
 * TypeScript AST walk with its own exceptions, so instead these files are known to make PlayaOS reads
 * outside the scoped load, each reviewed as not event data:
 * - directory/page.tsx: the Waffle Council list (the camp's council, not an event's participants).
 * - meetings/page.tsx: members.getById("me") (the member's own profile, for the target-group filter).
 * - profile/page.tsx: the referrer lookup and the photo actions (per member, no event).
 * - summer-camp/page.tsx: summerCamp.page, given the scope's camp year (summer-camp rows are not
 *   ADR-132 events, so they are chosen by year).
 * Add a file here when you add such a read; review the rest of the file when you scope one.
 */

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
