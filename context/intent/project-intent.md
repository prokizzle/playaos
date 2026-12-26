# Project Intent: PlayaOS

## What

PlayaOS is a camp operating system for Burning Man camps and other temporary communities.

A camp gets a branded portal at its own subdomain with three audiences layered on one tenant:

- **Public** — landing pages, events, marketplace, directory, member application and referral flows.
- **Members** — onboarding, dues and payments, shifts, shelter, packing, documents, directory, marketplace.
- **Camp admins** — member and application management, finance, labor scheduling, logistics, communications, reporting.

Above the camps sits a **platform console** (a cross-camp control plane for creating and
administering organizations), plus a **typed public API**, **embeddable widgets** for a camp's own
website, and **AI-agent access** over MCP.

## Why

Running a theme camp is a year-round operations problem that camps have historically solved with
spreadsheets, group chats, and one overloaded organizer. The work is real: vetting applicants,
collecting dues, scheduling labor, assigning shelter, tracking vehicle passes, and getting several
hundred people to a remote desert prepared.

PlayaOS exists to make that repeatable and delegable — so camp leadership scales past the memory
of a single person, and so members can self-serve instead of queueing behind an organizer.

Because every camp differs, the system is configurable rather than prescriptive: camps define
their own application questions, onboarding questionnaires, dues tiers, and feature set.

## Current State

Actively developed and in production. Multi-tenant, with per-camp subdomains, an authentication
app, a platform console, a REST API with a published SDK, and an MCP server.

PlayaOS is open source under AGPL-3.0-only (root `LICENSE`, `package.json` `license`). Security reports go
through GitHub Security Advisories (`SECURITY.md`); conduct follows Contributor Covenant 2.1 (`CODE_OF_CONDUCT.md`).
The README's Self-hosting section is the entry point for running your own instance. Fixtures, docs and seed
data use fictional people only; real member data never belongs in the repo.

The codebase is a pnpm monorepo with independently deployed apps, shared libraries and backend services. Wafflecamp and BRC camp websites, plus the independently released Waffles native companion, live alongside the platform for coordinated maintenance. Two generic reference apps, a camp site template and a camp mobile template, show how a camp builds its own branded website and member app on the public contracts; they replace the real camp apps in the open-source repository.

Established and stable: multi-tenancy, authentication, the portal and platform surfaces, the
REST API, background queues, the UI kit, and assistant access to official Burning Man reference data. Under active development: member groups, marketplace/gift layer, MCP SDK v2, schema domain extraction.

## Current Features

- [Branded camp websites](feature-camp-websites.md) — distinct Wafflecamp and BRC experiences maintained together

- [Multi-Tenancy and Org Context](feature-multi-tenancy.md) — one deployment, many camps
- [Authentication and Access Control](feature-authentication.md) — accounts, sessions, roles
- [Membership Lifecycle](feature-membership-lifecycle.md) — apply → approve → onboard → member
- [Dues and Payments](feature-dues-and-payments.md) — what members owe and how they pay
- [Shifts and Labor](feature-shifts-and-labor.md) — scheduling the work of running a camp
- [Camp Logistics](feature-camp-logistics.md) — shelter, bikes, vehicles, inventory, packing
- [Member Groups](feature-member-groups.md) — households and crews joining as a unit
- [Communications](feature-communications.md) — email, notifications, announcements
- [Marketplace and Directory](feature-marketplace-and-directory.md) — member-to-member exchange
- [Playa Reference Data](feature-playa-reference-data.md) — assistant discovery of official camps, art, events, and mutant vehicles
- [Reporting and Audit](feature-reporting-and-audit.md) — operational visibility and history
- [Public API and Embeds](feature-public-api-and-embeds.md) — external and on-site integration
- [AI Agent Access](feature-ai-agent-access.md) — MCP tools over camp data

## Planned expansion

[Event operations](feature-event-operations.md) is the approved schema-first direction for enduring camps at multiple festivals and general nonprofit events. The initial admin event context and participation/finance workspace are now in staged delivery; current annual workflows remain until their backfill and consumer cutover, and the repeatable hosted demo is still pending.

## Related

- [Framework](../.context-mesh-framework.md)
- [Decision: Tech Stack](../decisions/001-tech-stack.md)
- [Decision: Monorepo Architecture](../decisions/002-monorepo-architecture.md)
- [Decision: Burning Man Search and Embeddings](../decisions/014-bm-search-and-embeddings.md)
- [Changelog](../evolution/changelog.d/README.md) (fragments; archive: [changelog.md](../evolution/changelog.md))
- Existing product guide: [`llms.txt`](../../llms.txt)
- Existing decision log: [`docs/decisions/`](../../docs/decisions/)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-08-04 (currency sweep — ADR count, playa feature)
- **Status**: Active
- **Note**: Generated from existing codebase analysis.

- [Feature: Member onboarding](feature-member-onboarding.md)
