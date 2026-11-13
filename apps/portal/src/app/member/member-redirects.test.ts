import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Member redirects keep the link's event selection (ADR-132, playa-0i3qp.11.124, Copilot
 * r4558852227). The member shell remembers a selection only after it rendered ready under it, so a
 * redirect inside /member/* that dropped `?eventId=`/`?year=` would lose it, and a dropped clear
 * would bring the remembered selection back. Every member-to-member redirect goes through
 * `redirectWithinMember` (`@/lib/member-redirect`). A bare `redirect(` here needs an entry below.
 */

const ALLOWED: ReadonlyArray<{ file: string; target: string; reason: string }> = [
  {
    file: "bike-interest/page.tsx",
    target: `\`\${PROFILE}?eventId=\${scope.event.id}\${SECTION}\``,
    reason: "Carries the resolved member scope, not the raw URL selection; a clear resolves first.",
  },
  {
    file: "bike-interest/page.tsx",
    target: `\`\${PROFILE}?year=\${scope.year}\${SECTION}\``,
    reason: "Carries the resolved annual year, not the raw URL selection; a clear resolves first.",
  },
  {
    file: "dashboard/sections/profile-section.tsx",
    target: '"/login"',
    reason: "Leaves /member when the profile vanished after the layout's check; no return path to repeat the miss.",
  },
  {
    file: "payments/page.tsx",
    target: '"/apply"',
    reason: "Leaves /member for the application page, which reads no event selection.",
  },
  {
    file: "profile/page.tsx",
    target: '"/login"',
    reason: "Leaves /member when the profile vanished after the layout's check; no return path to repeat the miss.",
  },
  {
    file: "settings/preferences/page.tsx",
    target: '"/login"',
    reason: "Leaves /member when the profile vanished after the layout's check; no return path to repeat the miss.",
  },
  {
    file: "shifts/page.tsx",
    target: '"/apply"',
    reason: "Leaves /member for the application page, which reads no event selection.",
  },
];

const REDIRECT_CALL = /\b(?:permanentRedirect|redirect)\(([^)]*)\)/g;
const COMMENT_LINE = /^\s*(?:\/\/|\*|\/\*)/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function bareRedirects(): Array<{ file: string; target: string }> {
  return sourceFiles(__dirname).flatMap((path) => {
    const file = relative(__dirname, path);
    return readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => !COMMENT_LINE.test(line))
      .flatMap((line) => [...line.matchAll(REDIRECT_CALL)].map((match) => ({ file, target: match[1].trim() })));
  });
}

describe("member redirects keep the URL selection", () => {
  const found = bareRedirects();
  const key = ({ file, target }: { file: string; target: string }) => `${file} -> ${target}`;
  const allowed = new Set(ALLOWED.map(key));

  it("routes every other member redirect through redirectWithinMember", () => {
    expect(found.map(key).filter((entry) => !allowed.has(entry))).toEqual([]);
  });

  it("has no stale allowlist entry", () => {
    const present = new Set(found.map(key));
    expect(ALLOWED.map(key).filter((entry) => !present.has(entry))).toEqual([]);
  });

  it("gives every allowlist entry a reason", () => {
    expect(ALLOWED.filter((entry) => entry.reason.trim() === "")).toEqual([]);
  });
});
