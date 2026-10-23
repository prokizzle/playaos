import { describe, expect, it } from "vitest";

import { GENERIC_ADMIN_PREVIEW, getOgImageUrl, getSharePreviewForPath } from "./share-preview";
import { readdirSync } from "node:fs";
import path from "node:path";

describe("getSharePreviewForPath", () => {
  it("resolves an exact admin route", () => {
    const preview = getSharePreviewForPath("/admin/members");
    expect(preview).toEqual({
      path: "/admin/members",
      route: "/admin/members",
      generic: false,
      title: "Members",
      description: "Camp roster — manage members, roles, and contact details.",
    });
  });

  it("strips query strings and hashes before matching", () => {
    const preview = getSharePreviewForPath("/admin/dues?year=2026#top");
    expect(preview?.path).toBe("/admin/dues");
    expect(preview?.title).toBe("Camp Dues");
  });

  it("strips trailing slashes before matching", () => {
    expect(getSharePreviewForPath("/admin/members/")?.title).toBe("Members");
  });

  it("resolves dynamic routes via prefix match, reporting the base route", () => {
    const memberPreview = getSharePreviewForPath("/admin/members/abc-123");
    expect(memberPreview?.title).toBe("Member Profile");
    expect(memberPreview?.route).toBe("/admin/members");
    expect(memberPreview?.generic).toBe(false);
    expect(getSharePreviewForPath("/admin/applications/xyz")?.title).toBe("Application Review");
    expect(getSharePreviewForPath("/admin/email/preview/welcome")?.title).toBe("Email Template Preview");
    expect(getSharePreviewForPath("/admin/bookkeeping/archive/2024")?.title).toBe("Bookkeeping Year");
    expect(getSharePreviewForPath("/admin/headcounts/2026-08-31")?.title).toBe("Daily Headcount");
  });

  it("prefers exact entries over prefix entries", () => {
    expect(getSharePreviewForPath("/admin/members/photos")?.title).toBe("Member Photos");
    expect(getSharePreviewForPath("/admin/headcounts/dietary")?.title).toBe("Dietary Restrictions");
    expect(getSharePreviewForPath("/admin/documents/signatures")?.title).toBe("Signed Documents");
  });

  it("falls back to the generic admin preview, flagged generic, for unknown admin paths", () => {
    const unknown = getSharePreviewForPath("/admin/some-future-page");
    expect(unknown?.title).toBe(GENERIC_ADMIN_PREVIEW.title);
    expect(unknown?.generic).toBe(true);
    expect(getSharePreviewForPath("/admin")?.generic).toBe(true);
  });

  it("never flags mapped routes as generic", () => {
    expect(getSharePreviewForPath("/admin/dashboard")?.generic).toBe(false);
    expect(getSharePreviewForPath("/admin/headcounts/2026-08-31")?.generic).toBe(false);
  });

  it("returns null for non-admin and unsafe inputs", () => {
    expect(getSharePreviewForPath(undefined)).toBeNull();
    expect(getSharePreviewForPath(null)).toBeNull();
    expect(getSharePreviewForPath("")).toBeNull();
    expect(getSharePreviewForPath("/member/dashboard")).toBeNull();
    expect(getSharePreviewForPath("https://evil.example/admin/members")).toBeNull();
    expect(getSharePreviewForPath("//evil.example/admin/members")).toBeNull();
    expect(getSharePreviewForPath("admin/members")).toBeNull();
    expect(getSharePreviewForPath("/admin/../api/secret")).toBeNull();
  });
});

describe("getOgImageUrl", () => {
  it("builds the OG image URL with an encoded path", () => {
    expect(getOgImageUrl("/admin/members")).toBe("/api/og?path=%2Fadmin%2Fmembers");
  });
});

describe("share-preview map completeness", () => {
  const adminAppDir = path.join(process.cwd(), "src", "app", "(portal)", "admin");

  /** Directories (relative to adminAppDir) containing a page.tsx, via a plain recursive walk. */
  function findPageDirs(dir: string): string[] {
    const dirs: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        dirs.push(...findPageDirs(path.join(dir, entry.name)));
      } else if (entry.isFile() && entry.name === "page.tsx") {
        dirs.push(path.relative(adminAppDir, dir));
      }
    }
    return dirs;
  }

  /** Every admin page route, with dynamic segments filled with sample values. */
  const adminRoutes = findPageDirs(adminAppDir).map((relDir) => {
    const route = relDir
      .split(path.sep)
      .filter((segment) => segment.length > 0 && !segment.startsWith("[["))
      .map((segment) => (segment.startsWith("[") ? "sample-segment" : segment))
      .join("/");
    return route ? `/admin/${route}` : "/admin";
  });

  it("finds the admin pages on disk", () => {
    expect(adminRoutes.length).toBeGreaterThan(50);
  });

  // New admin pages need an entry in share-preview.ts so shared links unfurl descriptively.
  it.each(adminRoutes)("has a descriptive preview for %s", (route) => {
    const preview = getSharePreviewForPath(route);
    expect(preview).not.toBeNull();
    expect(preview?.generic).toBe(false);
    expect(preview?.description.length).toBeGreaterThan(10);
  });

  // og:image is keyed by preview.route and /api/og 404s generic paths, so every matched
  // route must itself resolve non-generic — otherwise that page's share image breaks.
  it.each(adminRoutes)("resolves the image-keying base route for %s", (route) => {
    const preview = getSharePreviewForPath(route);
    const base = preview ? getSharePreviewForPath(preview.route) : null;
    expect(base?.generic).toBe(false);
  });
});
