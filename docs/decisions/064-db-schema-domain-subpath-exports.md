# 064. Domain subpath exports for `@playa-os/db/schema`

**Status:** Accepted
**Date:** 2026-07-31 (updated 2026-08-03 — PLA-901 domain slices continued)
**Context:** `packages/db` exposed the entire Drizzle schema from a single
`@playa-os/db/schema` entry. In Node (API / workers), importing one table still
evaluates the full ~6k-line module. Quiet barrel re-exports of selected symbols
do not fix that — the definitions must live in separate modules (PLA-901).

## Decision

Physically split high-traffic tenancy tables into domain modules and publish
them as package subpaths, while keeping `@playa-os/db/schema` as a compatibility
barrel that re-exports everything:

| Subpath | Tables |
|---|---|
| `@playa-os/db/schema/auth` | `authSchema`, `authUsers` |
| `@playa-os/db/schema/communities` | `communities` |
| `@playa-os/db/schema/organizations` | `organizations` |
| `@playa-os/db/schema/profiles` | `profiles` |
| `@playa-os/db/schema/tenancy` | all of the above |
| `@playa-os/db/schema/enums` | shared `pgEnum` definitions used by tables + views |
| `@playa-os/db/schema/shelters` | `shelters`, `shelterAssignments` |
| `@playa-os/db/schema/shifts` | `shiftTypes`, `shifts`, `shiftSignups` |
| `@playa-os/db/schema/applications` | `applications`, `applicationAuditLogs`, `applicationNotes`, `applicationScores`, `applicationMessages` |
| `@playa-os/db/schema/documents` | `documents`, `documentReminders`, `waiverTemplates`, `documentSignatures` |
| `@playa-os/db/schema/interviews` | `bookingLinks`, `interviewers`, `interviewerAvailability`, `availabilityOverrides`, `interviewBookingTokens`, `interviewBookings` |
| `@playa-os/db/schema/payments` | `feeTiers`, `duesCollections`, `payments`, `duesPayments`, `feeAssignments`, `discountCodes`, `discountsApplied`, `scholarships`, `pricingWindows` |
| `@playa-os/db/schema/member-tags-groups` | `memberTags`, `memberTagAssignments`, `memberGroups`, `memberGroupMembers` |
| `@playa-os/db/schema/camp-years` | `campSettings`, `campYears`, `memberCampYears`, `importantDates` |
| `@playa-os/db/schema/checklists` | `checklistCategories`, `checklistItems`, `memberChecklistProgress`, `memberCustomChecklistItems` |
| `@playa-os/db/schema/listings` | `globalAccounts`, `platformStaff`, `listings`, `listingImages`, `listingFlags`, `listingReplies` |
| `@playa-os/db/schema/packing` | `packingListCategories`, `packingListItems`, `memberPackingItems`, `memberCustomPackingItems`, `packingCatalogItems`, `packingCatalogVotes`, `personalItems`, `containers` |
| `@playa-os/db/schema/inventory` | `inventoryLocations`, `inventoryItems`, `inventoryTransactions`, `inventoryAuditLogs` |
| `@playa-os/db/schema/bikes` | `bikeTypes`, `bikeInventory`, `bikeRentals` |
| `@playa-os/db/schema/tasks` | `tasks`, `taskComments` |
| `@playa-os/db/schema/meetings` | `meetings`, `meetingDateOptions`, `meetingRsvps` |
| `@playa-os/db/schema/kitchen` | `menuItems`, `menuIngredients`, `kitchenDailyNotes` |
| `@playa-os/db/schema/vendors` | `vendors`, `vendorQuotes`, `vendorPayments`, `budgetItems` |
| `@playa-os/db/schema/commitments` | `commitments`, `memberCommitments`, `addOns`, `memberAddOns` |
| `@playa-os/db/schema/email` | `emailBroadcasts`, `emailBroadcastRecipients`, `emailLogs`, `emailTemplates`, `emailRetries`, `suppressedAddresses`, `circuitBreakerState` |
| `@playa-os/db/schema/push` | `deviceTokens`, `pushSettings`, `pushLogs`, `pushQueue`, `notificationLog` |
| `@playa-os/db/schema/admin-teams` | `adminTeams`, `adminTeamMembers` |
| `@playa-os/db/schema/oauth-security` | `oauthClients`, `exchangeCodes`, `securityEvents`, `refreshTokens`, `apiKeys`, `publicApiKeys`, `rateLimits` |
| `@playa-os/db/schema/webhooks-integrations` | `outboundWebhookEndpoints`, `outboundWebhookDeliveries`, `webhookLogs`, `orgIntegrations`, `givebutterIntegrations`, `givebutterWidgets`, `givebutterTierMappings` |
| `@playa-os/db/schema/bm-sync` | `bmCamps`, `bmArt`, `bmEvents`, `bmSyncRuns`, `migrationIdMap` |
| `@playa-os/db/schema/sap` | `sapAllocations`, `sapAssignments`, `sapDayAllocations` |
| `@playa-os/db/schema/org-content` | `orgAbilities`, `orgContent`, `orgConfigs`, `campKeys`, `campServices`, `pageBlocks`, `appConfig`, `playaResources`, `checkinLog`, `referrals`, `accountMergeLogs`, `dismissedDuplicates`, `phoneVerifications`, `profileEditLogs`, `adminGoogleTokens`, `orgGoogleConnections` |
| `@playa-os/db/schema/scheduled-jobs` | `scheduledJobRuns` (PLA-1185) |
| `@playa-os/db/schema/views` | all `pgView` SQL views (PLA-913) |

New code that only needs org/profile identity should import a tenancy subpath,
not the monolith. Domain table modules are extracted; `schema.ts` remains the
compatibility barrel. Views live in `views.ts` so raw SQL does not dominate the
table files; enums live in `enums.ts` so views can import them without a
`schema.ts` cycle.

## Rationale

- **Re-export facades alone are insufficient.** `export { profiles } from "./schema"`
  still loads `schema.ts` in Node ESM.
- **Lazy `.references(() => …)` callbacks** already tolerate out-of-order and
  cross-file FKs, so domain modules can import each other without rewriting FK
  shape.
- **Incremental extraction** keeps PRs reviewable; a one-shot 6k-line move would
  hide real bugs in noise.

## Consequences

### Good

- Consumers can load a small tenancy graph instead of the full schema.
- `tsup` emits a separate chunk per subpath, so API cold-start cost tracks what
  the route actually imports.
- The monolith path keeps existing imports working during migration.

### Bad / follow-ups

- `pnpm db:pull` may rewrite a monolithic `schema.ts`. After pull, re-home new
  or moved tables into the domain files (or extend the split) before merging —
  do not silently collapse domains back into one file.
- Cross-domain FKs create a small module graph (`applications` / `documents` /
  `shifts` / `shelters` / `listings` → `profiles` → `organizations` → `communities` / `auth`);
  that is intentional and preferable to one megafile. Prefer domain subpaths for
  new imports; keep the barrel for transitional call sites. `listings` sits before
  `packing` / `oauth-security` so `globalAccounts` FKs resolve without cycles.
- Most call sites still import `@playa-os/db/schema`; migrate them opportunistically.

## Alternatives considered

- **Only add thin re-export barrels** — rejected; no Node memory win.
- **Split every table in one PR** — rejected; too large to review safely.
- **Delete the monolith entry immediately** — rejected; 300+ import sites.
