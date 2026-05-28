# Org Admins management at the platform level — design

**Date:** 2026-05-28
**Status:** Approved (brainstorming)
**Scope:** Slice 1 of moving org-level administration from the camp portal to the platform console. This spec covers **admin/account management only** (invite admins, change roles, demote, remove). Org identity/branding settings, platform account settings, member roster, billing, and custom domain are explicitly out of scope and get their own specs.

## Background

`apps/platform` (`app.playaos.app`) is the org-management console; `apps/portal` (`{slug}.playaos.app`) is the per-camp operational portal. Today, "who can administer the org" lives in the portal (`/admin/settings` → Role Management → `/admin/members`, plus `/admin/settings/teams`). Managing admins/accounts is an org/account concern, not a camp-operational one, so it belongs at the platform level.

The platform's org pages are currently stubs: `/orgs/[orgId]` (detail), `/orgs/[orgId]/settings`, and `/settings` (platform account) are all TODO. There is **no** org-admin management surface anywhere in the platform.

The backend is partly built: `services/api/src/trpc/routers/profiles.ts` already exposes admin procedures `list`, `invite`, `updateRole`, `updateStatus`, `delete` (ported from the portal's `admin/members/actions.ts`), with member/admin cap gates. The existing `invite` procedure creates the **DB profile only** — it does not provision a Supabase user or send any invite email (the comment says provisioning is "handled by the auth app/import flows", but nothing currently triggers it for a net-new admin).

`apps/auth` (Supabase Auth) is the account source. It already exposes a token-guarded admin endpoint pattern (`POST /api/admin/oauth/clients`, Bearer `AUTH_ADMIN_API_TOKEN`, wrapper `lib/supabase/oauth-admin.ts`) — but no user-invite endpoint. Profiles are per-org (`profiles` unique on `(clerk_user_id, org_id)`), linked to a Supabase user via `supabase_user_id`, with an email-match fallback on first sign-in.

## Decisions (from brainstorming)

1. **Scope:** full admin lifecycle — invite by email, change role (admin ↔ super_admin), demote to member, remove from org.
2. **Who can manage:** an org's own super_admins (self-service) + (deferred) PlayaOS staff. **The PlayaOS-staff cross-org path is deferred** to a later slice; this slice ships self-service only.
3. **Invite → account:** platform → API creates a per-org `profiles` row (`status="invite_sent"`) → API calls a new apps/auth admin endpoint that runs Supabase `inviteUserByEmail`. Link `supabase_user_id` immediately if the email already has a Supabase user, otherwise on first sign-in via the existing email-match fallback.
4. **Remove semantics:** two distinct actions — **Demote** (role → `member`, profile kept) and **Remove from org** (delete the profile). Both blocked when the target is the last `super_admin`.

## Approach

**Reuse the `profiles` tRPC router + add the Supabase invite + build the platform UI** (chosen over a new dedicated `orgAdmins` module, which would duplicate list/role/delete, and over platform→db server actions, which violate the platform→api-client + RLS pattern).

## Components

### Platform UI — `/orgs/[orgId]/admins`
- Server component: load the org's admins (role ∈ {admin, super_admin}) + pending invites (status="invite_sent") via the API.
- Sections: **Admins** table (name, email, role select, status badge, Demote, Remove), **Pending invites** (email, resend, revoke), **Invite admin** form (email, first/last, role).
- Component-action prop pattern: the page wires API-backed actions into client components for isolated unit tests.
- Add an "Admins" link/tab on the `/orgs/[orgId]` detail page (next to Settings / Integrations).

### API — `services/api` profiles router (reuse + extend)
- `list` — already exists; call with a role filter for admins/super_admins, plus a query for `status="invite_sent"`.
- `invite` — extend to: set `status="invite_sent"`, then call the apps/auth invite endpoint (see below); on email already registered, link `supabase_user_id`. Keep the existing member/admin cap gate + dup-check under the org lock.
- `updateRole` — already exists; add the last-super_admin guard before demotion/role change away from super_admin.
- `delete` — already exists; add the last-super_admin guard.
- New helper `assertNotLastSuperAdmin(tx, orgId, targetProfileId)` — counts active super_admins in the org and throws `ValidationError` if removing/demoting the target would leave zero.
- **Authz:** per decision 2, **admins are managed by super_admins**, not by other admins. The shared `invite`/`updateRole`/`delete` procedures keep `adminProcedure` (the portal still lets admins manage *members*); but every **admin-targeting** action exposed by this feature — inviting someone as admin/super_admin, changing an admin's role, granting super_admin, demoting, or removing an admin — requires the caller to be a **super_admin** of that org. Enforce with a `superAdminProcedure` (or an explicit `ctx.role === "super_admin"` assertion) on the platform-facing paths; non-super_admin → `ForbiddenError`.

### apps/auth — new user-invite admin endpoint
- `POST /api/admin/users/invite` — Bearer `AUTH_ADMIN_API_TOKEN` (mirror `oauth/clients/route.ts`). Body: `{ email, redirectTo? }`.
- Wrapper `apps/auth/src/lib/supabase/user-admin.ts` → `supabase.auth.admin.inviteUserByEmail(email, { redirectTo })` using `SUPABASE_SECRET_KEY` server-side only.
- Returns `{ userId }` when Supabase created/returned the user (so the API can link `supabase_user_id` immediately), or a clear error.

## Data flow

1. **Invite:** UI submits {email, firstName, lastName, role} → API `invite` → (under org cap-gate lock) dup-check, insert profile `status="invite_sent"` → call apps/auth `/api/admin/users/invite` → on success, if a Supabase userId is returned, set `profiles.supabase_user_id`; else leave for email-match on first sign-in.
2. **Accept:** invited user clicks the Supabase invite link → signs in at `auth.playaos.app` → existing portal/login flow links `supabase_user_id` to the per-org profile by email; status transitions `invite_sent` → `active` on first authenticated load (reuse existing activation).
3. **Change role:** UI role select → API `updateRole` (super_admin-only) → `assertNotLastSuperAdmin` when moving away from super_admin.
4. **Demote:** API `updateRole` to `member` → `assertNotLastSuperAdmin`.
5. **Remove:** API `delete` → `assertNotLastSuperAdmin`.

## Data model

No schema change. Reuse `profiles.role` (member|admin|super_admin) and `profiles.status` — use the **existing allowed value `invite_sent`** for pending (the `profiles_status_check` constraint permits: registered, pending, invite_sent, interview_scheduled, interviewed, approved, waitlisted, active, rejected, inactive — **not** `invited`/`invite_failed`). `supabase_user_id` links on accept. On Supabase invite failure, **roll back the just-created profile** (delete it in the same flow) rather than introduce a new status — avoids both a silent half-invite and a constraint change.

## Error handling

- **Caps:** member/admin cap gates already enforced in `invite` (unchanged).
- **Duplicate email in org:** `ConflictError` (existing).
- **Last super_admin:** `ValidationError` from `assertNotLastSuperAdmin` on demote/role-change/remove.
- **Supabase invite failure:** roll back (delete) the just-created profile in the same flow and surface the error to the UI (the admin can retry) — do not leave a silent half-invite, and do not add a non-allowed status value.
- **Authz:** non-super_admin attempting a super_admin-only action → `ForbiddenError`.

## Testing

- **API (tRPC):** `invite` creates the profile + calls the auth endpoint + respects the cap gate; `updateRole`/`delete` enforce `assertNotLastSuperAdmin`; super_admin-only authz.
- **apps/auth:** `/api/admin/users/invite` rejects missing/invalid Bearer; calls `inviteUserByEmail` with the right args (Supabase admin mocked).
- **Platform UI:** invite form + table actions via actions-as-props (`vi.fn()`); last-super_admin disables Demote/Remove on the sole super_admin row.

## Out of scope (separate specs)

- Org identity/branding settings (`/orgs/[orgId]/settings`).
- Platform account settings (`/settings` — email/password/sessions/delete).
- Member roster management at the platform level.
- Billing/plan + custom domain.
- PlayaOS-staff cross-org admin management (deferred; needs a platform-staff capability model).

## Constraints respected

- Reserved-subdomain list lives in three files (not touched here — no slug editing in this slice).
- Per-org profile uniqueness + the `createOrg` super_admin-seed precedent guide the invite/link flow.
- Auth is mid Clerk→Supabase migration; this slice provisions accounts via apps/auth (Supabase), aligning with the canonical account source.
- Platform mutates via the API layer (tRPC/api-client), not direct db writes.
