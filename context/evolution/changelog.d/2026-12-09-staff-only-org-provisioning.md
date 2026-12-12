## 2026-12-09 — Camps are provisioned by platform staff only (ADR-135)

- `createOrg` (`apps/platform/src/app/orgs/new/actions.ts`) now refuses anyone who is not in `platform_staff`, and `/orgs/new` 404s for them through a new `layout.tsx`. It was the only user-reachable writer of `organizations`; no API, MCP, embed or edge-function path creates orgs.
- Removed the per-owner free-plan org cap from `createOrg`: staff provision many camps.
- Marketing home, pricing, header and CTA, the public dashboard and the platform console no longer offer self-serve camp creation. They link to a "Request a camp" email instead. Non-staff with no orgs see "Camps are provisioned by PlayaOS".
- Not changed: member sign-up into an existing camp, applications, invites, embed application submit, and personal-account sign-in for the public tools. Seed and test scripts that insert orgs directly are untouched.
