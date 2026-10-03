import { describe, expect, it } from "vitest";

import { getPost, listPosts, postFrontmatterSchema } from "./posts";

const valid = {
  title: "A post",
  slug: "a-post",
  date: "2026-10-03",
  summary: "A summary.",
};

describe("postFrontmatterSchema", () => {
  it("accepts a minimal valid frontmatter and defaults tags", () => {
    const parsed = postFrontmatterSchema.parse(valid);
    expect(parsed.tags).toEqual([]);
    expect(parsed.og).toBeUndefined();
  });

  it("keeps tags and an og override when present", () => {
    const parsed = postFrontmatterSchema.parse({
      ...valid,
      tags: ["meta", "engineering"],
      og: "https://playaos.app/marketing/og-playaos.png",
    });
    expect(parsed.tags).toEqual(["meta", "engineering"]);
    expect(parsed.og).toBe("https://playaos.app/marketing/og-playaos.png");
  });

  it("rejects a non-kebab-case slug", () => {
    expect(postFrontmatterSchema.safeParse({ ...valid, slug: "Not Kebab" }).success).toBe(false);
  });

  it("rejects a malformed date", () => {
    expect(postFrontmatterSchema.safeParse({ ...valid, date: "2026/10/03" }).success).toBe(false);
  });

  it("rejects an impossible calendar date", () => {
    // Matches the YYYY-MM-DD regex but is not a real day.
    expect(postFrontmatterSchema.safeParse({ ...valid, date: "2026-02-31" }).success).toBe(false);
  });

  it("rejects a missing summary", () => {
    const { summary: _summary, ...rest } = valid;
    expect(postFrontmatterSchema.safeParse(rest).success).toBe(false);
  });
});

describe("listPosts", () => {
  it("returns the shipped posts, newest first, with derived metadata", async () => {
    const posts = await listPosts();
    expect(posts.length).toBeGreaterThan(0);

    // Newest-first ordering.
    const dates = posts.map((post) => post.date);
    expect([...dates].sort().reverse()).toEqual(dates);

    const first = posts[0];
    expect(first.slug).toBeTruthy();
    expect(first.title).toBeTruthy();
    expect(first.readingMinutes).toBeGreaterThanOrEqual(1);
    // The index gets metadata only — no body is leaked into the listing.
    expect(first).not.toHaveProperty("body");
  });
});

describe("getPost", () => {
  it("returns a post whose slug matches its file name, body stripped of frontmatter", async () => {
    const post = await getPost("the-build-log");
    expect(post).not.toBeNull();
    expect(post?.slug).toBe("the-build-log");
    expect(post?.body).not.toContain("slug:");
    expect(post?.body.trim().length).toBeGreaterThan(0);
  });

  it("returns null for an unknown slug", async () => {
    await expect(getPost("does-not-exist")).resolves.toBeNull();
  });
});
