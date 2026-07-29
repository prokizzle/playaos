# Changelog

## [Current State] - Context Mesh Added — 2026-07-29

Context Mesh was added to an existing, actively developed production codebase. This entry
documents the state at adoption; changes after this point are tracked below it.

### Existing Features (documented)

- **Multi-Tenancy and Org Context** — one deployment serving many camps, isolated at routing, application, and database layers
- **Authentication and Access Control** — one account across camps, per-camp profiles and roles
- **Membership Lifecycle** — application, review, acceptance, onboarding, per-year renewal
- **Dues and Payments** — dues configuration, tiers, discounts, scholarships, collection tracking
- **Shifts and Labor** — shift scheduling, signup, commitments, check-in, headcounts, meetings
- **Camp Logistics** — shelter, RVs, bikes, vehicle passes, inventory, vendors, packing lists
- **Member Groups** — households and crews joining as a unit, with bounded leader authority
- **Communications** — transactional email, campaigns, in-app notifications, delivery tracking
- **Marketplace and Directory** — camp-scoped and public listings, member directory
- **Reporting and Audit** — dashboards, reports, export, change history
- **Public API and Embeds** — REST `/api/v1`, published SDK, embeddable widgets
- **AI Agent Access** — account-scoped MCP tools over camp data

### Tech Stack (documented)

- Next.js 16 (App Router), React 19, TypeScript strict
- Supabase Postgres + Drizzle ORM; Supabase Auth, Storage, Realtime
- Hono on Next.js route handlers (`services/api`)
- Zod + drizzle-zod for validation
- Tailwind CSS + DaisyUI; three-tier UI kit
- Zustand (client state), TanStack Query (server state), TanStack Form
- Resend (transactional email), Brevo (campaigns)
- Sentry; Vitest + Testing Library; Playwright
- pnpm workspaces, Biome, Vercel

### Structure

- 5 apps (`portal`, `platform`, `auth`, `docs`, `status`), 17 packages, 3 services
- ~128 database tables
- 59 accepted ADRs in `docs/decisions/`

### Patterns Identified

- Org-Scoped Query
- RLS Dual Client (`dbAdmin` vs `dbRls`)
- Server Action Authorization and Result Type
- Field Allowlist Authorization
- Camp Year Derivation
- Upsert Across Feature Seams
- Domain Logic in `portal-data`
- Zod Boundary Validation
- Background Queue Work
- Realtime Updates
- Component-Action Injection
- UI Kit Three-Tier

### Anti-Patterns Identified

Each is drawn from a defect that actually occurred in this repository, not a hypothetical:

- Unscoped Tenant Query
- Silent Partial Write — *found in review on PLA-971*
- Server Clock As Camp Year
- Trusting Client-Supplied Identity — *found live on PLA-964*
- Narrow Test Scope After Adding a Dependency — *occurred twice on PLA-970*
- Direct `revalidatePath` Call

### Recent Work (at adoption)

- **PLA-969** — member groups foundation: schema, RLS, leader authorization primitive
- **PLA-970** — leader ingest: domain function, server action, "My Group" member surface
- **PLA-971** — leader edits member logistics/contact fields behind a server-side allowlist
- **PLA-964** — closed a forwarded-header bypass of the OAuth confused-deputy guard
- **PLA-961** — synchronised `supabase/config.toml` with production OAuth server settings

### Adoption Notes

- `context/decisions/` **indexes** the 59 ADRs in `docs/decisions/`; it does not replace them.
  New architectural decisions continue to go in `docs/decisions/NNN-slug.md`.
- Root `AGENTS.md` is a tracked symlink to `CLAUDE.md`. It was **not** overwritten; the Context
  Mesh agent guide lives at `context/AGENTS.md`. See that file for the rationale.

---
*Context Mesh added: 2026-07-29*
*This changelog documents the state when Context Mesh was added.*
*Future changes will be tracked below.*
