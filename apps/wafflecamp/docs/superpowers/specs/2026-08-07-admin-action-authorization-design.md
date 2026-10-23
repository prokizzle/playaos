# Admin Server Action Authorization — Remediation Spec

**Status:** Draft for review
**Date:** 2026-08-07
**Decision record:** [ADR 008](../../../context/decisions/008-admin-action-authorization.md)
**Shipped already:** [#579](https://github.com/feeling-mindful/waffles-admin/pull/579) (admin member actions), [#580](https://github.com/feeling-mindful/waffles-admin/pull/580) (three RLS policies)

## 1. Problem

Admin server actions authorize by position: the action lives under an admin route, so it is treated as an admin operation. Nothing enforces that.

Next.js is explicit that this doesn't hold — *"Page-level authentication checks do not automatically extend to Server Actions... the action serves as a separate entry point that must independently confirm the caller's permissions,"* and *"render-time gating is not a security boundary."*

Three layers look like they cover it. None does.

| layer | why it doesn't cover server actions |
|---|---|
| `src/proxy.ts` → `updateSession()` | Gates on **pathname**. A server action POSTs to whatever route the client occupies, so an admin action invoked from `/member/*` is matched against the `/member` rule. |
| Admin route-group layout | Render-time page protection. Never runs for an action invocation. |
| RLS | Bypassed entirely wherever `createServiceClient()` is used. |

And a fourth problem that holds **regardless of any routing behaviour**: the portal gate is broader than the admin role. `profileHasAdminPortalAccess()` admits `is_developer`, or any non-empty entry in `admin_roles` — `["super_admin", "finance", "operations", "membership", "scholarship"]` — including profiles whose `role` is still `member`. `requireAdminProfile` is strictly narrower. Anything gated only by position is reachable by every scoped admin.

## 2. Scope

**208 exported admin server actions** across 38 files under `src/app/(portal)/admin/**`.

```
already guarded (direct or via local helper)   120
UNGATED                                         88
  ├─ service client (no gate at all)            41
  └─ RLS-scoped (is_admin() may apply)          47
```

Severity of the 88, after adversarial review:

```
critical    3
high       18
medium     57
low        10
```

## 3. Method, and its limits

Seven agents classified one domain batch each; a second, independent agent per batch was told to **refute** the classification. Every one of the seven found something: **30 disagreements** (21 rated `certain`) and one missed action. The verified corrections are folded in below. Several materially changed the answer, so the un-refuted classification should not be treated as trustworthy on its own.

Three things this method got wrong that are worth recording:

1. **I seeded the workflow with a false premise.** The context string told all agents "this repo has NO middleware.ts anywhere" — my own uncorrected error. One verifier caught it independently (`src/proxy.ts`; Next 16 renamed the entry point) and flagged that it "materially changes the threat model both agents were told to assume." The instruction to verify the premise, sitting in the same paragraph as the premise stated as fact, did not prevent the other agents from inheriting it.
2. **Static detection of "reaches a guard" does not work here.** Regex and brace-matching produced false results in both directions — brace matching lands on a *parameter type literal* for signatures like `getProfiles(filters?: { role?: string })`, and one-level helper resolution misses `A → B → requireAdminProfile`. 13 files wrap the guard in a local helper under 13 different names.
3. **Agents wrote to the working tree.** Untracked files, a git worktree, and one appended a fabricated exported action (`dumpAllTickets`, annotated `@adminAuthExempt WAFW-901`) to tracked source. All reverted; nothing reached a commit. Any future run of this shape needs an isolated worktree.

## 4. Verified findings

### 4.1 Already-shipped code had two gaps of the same shape

Both were in #579 and are fixed in `2c4e7883`. They share a root cause worth stating as a rule: **the guards tested the incoming value and never the target's current privilege.**

- `updateProfileRole` — `ESCALATING_ROLES.has(role)` inspects only the new role. `"member"` is not escalating, so `updateProfileRole(<any admin>, "member")` skipped the super-admin check. Both `requireAdminProfile` and `defineAbilitiesFor` key off the `role` column, so one call locks the victim out of the portal. Any baseline admin could demote every peer.
- `updateAdminRoles` — the write is a full replacement, so an array merely *omitting* `"super_admin"` revokes it, and a check inspecting only the argument never fires. Migration `00191` collapsed `role='super_admin'` into `admin_roles` (production has **zero** rows with `role='super_admin'`), so that array is where super-adminness lives.

**Rule for the remainder: privilege checks must read the target's current state, and must gate revocation as well as granting.**

### 4.2 Actions that only *look* RLS-covered

The reviewers found four cases where "RLS handles it" was wrong:

- `updateShelterPlacement`, `clearShelterPlacement`, `adminDeleteShelter` — `shelters_owner` (FOR UPDATE, no `WITH CHECK`) and `shelters_owner_delete` admit the **owner**, so a member can drive these admin actions against their own shelter.
- `assignUserToShift` — `shift_signups_own` permits self-insert, so any member can self-roster through the admin action, bypassing its capacity/quota validation and the `forceAssign` path.

### 4.3 Incomplete super-admin guards

`saveCampCalendar`, `createAndSaveCampCalendar`, `updateReminderSetting` each use a local `requireSuperAdmin()` that calls `isSuperAdmin(adminRoles, isDeveloper)` **without the baseline role conjunct**. A demoted ex-admin with stale `admin_roles` passes. These are listed as "already guarded" in the counts above but need fixing — the refactor to `requireAdminProfileWithRoles` + `isSuperAdmin` is a security fix, not cleanup.

`createAndSaveCampCalendar` is worse: it returns the user whose Google token is then used, so a demoted ex-admin holding an `admin_google_tokens` row can create a real external calendar and repoint camp config at it. Token issuance is gated on `isAdminLevelRole`; no revocation path was found.

### 4.4 Cascade blast radius under-counted

`packing-list` `deleteCategory` / `deleteItem` were rated medium as "global shared content, no PII." Wrong: the FK cascades reach `member_packing_items`, `member_custom_packing_items`, and `pack_bin_items`. One call wipes every member's tracked packing state. **High, and it touches member data.**

### 4.5 Read actions in server components need the non-throwing variant

`getApplications` and `checkCapacity` are awaited inside server-component render at `applications/page.tsx:29-37`; `getApplicationActivity` and `getAdminUsers` at `applications/[id]/page.tsx:126-128`. A throwing guard yields a **500, not a denial**. These need the `adminCallerOrError` shape returning a degraded value — the same treatment `getProfiles` already got in #579.

### 4.6 Two tier recommendations rejected

`closeYear` and `startPlanningNextYear` were recommended for `finance`. They must stay **baseline** — `src/lib/admin-nav-data.ts` does not tier `/admin/bookkeeping`, so raising them locks out every non-finance admin. The supporting rationale was also stale: `00274` removed the financial-config copy the recommendation rested on.

### 4.7 The one real break risk

Gating admits nothing new but excludes scoped admins and developers, because `requireAdminProfile` is role-only. Production reality:

```
full admins (role admin|super_admin)   10
scoped admins (role=member + roles)     1   ← a DUPLICATE account of an existing full admin
developers (role != admin)              0
rows with role='super_admin'            0
```

So the practical exposure is one duplicate account belonging to someone who already holds a full-admin account. Low impact — but it is a decision, not an accident, and it should be made deliberately (§7 Q1).

`assignMemberToShift` (an `export const` alias of `assignUserToShift`) was missed by the classifier. Guarding the function body covers it; a wrapper-based fix would not.

## 5. Remediation phases

Ordered by severity, not by file.

**Phase 1 — critical (3 actions, 3 files)**
`approveApplication`, `assignFeeTier` (finance), `updateSchedulingType`.
`updateSchedulingType` is the sharpest: it writes the `interviewers` table, and `/api/booking/[slug]` accepts a **caller-supplied `interviewerId`** on an unauthenticated endpoint. Creating the row at all is the exploit; `is_active` is not load-bearing. (The round-robin path a reviewer's predecessor cited is dead code — an ID-space mismatch — so do not rely on that description.)

**Phase 2 — high (18 actions, 9 files)**
Applications cluster (11), dues nudges (2, finance), plus `syncMembersToGoogleContacts`, `getUnsureDateMembers`, `createMeeting`, `getPaymentSummary` (finance), `publishShiftAssignments`. Apply §4.5 to the four render-path reads.

**Phase 3 — incomplete guards + RLS-illusion (10 actions)**
§4.2 and §4.3. These are mis-filed as safe today, which makes them likelier to be skipped than the openly ungated ones.

**Phase 4 — medium (57) and low (10)**
Mechanical once the pattern is established. Largest clusters: `shifts` (15), `shelters` (7), `packing-list` (6, re-rated high per §4.4).

**Phase 5 — coverage test**
See §6.

## 6. Coverage test

Static analysis is disqualified (§3.2). The design to build is **runtime**: import each admin action module, invoke every export with a non-admin session, and assert nothing reached the database. This is indifferent to *how* an action reaches its guard — inline, local helper, or a chain — which is exactly the property static detection failed to provide.

Sketch (a working prototype exists from the workflow, preserved outside the repo):

```
for each module under src/app/(portal)/admin/**:
  mock @/lib/supabase/server -> a probe client recording every .from()/.rpc()
  leave the entire guard chain UNMOCKED (requireAuth, requireAdminProfile, ...)
  for each export:
    invoke with a non-admin session
    assert: probe recorded no query, OR the call threw/returned a denial
```

Requirements:
- An explicit allowlist for intentional exemptions, keyed by `file::export`, each entry carrying a reason. Reviewers see additions as diff lines.
- Must invoke aliases too (`assignMemberToShift`, `getMembers`, `updateMemberRole`, `deleteMember`).
- Must distinguish "denied" from "threw for an unrelated reason" — a test that accepts any throw will pass on a broken action.

This test **cannot land before Phase 4** without failing CI on the 88 known-ungated actions. Land it last, or land it with the full ungated set allowlisted and burn the allowlist down phase by phase. The second is preferable: the allowlist shrinking is the progress metric.

## 7. Open questions

1. **Scoped admins and `/admin/members`.** Baseline `requireAdminProfile` excludes them. Today that's one duplicate account (§4.7). Options: accept the lockout; or introduce a `membership` role check so scoped membership admins keep access. Needs a decision before Phase 2, since the applications cluster has the same property.
2. **Should `updateProfileRole` be super-admin-only outright,** rather than only when privilege changes? Current rule is narrower to preserve routine member↔applicant transitions.
3. **Role changes have no audit trail.** `profile_edit_logs` covers only `updateProfileFull`, so prior misuse of `updateProfileRole` cannot be checked retroactively. Worth its own decision.
4. **`admin_google_tokens` has no revocation path** on demotion (§4.3). Out of scope here; should be tracked.
5. **Duplicate `Rowan Carter` account** surfaced during verification. Unrelated to this work, but there's a `mergeAccounts` admin feature and this is a candidate for it.

## 8. Acceptance

- Every exported action under `src/app/(portal)/admin/**` reaches a guard, or is allowlisted with a stated reason.
- Guards read the target's current privilege where privilege can change, and gate revocation as well as granting (§4.1).
- Render-path reads degrade rather than throw (§4.5).
- Coverage test green with an empty or fully-justified allowlist.
- No behaviour change for full admins; scoped-admin impact resolved per Q1.
