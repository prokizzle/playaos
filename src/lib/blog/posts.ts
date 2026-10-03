import { parse as parseYaml } from "yaml";
import { z } from "zod";

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The Build Log content source (PLA-1224).
 *
 * Posts are plain `.mdx` files under `src/content/blog/`. Adding a post is
 * adding a file and a commit — there is no CMS (deliberately: Storyblok /
 * Payload / Sanity / Contentful were removed in PLA-443/444/445), and reading
 * happens at build time so the pages stay static.
 */

export const POSTS_DIR = path.join(process.cwd(), "src", "content", "blog");

/** Frontmatter contract for a post. Validated; a bad file fails the build, not a visitor. */
export const postFrontmatterSchema = z.object({
  title: z.string().trim().min(1),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "slug must be kebab-case (a-z, 0-9, single hyphens)"),
  /** ISO `YYYY-MM-DD`. Sorted newest-first on the index; also flows into RSS pubDate. */
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
    // `Date.parse` rolls impossible days over (2026-02-31 → 2026-03-03) instead of
    // returning NaN, so compare the round-trip rather than trusting the parse.
    .refine((value) => {
      const parsed = Date.parse(`${value}T00:00:00Z`);
      return !Number.isNaN(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
    }, "date must be a real calendar date"),
  summary: z.string().trim().min(1),
  tags: z.array(z.string().trim().min(1)).default([]),
  /** Optional override for the social card image. Defaults to the generated OG route. */
  og: z.string().trim().url().optional(),
});

export type PostFrontmatter = z.infer<typeof postFrontmatterSchema>;

/** A post's metadata, with derived fields the index and feed use. */
export interface PostMeta extends PostFrontmatter {
  /** Whole-minute estimate from the body's word count (200 wpm, floor of 1). */
  readingMinutes: number;
}

export interface Post extends PostMeta {
  /** Raw MDX body (frontmatter stripped). */
  body: string;
}

function readingMinutes(body: string): number {
  const words = body.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

/**
 * Split a post into its YAML frontmatter and body. A missing block is a hard
 * error — a post without a title/date is almost certainly a mistake, and failing
 * at build time beats shipping a blank entry. `yaml` is used directly because
 * `gray-matter` calls `js-yaml@4`'s removed `safeLoad` and returns `{}` here.
 */
function splitFrontmatter(fileName: string, raw: string): { data: unknown; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
  if (!match) throw new Error(`Missing frontmatter block in ${fileName}`);
  return { data: parseYaml(match[1]), body: raw.slice(match[0].length) };
}

/**
 * Parse one `.mdx` file. The file name and the frontmatter `slug` must agree —
 * a mismatch would make `/blog/<file>` and `/blog/<frontmatter>` disagree, so it
 * is a hard error rather than a silent pick.
 */
function parsePost(fileName: string, raw: string): Post {
  const { data, body } = splitFrontmatter(fileName, raw);
  const parsed = postFrontmatterSchema.safeParse(data);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
    throw new Error(`Invalid frontmatter in ${fileName}: ${issues}`);
  }

  const expectedSlug = fileName.replace(/\.mdx$/, "");
  if (parsed.data.slug !== expectedSlug) {
    throw new Error(
      `Slug mismatch in ${fileName}: frontmatter says "${parsed.data.slug}" but the file is "${expectedSlug}.mdx"`,
    );
  }

  return { ...parsed.data, readingMinutes: readingMinutes(body), body };
}

async function readPostFiles(): Promise<string[]> {
  let entries: string[];
  try {
    entries = await readdir(POSTS_DIR);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  return entries.filter((name) => name.endsWith(".mdx")).sort();
}

/** Every post, newest first. Ties on `date` fall back to slug so the order is stable. */
export async function listPosts(): Promise<PostMeta[]> {
  const files = await readPostFiles();
  const posts = await Promise.all(
    files.map(async (name) => parsePost(name, await readFile(path.join(POSTS_DIR, name), "utf8"))),
  );

  const seen = new Set<string>();
  for (const post of posts) {
    if (seen.has(post.slug)) throw new Error(`Duplicate post slug "${post.slug}" in ${POSTS_DIR}`);
    seen.add(post.slug);
  }

  return posts
    .sort((a, b) => (a.date === b.date ? a.slug.localeCompare(b.slug) : b.date.localeCompare(a.date)))
    .map(({ body: _body, ...meta }) => meta);
}

/** One post by slug, with its body, or null when no such post exists. */
export async function getPost(slug: string): Promise<Post | null> {
  let raw: string;
  try {
    raw = await readFile(path.join(POSTS_DIR, `${slug}.mdx`), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const post = parsePost(`${slug}.mdx`, raw);
  return post;
}
