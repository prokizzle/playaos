# ADR-103: Waffles cutover open decisions — packing bins, Google tokens, contacts sync, features without an endpoint (D1, D4, D5, D6)

**Status**: Accepted
**Date**: 2026-10-08
**Context**: The Waffles flip (`PLAYAOS_BACKEND=playaos`, PLA-1172) was blocked on four decisions named only by title in waffles-admin #645 and its runbook: D1 packing bins, D4 Google tokens, D5 contacts sync on approval, D6 features with no endpoint. The owner delegated the calls. This ADR records them. It extends [ADR-101](101-waffles-cutover-compatibility.md) and sits beside [ADR-102](102-waffles-playaos-oauth-sign-in.md) (D8).

## Governing rule

After the flip, **no waffles-admin path reads or writes the legacy Waffles database.** Every feature is one of:

- **swap**: it goes through the PlayaOS facade;
- **link out**: it sends the user to the same feature in the PlayaOS portal (`wafflecamp.playaos.app`);
- **hide**: it leaves the nav and returns 404.

Nothing is deleted from PlayaOS. Features that Waffles stops serving stay available in the portal, as optional features ([ADR-101](101-waffles-cutover-compatibility.md)).

This is a direct consequence of the flip, not a preference. A path that stays on `createClient()` keeps writing to a database that the import has already copied, and the two drift apart silently.

## D1: Packing bins → PlayaOS containers (PLA-1387)

**Decision.** Waffles `pack_bins` become PlayaOS account-owned `containers`, and `pack_bin_items` become `packing_item_placements` ([ADR-074](074-packing-item-placements.md)), as [ADR-092](092-camp-scoped-mcp-packing-and-bins.md) anticipated. PlayaOS adds containers and placements to `/api/v1` under the org key and member token, reusing the domain logic that already serves `/api/public/packing`. Under `playaos`, the Waffles pack organizer is swapped onto that surface.

**Import.**
- Each bin keeps its name and gets `type = 'other'`. The target container is account-owned and year-independent; only its placements retain the source `year`.
- Source bin year scope is lost: all imported containers, including empty ones, are visible in every requested year. `listContainersWithCounts` filters placement counts by year, not container visibility.
- Items are placed by slug. Items without a slug are dropped and listed in the import report.
- `transport_type` (shipping, carrying or container) and `sort_order` are dropped. Mapping transport onto container type would be wrong: a carried item is not a suitcase (`waffles-phase-3-migration-plan.md:36-52`).

**Why not drop the organizer?** It is in the member nav and in the MCP tools. PlayaOS already has the model, so the missing piece is a thin v1 adapter. The source contained 4 bins and 65 placements as of 2026-09-10. Expected losses are the two metadata fields, year-scoped bin visibility, and any placements whose items lack a slug. The import report must record the expanded container visibility and count skipped placements.

## D4: Google tokens → reconnect, no import (PLA-1389)

**Decision.** Waffles `admin_google_tokens` are **not imported**. Before the flip:
- every interviewer with booking slots connects Google in the PlayaOS portal;
- a super admin connects the camp calendar, which uses the per-org `org_google_connections` row instead of an acting admin's personal token.

The PLA-1216 `google-token-health` cron is then armed and verified for interviewer tokens in `admin_google_tokens`. It does not monitor `org_google_connections`: the camp-calendar token refreshes on demand, so verify the camp connection separately before the flip.

**Why.**
- A Google refresh token can only be refreshed by the OAuth client that issued it. Importing would work only if PlayaOS used Waffles' Google client, and we cannot confirm that it does.
- The legacy tokens are plaintext `TEXT` columns. Carrying them forward moves secrets that were stored worse than [ADR-053](053-encrypt-integration-credentials-at-rest-vault.md) allows.
- The PlayaOS dual-auth plan already states "no token auto-migration — re-connect is required".
- Reconnecting is a one-time click for a handful of admins.

**Waffles side.** Calendar, contacts and Drive pages **link out** to the portal. Personal Google OAuth stays outside the camp-key API (ADR-101, `context/knowledge/anti-patterns/personal-oauth-via-org-api-key.md`).

## D5: Google Contacts sync on approval → deferred, not a flip blocker (PLA-1390)

**Decision.** PlayaOS will sync approved members to Google Contacts. The feature is wanted, but it is **not built for the flip**. Until it ships, approving through `/api/v1` does not touch Google Contacts, and manual sync stays in the portal at `/admin/contacts-sync`.

**Why defer rather than port as-is.**
- `google_contact_sync` had **0 rows** on 2026-09-10, so nobody loses a working behaviour at the flip.
- Waffles ran the sync inline, on the approving admin's personal token, and swallowed failures when the Contacts scope was missing. A port should pick a camp-level credential, run as a background job, and surface failures.
- "Contacts" here means Google Contacts. Resend audience sync (`POST /email/contacts/sync`) is separate and unchanged.

## D6: Features without a v1 endpoint (PLA-1388)

| Feature | Disposition |
|---|---|
| Member packing (`/member/packing`, `/api/member/packing`) | swap (v1 `/packing*` exists) |
| Pack organizer and bins | swap (D1) |
| Google Calendar, Contacts, Drive browse | link out (D4) |
| Pay dues, payments, RV fees, Givebutter widget | link out |
| Public apply | link out until its page swap lands |
| Theme / appearance, reminder settings | link out |
| Account deletion (app-store required) | link out only after a supported portal self-service deletion flow ships; flip blocker (see below) |
| Gates (`/api/member/gates`) | hide (portal-only) |
| Rideshare | hide (dropped, PLA-1198) |
| SMS phone verification | hide until PLA-1272 |
| Waffles MCP server and `/oauth/consent` | hide (PlayaOS hosted MCP replaces them) |
| `api/auth/google/*`, token-expiry cron | hide (D4) |
| SheetDB seven-tab sync | swap onto a seven-tab trigger; reduced two-tab portal export is insufficient, flip blocker (see below) |
| Realtime | swap when PLA-1383 supplies working event sources or an explicitly accepted polling replacement; resolving PLA-1383 is a flip prerequisite |

A guard test in waffles-admin fails when a route, page or action reaches Supabase `createClient()` without a backend check, unless it is on an explicit legacy-only allowlist. This turns the governing rule into a check. Without it, the rule is only a review habit, and the sweep that found the ungated pack organizer, packing, MCP and rideshare paths would have to be repeated by hand.

## Remaining flip prerequisites

These are readiness gates, not claims that the destination already exists:

- **Packing organizer (PLA-1387):** ship and verify the v1 container/placement adapter, import bins and sluggable placements with the losses above reported, and swap the Waffles organizer onto that surface before the flip. The implemented v1 adapter provides these routes; production import and verification remain cutover gates.
- **Google reconnect and monitoring (D4, PLA-1389/PLA-1216):** every interviewer with booking slots reconnects in the portal, a super admin connects the camp calendar, and the currently unarmed `google-token-health` cron is armed and verified for interviewer tokens before the flip. The camp-calendar connection must be verified separately; its token refreshes on demand and is outside the cron’s monitoring scope.

- **Account deletion:** `/member/settings/account` currently has no self-service deletion control. Before the flip, ship and verify a supported member deletion flow in the portal, record its exact URL in the Waffles runbook, and update every deletion link to that URL. The current settings link alone does not satisfy app-store requirements.
- **SheetDB:** expose and verify the existing seven-tab export through a supported trigger, seed the Waffles integration, and swap the Waffles sync onto it. The portal two-tab workflow and CSV exports are not accepted substitutes.
- **Realtime (PLA-1383):** verify actual member, application, dues and shift updates through event-backed streams, or record and accept a polling replacement before the flip. Placeholder messages and heartbeat pings do not satisfy this gate.

## 2026-10-08 implementation amendment

The approved final web cutover is consolidated into one PlayaOS PR and one Waffles PR.
Browser updates use 15-second visible-page polling, focus/reconnect refresh and immediate
successful-write refresh. Hidden pages stop polling. No heartbeat-only stream is advertised as
realtime; second-session behavior remains an operational acceptance check.

Self-service account deletion lives at `https://auth.playaos.app/account/delete`, linked from portal
account settings. It deletes the global login and personal resources across camps after explicit
confirmation and protects sole usable administrators/owners. Financial attribution remains in
anonymized detached profile tombstones under ADR-096. A durable service-only deletion marker
blocks stale sessions and new ownership claims while cleanup is retryable from the auth app.

The web flag does not migrate installed mobile clients. Their existing legacy deployment, host,
identity store and required workers remain until a separately verified mobile migration. Browser
routes use sealed-cookie or verified bearer adapters; unsupported mobile-only operations on the
PlayaOS web deployment return `LEGACY_MOBILE_HOST_REQUIRED` without touching the legacy
backend. The actual shipped binary's API host and retained routing must be proven before flip.
Neither source examples nor a guessed hostname satisfy this requirement.

API adapters, organizer and storage manifests establish code readiness, not production acceptance.
Two real snapshot rehearsals, identity reconciliation, application-path storage downloads, provider
ownership, Google reconnect/monitoring, seven-tab export rehearsal and notice delivery are still
required by the [readiness runbook](../runbooks/waffles-final-cutover-readiness.md). The 72-hour
watch begins after a verified flag flip; decommissioning is a later operation.

## Consequences

**Good**
- The flip has explicit readiness gates; missing organizer, Google reconnect/monitoring, deletion, export and realtime workflows cannot be mistaken for completed dispositions.
- No secrets migrate.
- The rule is enforced by a test.

**Bad / risks**
- Admins and interviewers must reconnect Google before the flip. Interview booking fails for anyone who does not.
- Some features become a hop to a second domain (link out) until a page swap replaces it.
- Two bin metadata fields and placements without item slugs are lost; imported bins also lose year-scoped visibility because containers are account-global, including empty containers.

## Related

- [ADR-101: Waffles cutover compatibility](101-waffles-cutover-compatibility.md)
- [ADR-102: waffles-admin signs in through PlayaOS OAuth](102-waffles-playaos-oauth-sign-in.md)
- [ADR-074: Packing item placements](074-packing-item-placements.md)
- [ADR-092: Camp-scoped MCP packing and bins](092-camp-scoped-mcp-packing-and-bins.md)
- [ADR-053: Encrypt integration credentials at rest](053-encrypt-integration-credentials-at-rest-vault.md)
- Linear: PLA-1172 (flip), PLA-1387 (D1), PLA-1388 (D6), PLA-1389 (D4), PLA-1390 (D5, deferred)
