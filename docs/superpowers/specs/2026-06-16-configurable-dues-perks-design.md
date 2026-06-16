# Configurable Dues Perks + Contact Email

**Date:** 2026-06-16
**Status:** Approved design
**Scope:** `apps/portal`, `apps/platform`, `packages/db`

## Problem

The member "Pay Camp Dues" page (`apps/portal/src/app/member/pay-dues/page.tsx`)
hardcodes the original camp's perks and language:

- The "What Your Dues Cover" card uses two hardcoded label arrays
  (`DUES_COVER_LABELS_WITH_MEALS` / `DUES_COVER_LABELS_WITHOUT_MEALS`), a fixed
  10-icon array including a waffle emoji (🧇), and `getCampFeatures().offersMeals`
  to switch between the two lists.
- The "Need Financial Assistance?" blurb derives its contact email from
  `getCampBranding()` (env: `BUDGET_EMAIL` / `CONTACT_EMAIL`), which falls back to
  `info@example.com`. Env is site-wide and cannot vary per org, so every tenant
  shows the same address.

Dues tiers themselves are already DB-driven (`fee_tiers` via `getDuesTiers`) and
are out of scope.

## Goals

1. Make the "What Your Dues Cover" perks list admin-configurable per org — each
   perk is a `{ label, icon }` pair, icon chosen from a curated Lucide set.
2. Make the financial-assistance contact email a per-org setting, edited in the
   Platform General settings section.

Non-goals: making the rest of the page copy (titles, RV note, partner note,
checkout help, tier intro) configurable. Those stay as-is.

## Piece 1 — Configurable Perks

### Storage

Use the existing **`org_content`** table (`orgContent` in Drizzle). It is a
per-org key/value store (`valueText`, `valueRich jsonb`, unique on
`(orgId, key)`) that exists in the schema but currently has no consumers — it
is purpose-built for exactly this. No migration required.

- Key: `dues_perks`
- `valueRich`: `DuesPerk[]` where `DuesPerk = { label: string; icon: string }`
- `icon` is a Lucide icon name from the curated set (below).

### Curated icon registry

A single shared module maps curated Lucide icon names to their components and
exposes the list for the picker. Lives in portal-data contracts so both the
admin picker (client) and the pay-dues renderer (server) import the same source
of truth.

```ts
// packages/portal-data/src/contracts/dues-perks.ts (new)
export interface DuesPerk { label: string; icon: string }
export const DUES_PERK_ICON_NAMES = [
  "BatteryCharging", "ShowerHead", "DoorOpen", "Utensils", "Music",
  "Refrigerator", "Umbrella", "Gift", "Package", "Truck", "Wifi", "Coffee",
  "Tent", "Flame", "Droplet", "Sun", "Zap", "Heart", "Star", "Sparkles",
  "Tag", "Wrench", "Bus", "CircleCheck",
] as const;
export type DuesPerkIcon = (typeof DUES_PERK_ICON_NAMES)[number];
export const DUES_PERKS_CONTENT_KEY = "dues_perks";
```

The renderer maps a name → Lucide component via an explicit record (not dynamic
`lucide-react[name]`, to keep the client bundle tree-shakeable and the set
closed). Unknown / legacy names fall back to `CircleCheck`. This icon-component
record lives in the portal UI layer (it imports React components), e.g.
`apps/portal/src/components/payments/dues-perk-icons.tsx`, keyed by the names in
the contract.

### Admin UI — new page

`apps/portal/src/app/admin/settings/dues-perks/`

- `page.tsx` (server): `requireOrgContext()`, read current perks from
  `getOrgContent(orgId, DUES_PERKS_CONTENT_KEY)`, render the editor client
  component with initial values + a bound save action.
- Client editor: a list of perk rows. Each row = a text input (label) + an icon
  picker (dropdown / popover showing the curated icons by their rendered
  component). Add row, remove row, reorder (simple up/down or drag — up/down is
  sufficient). Save button.
- Server action (`actions.ts`, `"use server"`): validate with Zod
  (`z.array(z.object({ label: z.string().trim().min(1).max(60), icon: z.enum(DUES_PERK_ICON_NAMES) })).max(20)`),
  then persist via the existing `saveOrgContent(DUES_PERKS_CONTENT_KEY, { valueRich })`.
  Invalid icon names are rejected by the enum.
- Link the page from the admin settings index (`admin/settings/page.tsx`).

Role gate matches the rest of `admin/settings` (super_admin where that is the
convention; otherwise the standard admin gate used by sibling settings pages —
match the neighbour, e.g. `fees`).

### pay-dues page changes

In `apps/portal/src/app/member/pay-dues/page.tsx`:

- Read perks: `getOrgContent(orgId, DUES_PERKS_CONTENT_KEY)` →
  `(row?.valueRich as DuesPerk[]) ?? []`.
- Render the "What Your Dues Cover" card from that list: for each perk, render
  `<DuesCoverItem icon={<Icon/>} label={perk.label} />` where `Icon` comes from
  the icon-component record (fallback `CircleCheck`).
- **Delete:** `DUES_COVER_LABELS_WITH_MEALS`, `DUES_COVER_LABELS_WITHOUT_MEALS`,
  `getDefaultDuesCoverLabels()`, the inline 10-element icon array (incl. the 🧇
  emoji), and the `offersMeals`-based perk selection. `getCampFeatures().offersMeals`
  may still be used elsewhere in the app; only its role in the perks list is removed.
- **Empty state:** when the perks list is empty, hide the "What Your Dues Cover"
  card entirely (no hardcoded fallback).

`DuesCoverItem` stays as-is (presentational).

## Piece 2 — Per-org Contact Email

### Schema

Add a nullable column to `organizations`:

```
contactEmail text  -- "contact_email"
```

- Supabase migration: `supabase migration new add_org_contact_email`, `ALTER
  TABLE organizations ADD COLUMN contact_email text;`
- `pnpm db:pull` to regenerate Drizzle schema; apply the standard post-pull
  fixes (per `.claude/skills/db-regen`).

### Platform General settings

`apps/platform/src/app/orgs/[orgId]/settings/`

- `general-form.tsx`: add a "Contact Email" text input alongside name / tagline /
  description.
- `actions.ts` `GeneralInput` + `updateGeneral`: add `contactEmail: string | null`;
  validate with `z.union([z.literal(""), z.email()]).transform(v => v || null)`
  (empty clears to null). Pass through `updateOrgSettings`.
- `data.ts` `UpdateOrgSettingsFields` / `getOrgSettings`: include `contactEmail`.
- Update `general-form.test.tsx` / `actions.test.ts` accordingly.

### pay-dues page changes

- Page already loads org context; load the org row's `contactEmail`
  (extend the existing profile/org query or add a minimal `organizations`
  lookup by `orgId`).
- Financial-assistance blurb: use `org.contactEmail` for the `mailto:`.
  - Has email → current sentence with `<a href="mailto:…">`.
  - No email → drop the `mailto` link; render the sentence without an address
    (e.g. "…please reach out to your camp leadership.").
- Remove the `getCampBranding()` `budgetEmail` / `contactEmail` usage from this
  page (the `_budgetEmail`/`_contactEmail` block). `getCampBranding` stays for
  other consumers.

## Data flow

```
Admin (portal) ──save──▶ org_content[dues_perks].valueRich ──read──▶ pay-dues card
Platform General ──save──▶ organizations.contact_email ──read──▶ pay-dues assistance blurb
```

## Testing

- **Contract:** icon name set + `DuesPerk` type stable; enum rejects unknown icon.
- **Perks admin action:** valid list saves; empty label rejected; >20 rejected;
  bad icon rejected; auth gate enforced (mirror sibling settings action tests +
  the auth-mock pattern in CLAUDE.md).
- **pay-dues render:** perks list renders labels + mapped icons; unknown icon →
  `CircleCheck`; empty perks hides the card.
- **Platform general:** `contactEmail` validates (valid email, empty→null,
  invalid rejected) and persists; existing general-form tests still pass.
- **pay-dues email:** with `contactEmail` set → mailto present; unset → no
  mailto, fallback copy.

## Piece 3 — Whole-page zero state + remove widget fallback (added 2026-06-16)

The member pay-dues page must show a "dues aren't set up yet" zero state — hiding
the entire payment flow — when **either** no dues tiers **or** no usable Givebutter
dues widget is configured.

- **Remove the `DEFAULT_WIDGET_ID = "pd5yyj"` fallback** in
  `packages/portal-data/src/contracts/givebutter-widgets.ts`. `resolveWidgetId`
  currently falls back to the original camp's real widget — so any unconfigured
  camp renders the wrong camp's payment widget (a cross-tenant payment leak).
  Change `resolveWidgetId` to return `string | null` (no hardcoded default);
  update all callers (`pay-dues-client.tsx`, legacy `pay-dues-modal.tsx`) + tests.
- **pay-dues `page.tsx`:** compute `duesConfigured = duesTiers.length > 0 && hasActiveDuesWidget`
  (a dues-category active widget exists). When false, render a single zero-state
  card (member-facing: "Your camp hasn't finished setting up dues yet — please
  check back later or contact your camp leadership.") in place of the tier
  selector + payment widget. The existing `duesTiers.length === 0` card is
  subsumed by this broader check.

## Piece 4 — Admin-toggleable pay-dues sections (added 2026-06-16)

The RV note, Partner note, Checkout help, and Financial assistance sections
become individually show/hide-able by admins.

- **Storage:** one `org_content` row, key `dues_page_sections`, `valueRich` jsonb
  = `{ rvNote: boolean, partnerNote: boolean, checkoutHelp: boolean, financialAssistance: boolean }`.
  Unset / missing keys default to **true** (preserve current behavior).
- **Contract:** `packages/portal-data/src/contracts/dues-perks.ts` (or a sibling
  `dues-page.ts`) gains `DUES_SECTIONS_CONTENT_KEY = "dues_page_sections"`, a
  `DuesSectionFlags` type, and a `resolveDuesSectionFlags(raw)` helper that fills
  defaults.
- **Admin UI:** rename the `dues-perks` settings page to **"Dues Page"** — keep
  the perks editor and add a checkbox group for the four section flags. Extend /
  add a save action (`saveDuesSections`) gated by `requireAdminContext()`.
- **pay-dues `page.tsx`:** each section's render gates on its flag (ANDed with
  existing conditions — e.g. RV note still also requires `hasRV`).

## Piece 5 — DB-driven Givebutter-widgets admin dropdown (added 2026-06-16)

`apps/portal/src/app/admin/settings/givebutter-widgets/page.tsx` hardcodes the
dues tier `<select>` options as `{ base: "Base ($995)", standard: "Standard ($1,747)", … }`
— the original camp's names + prices. Replace the dues-category options with the
live configured tiers from `getDuesTiers(year, orgId)` (real name + amount). If no
dues tiers exist, show a zero state with a link to `/admin/settings/fees` ("Set up
dues tiers first"). The implementer must map widget `tierKey` ↔ `fee_tiers` via the
existing `getDuesTierKey` logic; investigate and preserve the RV/donation category
options (out of scope to change those). Remove hardcoded dollar amounts from the UI.

## Risks / notes

- `org_content` has no existing rows; first save creates one (upsert already
  handled by `saveOrgContent`).
- Keep the curated icon set closed and statically imported — no dynamic
  `lucide-react[name]` indexing (bundle bloat + open-set validation hole).
- Build affected apps locally before PR: `pnpm --filter @playa-os/portal run
  build` and `pnpm --filter @playa-os/platform run build` (RSC boundaries,
  client-bundle).
