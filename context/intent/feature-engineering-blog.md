# Feature: Engineering Blog ("The Build Log")

## What

A public engineering blog on the marketing site at `playaos.app/blog`. It explains the decisions
behind building PlayaOS — what the problem was, what was chosen, and what was given up — rather than
listing what shipped. It is a content surface for people evaluating the software from the outside,
and a record for the people maintaining it.

## Why

Camp software has a once-a-year, high-stakes feedback loop. The reasoning behind schema and product
choices is lost between seasons unless it is written down. Publishing it in the open also gives
prospective users a reason to trust the project: the same engineers who design the database answer
the support email.

The blog is a subscription surface (RSS only). It is deliberately not a funnel: there is no
newsletter, no comment system, and no tracking.

## Acceptance Criteria

- [x] `/blog` lists posts newest-first with title, date, summary, and tags; `/blog/[slug]` renders a post
- [x] Every page is statically rendered — no runtime data fetching and no ISR
- [x] A post is a single `.mdx` file under `src/content/blog/` with validated frontmatter (`title`, `slug`, `date`, `summary`, `tags`, optional `og`)
- [x] `/blog/rss.xml` is well-formed with absolute URLs and no tracking query parameters
- [x] `/blog` and every post appear in `/sitemap.xml`, based on the marketing origin
- [x] The blog is referenced from the served `/llms.txt`
- [x] Each post has a generated Open Graph image built from the dusk palette
- [x] A post page ships no third-party scripts and no client component beyond what Next.js defaults to
- [x] Adding a post requires only a new `.mdx` file and a commit — no CMS, no content pipeline service

## Related

- [Project Intent](project-intent.md)
- [Decision: Root marketing-only separation](../../docs/decisions/031-root-marketing-only-separation.md)