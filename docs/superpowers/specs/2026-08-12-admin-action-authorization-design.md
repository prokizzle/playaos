# Admin Server Action Authorization — Remediation Spec

**Status:** Accepted (ADR-077); Phase 1 code not started
**Date:** 2026-08-12
**Decision record:** [ADR-077](../../decisions/077-admin-server-action-authorization.md)
**Linear:** [PLA-1070](https://linear.app/feelingmindful/issue/PLA-1070)
**Parity source:** waffles-admin #581 (`deab4e95`) — adapted inventory; do not copy waffles paths/counts
**Already shipped (related):** [PLA-1057](https://linear.app/feelingmindful/issue/PLA-1057) — member privilege mutations + `requireFullAdminContext`

## 1. Problem

Admin server actions authorize by position: the file lives under
`apps/portal/src/app/admin/**`, so the operation is treated as admin-only.
Nothing enforces that for Server Action invocations.

Next.js: page-level authentication does not automatically extend to Server
Actions; render-time gating is not a security boundary.

| Layer | Why it does not cover Server Actions |
|---|---|
| `apps/portal/src/middleware.ts` | Session + org host. Does not authorize the target action. |
| `apps/portal/src/app/admin/layout.tsx` | `requireAdminContext()` at **render** time only. |
| RLS | Bypassed by `dbAdmin`, the usual admin write client. |

Additionally, `requireAdminContext` admits scoped admins (`adminRoles` /
`isDeveloper` with `role=member`). Full-admin-only operations need
`requireFullAdminContext` (PLA-1057). Role grant/demote needs super admin.

## 2. Scope

Exported async server actions under `apps/portal/src/app/admin/**/*actions*.ts`
(excluding `*.test.ts` / test harnesses).

Mechanical classification of **238** exports (2026-08-12 scan):

```
requireAdminContext / hasAdminRole in body     173
requireOrgContext only (any org member)         26
no in-body admin/org guard                      39
```

Caveats (same class of limits as waffles #581):

1. **Static detection is imperfect.** Local helpers that wrap a guard are not
   always resolved; some of the 39 "none" rows may be gated indirectly
   (e.g. scholarships wrappers). Phase 2 must verify each before changing.
2. **False confidence the other way.** An action can call `requireOrgContext`
   and still be dangerous — that is the **org_only** class below.
3. Do not trust a one-line regex CI check without transitive resolution.

## 3. Inventory

Paths relative to `apps/portal/src/app/admin/`.

### 3.1 Org-only (`requireOrgContext` — Phase 1 critical)

Any authenticated profile in the org can invoke these; most use `dbAdmin`.

**Applications** (`applications/actions.ts`):

- `getApprovedCount`, `checkCapacity`, `getApplications`
- `sendInterviewInvite`, `approveApplication`, `rejectApplication`, `waitlistApplication`
- `assignInterviewer`, `markInterviewComplete`, `addRedFlag`, `addInterviewNote`
- `getAdminUsers`, `getActiveInterviewers`

**Payments** (`payments/actions.ts`):

- `recordManualPayment`, `recordRefund`, `getPaymentSummary`
- `assignFeeTier`, `applyDiscount`

**Settings / infra:**

- `settings/auth/actions.ts::updateAuthSignInSettings` (also checks `role === "super_admin"` after org context — keep super-admin, swap baseline to admin context)
- `settings/cron/actions.ts::updateCronRemindersEnabled`
- `settings/integrations/camp-calendar-actions.ts::{getCampCalendarConfig,saveCampCalendar,createAndSaveCampCalendar,getWritableCalendars}`
- `settings/queues/actions.ts::{getQueueMetrics,retryDlqMessage}`

### 3.2 No in-body guard (Phase 2 — verify then gate)

Candidates (may call local helpers; confirm before editing):

| Area | Exports |
|---|---|
| Scholarships | `createScholarship`, `createScholarshipFromForm`, `updateScholarshipStatus`, `markScholarshipExpired`, `markScholarshipUsed`, `deleteScholarship*`, `getScholarshipStats`, `refreshScholarshipsFromGivebutter` |
| Vendors | `createVendor`, `updateVendor`, `deleteVendor`, `createPayment`, `updatePayment`, `updatePaymentStatus`, `upsertVendorQuote` |
| Fee tiers | `updateFeeTier`, `createFeeTier`, `deleteFeeTier`, `updateTierEligibilityRules`, `createRvFeeTier`, `setFeeTierActive` |
| Add-ons / commitments | create/update/setActive/delete for both |
| Givebutter | `saveApiKey` |
| Bookkeeping | `activateYear`, `closeYear` |
| Other | `getDocumentDownloadUrl`, `sendWelcomeBroadcast`, `exportAllPackets`, `dismissOnboardingAction`, `getTemplateVariables`, `setMemberAddOnAttestation` |

### 3.3 Already baseline-admin (~173)

Treat as lower priority. Spot-check for **privilege** operations that need
`requireFullAdminContext` / super-admin (PLA-1057 pattern), and for money paths
that should add `hasAdminRole("finance")` where nav already tiers finance.

## 4. Phased remediation

### Phase 1 — Critical (unblock after ADR merge)

1. Replace `requireOrgContext` → `requireAdminContext` on all **applications**
   exports listed in §3.1 (reads and mutations).
2. Same for **payments** money writes / summaries in §3.1; add
   `hasAdminRole("finance")` where product intent is finance-only (confirm against
   admin nav gating before locking out scoped non-finance admins).
3. Camp calendar + queue DLQ + cron + auth settings: at least
   `requireAdminContext`; keep/strengthen super-admin where already intended.
4. Tests: mock both `requireOrgContext` and `requireAdminContext`; assert denial
   for plain members.

**Do not** change behaviour of legitimate scoped admins on pages they can
already open — `requireAdminContext` matches the layout gate.

### Phase 2 — High

Verify each §3.2 candidate. Gate confirmed ungated money/settings
(scholarships, vendors, fees, Givebutter key, bookkeeping year ops). Prefer
`requireAdminContext` + optional `hasAdminRole` over inventing new roles.

### Phase 3 — Medium

Remaining domains (documents download, export packets, content helpers, member
add-on attestation). Confirm blast radius (cascades, PII).

### Phase 4 — Reads in server components

Where server components await admin actions, a throwing `ForbiddenError` can
surface as a 500. Prefer returning a degraded `Result` / empty list for
**read** helpers used in RSC render (same idea as waffles `adminCallerOrError`).
Mutations may keep throwing.

### Phase 5 — Structural CI

Add a check (vitest or lint) that every `export async function` under
`apps/portal/src/app/admin/**/*actions*.ts` transitively reaches
`requireAdminContext` | `requireFullAdminContext` | `hasAdminRole`, with an
explicit allowlist for documented exceptions. Regex-only is insufficient
(ADR-077 § Decision 5).

## 5. Acceptance criteria (remediation epic)

- [ ] Zero `requireOrgContext`-only exports remain under `admin/**` for
      application/payment/admin-settings mutations and PII reads
- [ ] §3.2 list cleared or each entry documented as allowlisted with rationale
- [ ] Privilege grant/demote paths use super-admin / `requireFullAdminContext`
      (PLA-1057)
- [ ] Phase 5 CI check green on `main`
- [ ] Context Mesh + this spec updated when phases complete

## 6. Out of scope

- Dropping `dbAdmin` / rewriting RLS for all admin writes
- Granular CASL per action
- Audit log for role changes (separate issue)
- Implementing Phase 1–5 **in the ADR PR** (this document only)

## 7. Follow-up issues (suggested)

1. Phase 1: gate applications + payments org-only actions
2. Phase 2: verify and gate §3.2 money/settings
3. Phase 5: transitive CI coverage for admin action guards
