import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * playa-0i3qp.11.2.33 PR3a review: every profile delete locks the profile and every profile it
 * referred through `lockProfilesForDelete` before the delete (context/knowledge/patterns/
 * event-row-lock-order.md).
 *
 * The delete sets its referees' `referred_by_user_id` to NULL (ON DELETE SET NULL), late. A delete
 * that has not locked them in id order with the profile can hold the profile while a transition
 * holds a referee and waits for it (40P01).
 *
 * **Textual limitation.** This reads source text. It finds each `.delete(profiles)` and requires a
 * `lockProfilesForDelete(` call earlier in the same file, or a private helper whose only callers sit
 * after one. It does not prove both share a transaction; the integration test
 * `applications/profile-lock-order.integration.test.ts` reproduces the cycle.
 */

const PORTAL_DATA_SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = resolve(PORTAL_DATA_SRC, "../../..");
const ROOTS = ["packages/portal-data/src", "apps/portal/src", "apps/platform/src"];
const DELETE = /\.delete\((?:schema\.)?profiles\)/g;
const LOCK = "lockProfilesForDelete(";

/** A delete inside a non-exported helper: the helper's name, and the entry that calls it after the lock. */
const HELPERS: Record<string, string> = {
  "packages/portal-data/src/members/admin-operations.ts": "deleteCampProfile",
};

/** Known gaps, filed as playa-0i3qp.11.2.48. Removing the gap must remove the entry. */
const KNOWN_GAPS = new Set([
  "apps/platform/src/app/orgs/[orgId]/admins/actions.ts",
  "apps/platform/src/app/orgs/[orgId]/admins/data.ts",
]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" || name === "__tests__" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) ? [path] : [];
  });
}

const deleters = ROOTS.flatMap((root) => sourceFiles(join(REPO_ROOT, root)))
  .map((path) => ({ file: relative(REPO_ROOT, path), text: readFileSync(path, "utf8") }))
  .filter(({ text }) => text.search(DELETE) >= 0);

function locksFirst(file: string, text: string): boolean {
  const lock = text.indexOf(LOCK);
  if (lock < 0) return false;
  const helper = HELPERS[file];
  if (!helper) return [...text.matchAll(DELETE)].every((match) => (match.index ?? 0) > lock);
  if (new RegExp(`export\\s+(async\\s+)?function\\s+${helper}\\b`).test(text)) return false;
  const calls = [...text.matchAll(new RegExp(`\\b${helper}\\(`, "g"))].map((match) => match.index ?? 0);
  const definition = text.search(new RegExp(`function\\s+${helper}\\(`));
  return calls.filter((index) => index !== definition + "function ".length).every((index) => index > lock);
}

describe("profile deletes take lockProfilesForDelete first (playa-0i3qp.11.2.33)", () => {
  it("finds the known profile deleters", () => {
    const files = deleters.map(({ file }) => file);
    for (const expected of [
      "packages/portal-data/src/members/delete-profile.ts",
      "packages/portal-data/src/members/admin-operations.ts",
      "packages/portal-data/src/members/accounts-merge.ts",
      "packages/portal-data/src/members/accounts-delete-profiles.ts",
    ])
      expect(files).toContain(expected);
  });

  it("locks the profile and its referees before every delete outside the known gaps", () => {
    const unlocked = deleters.filter(({ file, text }) => !locksFirst(file, text)).map(({ file }) => file);
    expect(new Set(unlocked)).toEqual(KNOWN_GAPS);
  });

  it("keeps portal profile deletes in portal-data", () => {
    expect(deleters.filter(({ file }) => file.startsWith("apps/portal/")).map(({ file }) => file)).toEqual([]);
  });
});
