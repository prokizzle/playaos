# PLA-903 dual-path inventory (PLA-1002)

**Date:** 2026-07-31  
**Epic:** [PLA-903](https://linear.app/feelingmindful/issue/PLA-903) (rescoped per ADR-054)  
**Method:** static grep + file classification in repo root (no runtime traffic).

## Summary

| Surface | Finding |
| --- | --- |
| tRPC clients | **None** in `apps/` + `packages/` (`@trpc/client`, `@trpc/react`, `httpBatchLink`, `createTRPCReact` — empty) |
| `/trpc` string refs outside `services/api` | Only test allowlists / comments — no app callers |
| `AppRouter` type | Exported from `services/api` only — **not** imported by `@playaos/api-client` |
| Server `"use server"` files | **127** total |
| Thin (portal-data only, no db/schema import) | **14** |
| Mixed (portal-data **and** db/schema) | **55** — largest extraction debt |
| DB-touching without portal-data | **41** |
| Neither portal-data nor db | **17** (auth/infra/migration helpers — usually fine) |

**Implication for PLA-1004:** every mounted tRPC router is a candidate for deletion once a human confirms no external/runtime caller outside this repo (OpenAPI/SDK path is REST). Prefer deleting smallest / stubbiest routers first (contacts, account, notifications, …) after a final consumer check.

**Implication for PLA-1003:** prioritize **mixed** portal action files (already partially on portal-data but still query DB) and the largest **db-touching** actions. Do not migrate Actions onto tRPC.

## tRPC routers (mounted on `appRouter`)

| Router key | Source file | Lines (approx.) |
| --- | ---: | ---: |
| `settings` | `services/api/src/trpc/routers/settings.ts` | 803 |
| `applications` | `services/api/src/trpc/routers/applications.ts` | 740 |
| `shelters` | `services/api/src/trpc/routers/shelters.ts` | 608 |
| `memberFeatures` | `services/api/src/trpc/routers/member-features.ts` | 605 |
| `profiles` | `services/api/src/trpc/routers/profiles.ts` | 595 |
| `shifts` | `services/api/src/trpc/routers/shifts.ts` | 558 |
| `exports` | `services/api/src/trpc/routers/exports.ts` | 314 |
| `orgs` | `services/api/src/trpc/routers/orgs.ts` | 313 |
| `onboarding` | `services/api/src/trpc/routers/onboarding.ts` | 300 |
| `payments` | `services/api/src/trpc/routers/payments.ts` | 247 |
| `documents` | `services/api/src/trpc/routers/documents.ts` | 236 |
| `kitchen` | `services/api/src/trpc/routers/kitchen.ts` | 223 |
| `vendors` | `services/api/src/trpc/routers/vendors.ts` | 190 |
| `calendar` | `services/api/src/trpc/routers/calendar.ts` | 137 |
| `meetings` | `services/api/src/trpc/routers/meetings.ts` | 125 |
| `checkin` | `services/api/src/trpc/routers/checkin.ts` | 110 |
| `integrations` | `services/api/src/trpc/routers/integrations.ts` | 100 |
| `email` | `services/api/src/trpc/routers/email.ts` | 98 |
| `logistics` | `services/api/src/trpc/routers/logistics.ts` | 95 |
| `notifications` | `services/api/src/trpc/routers/notifications.ts` | 74 |
| `account` | `services/api/src/trpc/routers/account.ts` | 67 |
| `contacts` | `services/api/src/trpc/routers/contacts.ts` | 62 |

### Extracted submodules (not separate `appRouter` keys)

| Module | Lines | Parent |
| --- | ---: | --- |
| `profiles-self.ts` | 288 | `profiles` |
| `settings-scheduling.ts` | 206 | `settings` |
| `shift-availability.ts` | 526 | `shifts` |

### Consumer proof commands (re-run before each deletion)

```bash
rg -n '@trpc/client|@trpc/react|httpBatchLink|createTRPCReact' apps packages --glob '*.{ts,tsx}'
rg -n '/trpc' apps packages --glob '*.{ts,tsx}'
rg -n 'AppRouter' packages/api-client packages/sdk --glob '*.{ts,tsx}'
```

Empty results (aside from comments/tests) → safe to delete that router in PLA-1004.

## Server Actions classification

Heuristic (PLA-1002):

- **Thin:** imports `@playa-os/portal-data`, does **not** import `@playa-os/db` / `db/schema`
- **Mixed:** imports both portal-data and db/schema (partial migration)
- **DB-touching:** imports db/schema (or drizzle) **without** portal-data
- **Neither:** `"use server"` but no portal-data and no db (platform billing, sign-out, barrels, etc.)

Pages that embed `"use server"` blocks are included (e.g. settings pages with inline actions).

### Largest mixed files (extract next — PLA-1003)

| Lines | Path |
| ---: | --- |
| 1159 | `apps/portal/src/app/admin/applications/actions.ts` |
| 629 | `apps/portal/src/app/admin/members/actions.ts` |
| 578 | `apps/portal/src/app/member/onboarding/actions.ts` |
| 516 | `apps/portal/src/app/admin/payments/actions.ts` |
| 454 | `apps/portal/src/app/admin/settings/fees/page.tsx` |
| 453 | `apps/portal/src/app/member/shelter/actions.ts` |
| 451 | `apps/portal/src/app/member/profile/actions.ts` |
| 406 | `apps/portal/src/app/admin/export/actions.ts` |
| 406 | `apps/portal/src/app/admin/inventory/page.tsx` |
| 403 | `apps/portal/src/app/admin/shifts/shift-query-actions.ts` |
| 389 | `apps/portal/src/app/admin/sap/page.tsx` |
| 381 | `apps/portal/src/app/member/group/actions.ts` |
| 376 | `apps/portal/src/app/admin/scholarships/actions.ts` |
| 363 | `apps/portal/src/app/admin/budget/page.tsx` |
| 334 | `apps/portal/src/app/admin/sap/actions.ts` |
| 333 | `apps/portal/src/app/admin/bookkeeping/export-actions.ts` |
| 303 | `apps/portal/src/app/admin/vendors/actions.ts` |
| 300 | `apps/portal/src/app/admin/settings/fees/actions.ts` |
| 293 | `apps/portal/src/app/admin/kitchen/inventory/page.tsx` |
| 268 | `apps/portal/src/app/admin/shelters/actions.ts` |
| 248 | `apps/portal/src/app/admin/members/import-actions.ts` |
| 248 | `apps/portal/src/app/admin/shifts/shift-assignment-actions.ts` |
| 241 | `apps/portal/src/app/admin/export/sheets-actions.ts` |
| 223 | `apps/portal/src/app/admin/settings/commitments/actions.ts` |
| 217 | `apps/portal/src/app/admin/vendors/page.tsx` |

### Largest DB-touching files without portal-data

| Lines | Path |
| ---: | --- |
| 450 | `apps/platform/src/app/orgs/[orgId]/developer/actions.ts` |
| 302 | `apps/portal/src/app/admin/settings/commitments/page.tsx` |
| 276 | `apps/portal/src/app/admin/settings/add-ons/page.tsx` |
| 244 | `apps/portal/src/app/admin/vendors/[id]/page.tsx` |
| 223 | `apps/platform/src/app/orgs/[orgId]/admins/actions.ts` |
| 214 | `apps/portal/src/app/admin/settings/scheduling/actions.ts` |
| 200 | `apps/portal/src/app/admin/shifts/shift-crud-actions.ts` |
| 171 | `apps/portal/src/app/admin/member-tags/actions.ts` |
| 164 | `apps/portal/src/app/member/commitments/actions.ts` |
| 163 | `apps/portal/src/app/admin/settings/discounts/page.tsx` |
| 160 | `apps/portal/src/app/admin/accounts/detect-duplicates.ts` |
| 160 | `apps/portal/src/app/admin/packing-list/actions.ts` |
| 155 | `apps/portal/src/app/admin/applications/message-actions.ts` |
| 154 | `apps/platform/src/app/orgs/new/actions.ts` |
| 153 | `apps/portal/src/app/admin/documents/actions.ts` |
| 147 | `apps/portal/src/app/admin/accounts/actions.ts` |
| 128 | `apps/portal/src/app/admin/email/settings/actions.ts` |
| 106 | `apps/auth/src/app/c/[slug]/login/actions.ts` |
| 106 | `apps/portal/src/app/admin/settings/teams/actions.ts` |
| 105 | `apps/portal/src/app/admin/settings/services/actions.ts` |
| 103 | `apps/portal/src/app/admin/accounts/merge-accounts.ts` |
| 103 | `apps/portal/src/app/admin/members/[id]/member-add-ons-actions.ts` |
| 103 | `apps/portal/src/lib/members/invite-email.ts` |
| 98 | `apps/portal/src/app/admin/shifts/shift-type-actions.ts` |
| 87 | `apps/portal/src/app/admin/accounts/get-needs-attention.ts` |

### Thin (already delegated — low priority)

| Lines | Path |
| ---: | --- |
| 89 | `apps/platform/src/app/orgs/[orgId]/integrations/crowded-actions.ts` |
| 81 | `apps/platform/src/app/orgs/[orgId]/integrations/givebutter-actions.ts` |
| 73 | `apps/portal/src/app/admin/member-groups/actions.ts` |
| 52 | `apps/portal/src/app/admin/drive/actions.ts` |
| 50 | `apps/portal/src/app/admin/settings/dues-perks/actions.ts` |
| 49 | `apps/portal/src/app/admin/tickets/actions.ts` |
| 42 | `apps/portal/src/app/admin/vehicle-passes/actions.ts` |
| 31 | `apps/portal/src/app/admin/inventory/smart-list/actions.ts` |
| 28 | `apps/portal/src/app/admin/kitchen/briefing/actions.ts` |
| 26 | `apps/portal/src/app/admin/settings/member-features/actions.ts` |
| 25 | `apps/portal/src/app/member/notifications/actions.ts` |
| 24 | `apps/portal/src/app/admin/settings/auth/actions.ts` |
| 22 | `apps/portal/src/app/admin/settings/cron/actions.ts` |
| 21 | `apps/portal/src/app/admin/settings/questionnaire/actions.ts` |

### Neither (usually leave alone)

| Lines | Path |
| ---: | --- |
| 263 | `apps/platform/src/app/orgs/[orgId]/settings/actions.ts` |
| 213 | `apps/platform/src/app/orgs/[orgId]/migration/connect-action.ts` |
| 163 | `apps/platform/src/lib/migration-source.ts` |
| 113 | `apps/portal/src/app/admin/settings/queues/actions.ts` |
| 105 | `apps/platform/src/lib/migration-mapping-types.ts` |
| 103 | `apps/platform/src/app/orgs/[orgId]/integrations/webhooks-actions.ts` |
| 102 | `apps/portal/src/app/admin/documents/[id]/page.tsx` |
| 94 | `apps/platform/src/app/orgs/[orgId]/billing/actions.ts` (removed 2026-12-25, platform billing deleted) |
| 73 | `apps/portal/src/app/admin/settings/givebutter-widgets/widget-form.tsx` |
| 68 | `apps/portal/src/app/member/settings/account/actions.ts` |
| 65 | `apps/platform/src/lib/migration-types.ts` |
| 64 | `apps/portal/src/app/admin/settings/givebutter-widgets/widget-table.tsx` |
| 29 | `apps/auth/src/app/login/actions.ts` |
| 29 | `apps/portal/src/app/admin/shifts/actions.ts` |
| 27 | `apps/portal/src/server/server-actions.ts` |
| 18 | `apps/platform/src/app/sign-out/actions.ts` |
| 15 | `apps/platform/src/components/platform-nav-actions.ts` |

## Suggested order of attack

1. **PLA-1004 slice A** — delete clearly stubbed/frozen routers with no unique logic (start: `contacts`, `calendar`, `integrations`, `email` stubs, `account`) after re-running consumer greps.
2. **PLA-1003 slice A** — extract from largest **mixed** portal files: `admin/applications/actions.ts`, `admin/members/actions.ts`, `member/onboarding/actions.ts`, `admin/payments/actions.ts`.
3. **PLA-1003 slice B** — convert top **db-touching** portal actions (shifts CRUD, documents, accounts, member-tags) to portal-data modules.
4. **PLA-1005** — add a hookify/CI guard against new files under `services/api/src/trpc/routers/` gaining procedures without an ADR exception.

## Regenerating this inventory

Re-run the consumer greps above, then classify `"use server"` files by whether they
import `@playa-os/portal-data` and/or `@playa-os/db` / `db/schema`. Update the tables
when counts drift materially before starting a PLA-1003 / PLA-1004 slice.
