import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.39 (PR3b-B): the applicant create paths and promote-to-active refuse an archived
 * event (ADR-132). Each one checks the event inside its own transaction, under the lock lattice
 * (context/knowledge/patterns/event-row-lock-order.md): org KEY SHARE, the profile, the
 * application, then the event FOR SHARE, and only then writes. A check before the transaction would
 * let an archive that commits in between through.
 *
 * Kept apart from archived-event-writers.test.ts, which guards the admin application writers.
 */

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const WRITE = /\.(insert|update|delete)\(/;

interface Writer {
  /** Repo-relative file. */
  file: string;
  /** Where the guarded unit starts: a top-level function, or the handler's transaction. */
  start: string;
  /** The archived-event check that must come before the first write. */
  check: string;
}

const MEMBER_ROUTE = "apps/portal/src/app/api/member/application/route.ts";
const WRITERS: Writer[] = [
  { file: MEMBER_ROUTE, start: "export async function POST(", check: "assertEventWritable(" },
  { file: MEMBER_ROUTE, start: "export async function PATCH(", check: "assertEventWritable(" },
  // The submit hash's `createHash(...).update(` sits before the transaction, so scan from there.
  { file: "services/api/src/routes/embed/applications.ts", start: ".transaction(", check: "assertEventWritable(" },
  {
    file: "packages/portal-data/src/members/accounts-promote-to-active.ts",
    start: "async function approveActiveYearApplications(",
    check: "assertEventsWritable(",
  },
];

/** The unit's text, from `start` to the next top-level function. */
function unit({ file, start }: Writer): string {
  const text = readFileSync(join(REPO_ROOT, file), "utf8");
  const from = text.indexOf(start);
  if (from === -1) throw new Error(`${file}: missing ${start}`);
  const next = text.slice(from + start.length).search(/^(?:export\s+)?(?:async\s+)?function\s/m);
  return next === -1 ? text.slice(from) : text.slice(from, from + start.length + next);
}

describe("applicant writers on archived events (playa-0i3qp.11.2.39)", () => {
  it.each(WRITERS.map((writer) => [`${writer.file} ${writer.start}`, writer] as const))(
    "%s checks the event before its first write",
    (_name, writer) => {
      const body = unit(writer);
      const check = body.indexOf(writer.check);
      const write = body.search(WRITE);
      expect(check, `must call ${writer.check}`).toBeGreaterThan(-1);
      expect(write, "has no write to guard").toBeGreaterThan(-1);
      expect(write, `writes before ${writer.check}`).toBeGreaterThan(check);
    },
  );

  it.each(WRITERS.filter((writer) => writer.check === "assertEventWritable(").map((w) => [w.start, w] as const))(
    "%s takes the org lock before the event check",
    (_name, writer) => {
      const body = unit(writer);
      const org = body.indexOf("lockOrgKeyShare(tx");
      expect(org).toBeGreaterThan(-1);
      expect(body.indexOf(writer.check)).toBeGreaterThan(org);
    },
  );

  it.each([WRITERS[0], WRITERS[2]].map((writer) => [writer.file, writer] as const))(
    "%s locks the applicant and the referrer before the event (PR3b-B review)",
    (_name, writer) => {
      const body = unit(writer);
      const profiles = body.indexOf("lockApplicantAndReferrer(tx");
      expect(profiles).toBeGreaterThan(body.indexOf("lockOrgKeyShare(tx"));
      expect(body.indexOf(writer.check)).toBeGreaterThan(profiles);
    },
  );

  it("checks the promote batch after its application locks", () => {
    const body = unit(WRITERS[3]);
    expect(body.indexOf("assertEventsWritable(")).toBeGreaterThan(body.indexOf('.for("update")'));
  });
});
