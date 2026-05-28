# Google Calendar dual-auth (org camp-calendar + per-admin interviewer) — design

**Date:** 2026-05-28
**Status:** Approved (brainstorming)
**Scope:** Split the single conflated Google Calendar connection into two independent auths: an **org-level camp-calendar connection** (platform) and the existing **per-admin interviewer connection** (portal). Part of the org-settings migration, but its own spec because it requires a schema change + a credential re-architecture (not a simple relocation).

## Background

Today there is **one** Google connection per admin: `adminGoogleTokens` is keyed by `userId` (with `orgId`), storing `access_token`/`refresh_token`/`granted_scopes`. The shared **camp calendar** uses *some admin's* `adminGoogleTokens` plus `app_config.campGoogleCalendarId` / `campGoogleCalendarName`. The **interview scheduling** feature also uses per-admin `adminGoogleTokens` (each interviewer's calendar drives availability + interview events).

This conflates two different things: an **org-wide** resource (the camp calendar, which should outlive any one admin) and a **personal** resource (an interviewer's own calendar). Tying the camp calendar to a particular admin's tokens means it breaks if that admin disconnects or leaves.

## Decisions (from brainstorming)

1. **Two connections:**
   - **Org camp-calendar** → platform, stored in a new **`org_google_connections`** table (one per org).
   - **Interviewer** → portal, existing `adminGoogleTokens` (per `userId`), unchanged.
2. **Storage:** new `org_google_connections` table (not a `connectionType` flag on `adminGoogleTokens`, not a service account) — clean org-vs-personal separation; the org connection persists independent of any admin.
3. **Back-compat:** **require re-connect** at the platform for the org camp calendar (no fragile copying of an admin's tokens). Keep the existing camp-calendar path working until an org re-connects, then cut over.
4. **Authz:** org connection = super_admin of the org (platform); interviewer connection = the admin themselves (portal).

## Approach

Add `org_google_connections` (schema + RLS + ADR), a platform OAuth connect flow + UI for the org camp calendar, and switch the camp-calendar read path to the org connection. Leave the interviewer path (portal + `adminGoogleTokens`) untouched.

## Components

### Schema — `org_google_connections` (new)
Columns: `id`, `org_id` (FK → organizations, **unique**, cascade), `access_token`, `refresh_token`, `token_expires_at`, `granted_scopes text[]`, `connected_by_user_id` (audit — who connected), `calendar_id`, `calendar_name`, `created_at`, `updated_at`. Admin-only RLS (holds tokens — mirror the ADR-025/026 plaintext-+-admin-RLS precedent; no org-member SELECT). `moddatetime` trigger. **ADR** required (new table + credential storage). The connection owns its `calendar_id`; deprecate `app_config.campGoogleCalendarId/Name` (kept until cutover, then removed in a follow-up).

### OAuth flows (two)
- **Platform org-connect** *(new)* — Google OAuth initiated from the platform; callback writes `org_google_connections` (tokens, scopes, `connected_by_user_id`). super_admin-of-org gated.
- **Portal interviewer-connect** — existing flow writing `adminGoogleTokens`; unchanged.
- **Token refresh** — generalize the existing refresh helper to take a connection source (org vs admin) so both refresh correctly.

### Platform UI — `/orgs/[orgId]/integrations` (Google camp calendar)
Connect Google, pick the camp calendar (list writable calendars from the org connection), disconnect. super_admin-of-org gated.

### Read-path switch
Camp-calendar event features (create/sync camp events) read `org_google_connections` instead of an admin's `adminGoogleTokens`. **Interview scheduling/availability stays on `adminGoogleTokens`** (per-interviewer) — minimal change.

## Data flow

- **Connect (org):** platform → Google OAuth → callback stores `org_google_connections` → admin picks camp calendar (`calendar_id`).
- **Use (camp calendar):** camp-calendar features load the org connection, refresh if expired, call Google.
- **Interviewer:** unchanged — portal connect → `adminGoogleTokens`; scheduling reads them.

## Error handling

- Token refresh failure (org connection) → mark disconnected, prompt re-connect at platform.
- Missing scopes → prompt re-grant.
- No org connection yet → camp-calendar features fall back to the existing path until re-connect (back-compat), then require the org connection.

## Testing

- Schema/RLS for `org_google_connections` (admin-only).
- Org connect callback writes the connection; refresh works for the org source.
- Camp-calendar read path uses the org connection; interviewer path untouched.
- Platform UI (connect/pick-calendar/disconnect) via actions-as-props.

## Out of scope

- Migrating existing camp-calendar tokens automatically (re-connect required).
- Changing the interviewer/interview-scheduling flow beyond leaving it on `adminGoogleTokens`.
- Removing `app_config.campGoogleCalendarId/Name` (deferred to a post-cutover cleanup).
- Service-account model for the camp calendar.

## Constraints respected

- New credential table follows the established plaintext-+-admin-RLS pattern (ADR-025/026); ships with its own ADR.
- Auth mid Clerk→Supabase migration: Google OAuth tokens are independent of the auth provider, so this is unaffected.
- Platform mutates via the API layer; super_admin-of-target-org authz consistent with Slices 1/2/3.
