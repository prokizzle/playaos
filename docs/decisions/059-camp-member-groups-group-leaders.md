# 059. Camp member groups + group leaders

**Status:** Accepted (foundation = PLA-969; feature tracked under the "Camp member groups + group leaders" project)

**Date:** 2026-07-27

## Context

Camps often onboard members as a **unit** — a household, an RV, a crew that arrives together. Today every one of those people is a separate point of ingest (each applies/is-invited individually), a separate point of contact (admins chase each for logistics), and a separate actor (each signs themselves up for shifts). We want a **group leader** who is admin *of their group only* and can, on behalf of their members: (1) manage their logistics/contact info, (2) sign them up for shifts, (3) ingest/invite them. Goal: collapse N members' actions into one leader.

Two load-bearing design questions:

1. **Where does the grouping live** — reuse `shelters`/`shelter_assignments`, or new tables?
2. **How does a leader get scoped power** over their members without becoming a camp-wide admin?

## Decision

**1. A new, orthogonal grouping: `member_groups` + `member_group_members`** — *not* overloaded shelters.

`shelters` model **physical lodging** (rv/tent/pod, amperage, `max_occupants`, map coordinates, year-scoped). A crew is a **social/administrative** unit: it may span multiple shelters or share one RV, and the person who should manage profiles + shifts (the leader) is not necessarily the shelter owner or the RV dues payer. Folding delegated-admin into shelters would conflate two independent axes (SoC/SRP). The new tables are org-scoped with the same SELECT-only RLS pattern as every tenant table (`org_id = current_org_id()`); writes go through the privileged RLS-bypassing client (ADR-013). A profile is an **active** member of at most one group per org (partial unique index) so "who leads this member" is unambiguous.

**2. Leadership is RELATIONAL, enforced in code — not a CASL role and not a per-instance CASL condition.**

The leader keeps their base `member` role. Every on-behalf write is gated by a single domain primitive, `assertLeadsGroupContaining(leaderProfileId, targetProfileId, orgId) → groupId | ForbiddenError` in `@playa-os/portal-data`, which resolves the group the actor leads and verifies the target is an active member of it. This mirrors the existing "resolve context, then authorize in the domain function" pattern (`requireOrgContext` + guards like `transitionApplicationForOrg`). Camp admins/super_admins retain manage-everything through their existing abilities and override at the call site.

We rejected a camp-wide `group_leader` **role** (leadership is a relationship to *specific* members, not a global capability; roles also sync into the access-token JWT claims that RLS reads — a relational fact doesn't fit a single claim) and rejected per-instance CASL **conditions** on the `Member` subject (org_abilities are flat per-role rules; threading a `groupId` condition through every Member check is heavier and less legible than one relational assertion).

## Consequences

- **Reuses existing rails.** Ingest reuses `createMemberForOrg` (creates an `invite_sent`, `supabase_user_id`-null profile that does **not** count against the member cap until activation) + `enqueueInviteEmail`. Shift-on-behalf reuses the existing signup guards (active status, eligibility vs the *member's* arrival/departure, capacity, dup) and the **already-present** `shift_signups.signed_up_by_user_id` column and CASL `signup` action — the only change vs self-signup is the actor (`user_id` = member, `signed_up_by_user_id` = leader) plus the leader-authz gate. Roughly 80% of the shift-on-behalf plumbing and 100% of the ingest pipeline already exist.
- **Invariants preserved:** member cap (enforced at activation), shift capacity/eligibility, org RLS scoping, active-year gating, and identity fields (`role`/`status`/`email`/`supabase_user_id`) remain admin-only — leader profile edits are limited to a logistics/contact field allowlist (Slice 3). Members keep full self-service; leader powers are **additive**.
- **No RLS/JWT-claim churn.** Because leadership isn't a role, the `custom_access_token_hook` and RLS policies are untouched; the security boundary is the DB-relationship check on every write.
- **Delivered in slices** (each independently mergeable): S1 foundation (this ADR — tables + RLS + `assertLeadsGroupContaining`), S2 ingest, S3 profile management (field allowlist), S4 shift on-behalf, S5 leader dashboard + member notifications.

## Alternatives considered

- **Reuse `shelters` as the group** — rejected: conflates physical lodging with social/admin grouping; leader ≠ shelter owner; shelters are year-scoped and lodging-shaped.
- **A `group_leader` CASL role** — rejected: leadership is relational, not a global capability, and doesn't fit the role→JWT-claim→RLS pipeline.
- **Per-instance CASL conditions on `Member`** — rejected: heavier and less legible than one relational domain assertion given flat `org_abilities` rules.
