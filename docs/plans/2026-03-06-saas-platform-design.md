# SaaS Platform Design — Camp Management for Burning Man & Beyond

**Date:** 2026-03-06
**Status:** Approved for implementation planning

---

## Vision

A multi-tenant SaaS platform for Burning Man ecosystem organizations — theme camps, art cars, mutant vehicles — with enough flexibility to serve broader festival and community use cases. Burning Man-native, not Burning Man-exclusive.

The product differentiator: editing feels like Squarespace, not a CMS. No side panels, no separate studio, no mental model of "documents." Click on anything, edit it in place.

**Beta users:** One Burning Man theme camp, one art car collective.

---

## Architecture Overview

Three surfaces, one Next.js deployment, one Clerk tenant:

```
wafflecamp.com              → Marketing site (public)
app.wafflecamp.com          → Platform dashboard (billing, org setup, multi-org)
{slug}.wafflecamp.com       → Org portal (member-facing + admin-facing)
{custom}.com                → CNAME alias → same as slug portal
```

**One identity, multiple contexts.** A camp owner logs in once. They manage billing at `app.`, they run their camp at `{slug}.`. Same Clerk account, same session, different surfaces.

---

## Subdomain Routing

**DNS:** Wildcard `*.wafflecamp.com` → Vercel project. Vercel wildcard domain handles certs automatically for `*.wafflecamp.com`. Custom domains provisioned via Vercel API on CNAME verification.

**Middleware logic:**

```ts
const subdomain = extractSubdomain(host)

if (subdomain === 'app')  → platform dashboard
if (subdomain === null)   → marketing site
else {
  const org = await getOrgBySlugOrDomain(subdomain, host) // cached at edge
  if (!org) → 404 "Camp not found"
  // inject orgId + built CASL ability into request context
}
```

**Custom domain resolution:** `organizations.custom_domain` column. Middleware checks `host` against both `{slug}.wafflecamp.com` and `custom_domain`. Same org, same portal.

**Performance:** Slug → orgId lookup cached via `unstable_cache` with long TTL. Invalidated on org slug/domain update.

**Reserved slugs:** `app`, `www`, `api`, `studio`, `status`, `docs`, `help`, `admin` — blocked at registration.

---

## Org Registration & Onboarding

**Entry point:** `wafflecamp.com` → "Register your camp" → Clerk signup → redirect to `app.wafflecamp.com/onboarding`

**3-step wizard:**

1. **Pick your preset** — Visual cards: "Burning Man Theme Camp", "Art Car Collective", "Mutant Vehicle", "Festival Camp", "Other". Each card shows enabled feature chips.
2. **Name + slug** — Org name, auto-suggested slug (editable), live availability check. Preview: `yourslug.wafflecamp.com`.
3. **Confirm capabilities** — Shows exactly what's enabled and disabled for chosen preset. "You can customize this later."

**On submit:**
- Create Clerk Organization, add owner as `org:super_admin`
- Insert `organizations` row: `clerk_org_id`, `slug`, `preset`, `plan: "free"`, `features` JSONB seeded from preset template
- Seed `org_abilities` rows from preset role templates
- Seed `org_content` rows from preset content defaults
- Redirect → `{slug}.wafflecamp.com/admin` (owner lands as super admin, no second login)

---

## Platform Dashboard (`app.wafflecamp.com`)

Scoped to org owners. Supports owning multiple orgs (one person can run a theme camp and an art car).

**Sections:**
- **Org switcher** — lists all orgs the user owns, quick switch
- **Billing** — subscription plan, invoices, upgrade/downgrade
- **Org settings** — name, slug, CNAME config, branding (logo, colors)
- **Preset & features** — change org type, toggle individual features (within plan limits)
- **Danger zone** — delete org, transfer ownership

**CNAME setup flow:** Owner enters `portal.theircamp.com` → shown DNS instructions (CNAME target + TXT verification record) → we poll for verification → Vercel API provisions cert → portal becomes accessible at custom domain.

---

## CASL Permission Architecture

Two distinct layers, both using `@casl/ability`:

### Layer 1 — Org Capability Abilities (platform-level)

Stored as `features` JSONB on `organizations`. Seeded from preset at registration. Editable by platform admins only.

```ts
// Preset: "Burning Man Theme Camp"
can('access', 'ShelterManagement')
can('access', 'ShiftScheduling')
can('access', 'DuesPayments')
can('access', 'ApplicationWorkflow')
can('access', 'KitchenManagement')
cannot('access', 'VehicleRegistration')

// Preset: "Art Car Collective"
can('access', 'VehicleRegistration')
can('access', 'CrewManagement')
can('access', 'ShiftScheduling')
can('access', 'DuesPayments')
cannot('access', 'ShelterManagement')
cannot('access', 'ApplicationWorkflow')
cannot('access', 'KitchenManagement')
```

### Layer 2 — Within-Org Role Abilities (portal-level)

Stored in `org_abilities` table. Seeded from preset, customizable per org by super admins.

Roles: `super_admin`, `admin`, `member`, `applicant`, `content_editor`

`content_editor` is orthogonal to admin roles — someone can be a content editor without being an admin, or both.

```ts
// role: "member" in a theme camp
can('read', 'Shift')
can('signup', 'Shift')
cannot('manage', 'Shift')
can('read', 'Directory')
can('read', 'Document')
cannot('manage', 'Document')

// role: "content_editor"
can('edit', 'OrgContent')
can('edit', 'EmailTemplate')
cannot('manage', 'Member')
cannot('manage', 'Payment')
```

### Runtime

Middleware builds the ability for each request:
1. Resolve org from subdomain → get `features` JSONB (Layer 1)
2. Get user's role in this org → get `org_abilities` rows (Layer 2)
3. Compose final ability: org capabilities gate what features exist, role abilities gate what the user can do within those features

```ts
// Server
const ability = await getAbility(orgId, userId)

// Client
const { can } = useAbility()
if (can('access', 'ShelterManagement')) { ... }
```

Portal nav items, page access guards, and API routes all check the same ability instance.

---

## CMS & In-Page Editing

**No Sanity.** All content stored in Neon. Rich text via Tiptap (MIT, open source).

### Schema

```sql
-- Structured content (plain fields)
org_content (
  org_id, key, value_text, value_rich (jsonb),
  updated_by, updated_at
)
-- e.g. key: "hero_title", "about_body", "join_cta_text"

-- Email templates (per org, per event type)
email_templates (
  org_id, template_key, subject, body_rich (jsonb),
  is_active, updated_by, updated_at
)
-- Falls back to platform default template if no org override
-- template_key: "member_approved", "payment_received", etc.
```

### In-Page Editing UX

Designed for Squarespace/GoDaddy users — no separate CMS, no side panels, no "studio" URL.

- Pencil icon appears on hover over any editable zone (visible to `content_editor` role only)
- Click → field becomes editable inline. Tiptap activates for rich zones. Plain input for simple text.
- Auto-save on blur — "Saved ✓" toast. No save button.
- Reorderable content blocks on public landing page via drag handle
- Changes visible immediately via optimistic update

### Email Template Editor

- Lives at `{slug}.wafflecamp.com/admin/content/emails`
- Tiptap with custom merge tag extension — type `{{` → dropdown of available variables (`{{member_name}}`, `{{camp_name}}`, `{{payment_amount}}`, etc.)
- Live preview panel renders email with real member data
- "Send test email" button
- Falls back to platform default if org hasn't customized

---

## Database Changes Required

```sql
-- organizations (already exists, add columns)
ALTER TABLE organizations ADD COLUMN preset text;
ALTER TABLE organizations ADD COLUMN custom_domain text UNIQUE;
ALTER TABLE organizations ADD COLUMN features jsonb DEFAULT '{}';
ALTER TABLE organizations ADD COLUMN plan text DEFAULT 'free';
ALTER TABLE organizations ADD COLUMN plan_expires_at timestamptz;

-- new: within-org role abilities
CREATE TABLE org_abilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES organizations(id),
  role text NOT NULL,
  action text NOT NULL,        -- 'read', 'manage', 'access', etc.
  subject text NOT NULL,       -- 'Shift', 'Directory', etc.
  conditions jsonb,            -- optional CASL conditions
  inverted boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);

-- new: content storage
CREATE TABLE org_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES organizations(id),
  key text NOT NULL,
  value_text text,
  value_rich jsonb,
  updated_by uuid REFERENCES profiles(id),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (org_id, key)
);

-- new: email templates
CREATE TABLE email_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES organizations(id),
  template_key text NOT NULL,
  subject text NOT NULL,
  body_rich jsonb NOT NULL,
  is_active boolean DEFAULT true,
  updated_by uuid REFERENCES profiles(id),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (org_id, template_key)
);
```

---

## Implementation Phases

### Phase 1 — Platform Shell
- Subdomain routing middleware
- `app.wafflecamp.com` platform dashboard (billing stub, org settings, CNAME)
- Org registration wizard (Clerk org creation + DB seeding)
- Multi-org switcher

### Phase 2 — CASL Integration
- `@casl/ability` installed and wired into middleware
- Preset definitions for Theme Camp + Art Car (beta users)
- `org_abilities` table + seeding
- Portal nav + page guards using ability checks
- `content_editor` role

### Phase 3 — CMS & In-Page Editing
- `org_content` + `email_templates` tables
- Tiptap integration
- In-page editing overlays on public portal page
- Email template editor with merge tags + preview

### Phase 4 — Beta Launch
- Theme Camp preset: fully mapped to existing features
- Art Car preset: scoped feature set
- Invite beta orgs, provision subdomains
- Billing integration (Stripe)

---

## Open Questions

- **Product name** — is "wafflecamp" the SaaS brand or a placeholder?
- **Pricing tiers** — deferred, but needs to be decided before Phase 4
- **Billing provider** — Stripe assumed, not yet integrated
- **Marketing site** — needs redesign for SaaS audience; current site is camp-specific
- **Sanity removal** — current marketing site uses Sanity; migrate to Tiptap/Neon or keep Sanity for marketing only?
