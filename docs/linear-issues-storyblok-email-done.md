# Linear issues to mark Done (Storyblok email migration + Dependabot)

> **Superseded (2026-05-02):** Storyblok has been removed from PlayaOS — see PLA-443. Email templates are now typed React + Resend. This file is kept as historical context for the WAFW (waffles-admin) parity port; do not act on its recommendations.

Use this list to bulk-update Linear. These were completed in recent commits on `develop`.

## Storyblok email migration (mark Done)

- **WAFW-87** — Storyblok content types for email templates
- **WAFW-88** — Seed script for email templates
- **WAFW-89** — Fetch layer for email content
- **WAFW-90** — BaseTemplate + CMS base content
- **WAFW-91** — Preview routes for email templates
- **WAFW-92** — Migrate Application templates to Storyblok at send time
- **WAFW-93** — Migrate Interview templates to Storyblok at send time
- **WAFW-94** — Migrate Payment, Shift, Document templates to Storyblok at send time
- **WAFW-95** — Migrate Communication, Operations, and Logistics templates to Storyblok

Additional work (no separate issue numbers in conversation; can be grouped or created):

- Onboarding reminder, Travel date nudge, Chat group invitation — migrated to Storyblok at send time
- Payment nudge, single shift-assignment notify, Kitchen briefing — wired to Storyblok at send time

## Dependabot / security (optional)

- Resolved 11 `pnpm audit` vulnerabilities (next, axios, minimatch, esbuild, markdown-it, ajv, qs, hono) via upgrades and pnpm overrides. No separate Linear issue required unless you track “Fix Dependabot alerts.”

## How to mark in Linear

1. In Linear, filter by project/team and search for `WAFW-87` … `WAFW-95`.
2. Select each issue → Change status to **Done** (or your equivalent).
3. Optionally add a comment: “Completed in [branch/PR]; templates use getEmailSendProps/fetchEmailBaseContent at send time.”
