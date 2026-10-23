# Camp Content & Onboarding System

**Date:** 2025-02-05
**Status:** Implemented

## Overview

Add structured camp information throughout the applicant and member journey:

1. **Pre-application context** — Landing page + acknowledgment step explaining camp culture, dues, shifts
2. **Enhanced welcome email** — Rich onboarding steps with WhatsApp, Meownual, etc.
3. **Trackable onboarding checklist** — New "Getting Started" items in the member portal with tiered importance
4. **Dues tier selection** — Contextual tier info on the payment page with selectable options

## Content Architecture

All camp content lives in `src/lib/content/camp-info.ts` as typed constants. External URLs (WhatsApp invite, Meownual link) go in a `camp_settings` table so they can be changed without deploys.

```
src/lib/content/
├── camp-info.ts        # Static marketing copy (culture, amenities, dues tiers)
├── onboarding-steps.ts # Checklist items with importance tiers
└── index.ts            # Re-exports
```

---

## Part 1: Pre-Application Content

### Landing Page Changes (`/apply`)

Before the "Start Application" CTA, add an expandable "What You're Signing Up For" section:

- **Camp Overview** — "We make waffles, serve drinks, and throw epic morning dance parties"
- **Key Events** — Thursday dinner, Friday Waffolympics, L'eggo your Ego
- **Shift Expectations** — 1 waffle shift (3hrs), 1 dinner shift, Waffolympics participation, strike help
- **Amenities Preview** — Collapsible list (power, portos, showers, RV hookups, Chilly, storage)
- **Dues Overview** — Sliding scale $995–$3,747 with the "flight class" analogy, scholarship mention

### New Step 0: "About Camp" (acknowledgment gate)

After clicking "Start Application", before Step 1 (personal info), show a condensed version:

- Key expectations bullet points
- Dues range reminder
- Checkbox: "I understand the expectations and am excited to participate"

This checkbox becomes a field on the application (`acknowledged_expectations: boolean`). Can't proceed without it.

---

## Part 2: Onboarding Checklist System

### Database Changes

**New columns on `profiles` table:**

```sql
-- Onboarding tracking
whatsapp_joined_at       TIMESTAMPTZ,
meownual_acknowledged_at TIMESTAMPTZ,
bike_rental_interest     BOOLEAN,  -- NULL = not answered, true/false = answered
selected_dues_tier       TEXT,     -- 'base' | 'standard' | 'supporter' | 'patron'
```

**New column on `applications` table:**

```sql
acknowledged_expectations BOOLEAN DEFAULT false
```

**New `camp_settings` table:**

```sql
CREATE TABLE camp_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  TIMESTAMPTZ DEFAULT now()
);

-- Seed values:
INSERT INTO camp_settings (key, value) VALUES
  ('whatsapp_invite_url', 'https://chat.whatsapp.com/LLUpDKeQNQu47hR3THxTXJ'),
  ('meownual_url', 'https://...'),
  ('bike_rental_url', 'https://...'),
  ('instagram_url', 'https://instagram.com/wafflesandhouse');
```

### Importance Tiers

| Item | Tier | Trackable | Notes |
|------|------|-----------|-------|
| Pay dues | `critical` | Yes (existing) | Blocks roster |
| Join WhatsApp | `recommended` | Yes | Primary comms channel |
| Read Meownual | `recommended` | Yes | Operations knowledge |
| Rent bike | `optional` | Interest only | Links to external |
| Follow Instagram | `optional` | No | Informational only |

### UI Component

New "Getting Started" card on member dashboard (separate from `CampReadinessChecklist`). Shows recommended/optional items with visual distinction — recommended items have a subtle nudge, optional items are clearly marked as "nice to have."

---

## Part 3: Dues Tier Selection

### Enhanced Payment Page (`/member/pay-dues`)

**Section 1: "What Your Dues Cover"**
- Power grid, portos, showers, RV hookups, meals, waffle supplies, sound system, storage/transport
- Framed as "this is what makes camp possible"

**Section 2: Tier Selector**

Four cards with the "flight class" analogy:

| Tier | Amount | Guideline |
|------|--------|-----------|
| Base | $995 | "If you fly economy" |
| Standard | $1,747 | "If you fly premium economy, or bringing RV" |
| Supporter | $2,747 | "If you fly business, or flying in/out of playa" |
| Patron | $3,747 | "If you fly first class, stay at 4 Seasons" |

User selects a tier → stored in `profiles.selected_dues_tier` → pre-fills Givebutter widget amount if possible.

**Section 3: Scholarship Callout**
- "Can't swing $995? We have limited scholarships — email treasurer@example.org"
- If scholarship assigned, show existing promo code banner

**Section 4: RV/Trailer Add-on**
- Conditional section if they indicated RV in their application
- $1,500 (30 AMP) / $2,000 (50 AMP) options
- Explains what it covers (hookups, 3 water refills, 3 pump-outs)

---

## Part 4: Email Templates

### Enhanced Approved Email (`application-status.tsx`)

Update the existing approved email to include the full onboarding flow:

```
Step 1: Pay Your Dues
- Sliding scale reminder ($995–$3,747)
- Link to /member/pay-dues

Step 2: Join Camp WhatsApp
- "This is where you'll chat with campmates and get important updates"
- Link pulled from camp_settings.whatsapp_invite_url

Step 3: Read the Meownual
- "Our operations guide — everything you need to know"
- Link pulled from camp_settings.meownual_url

Optional: Rent a Bike
- Link to bike rental

Optional: Follow @wafflesandhouse on Instagram
```

### New Email: `onboarding_reminder`

For members who haven't completed recommended items after X days:
- "Hey {firstName}, just a nudge — have you joined our WhatsApp yet?"
- Only for `recommended` tier items, not `optional`

---

## Implementation Plan

### New Files

- `src/lib/content/camp-info.ts` — Marketing copy constants
- `src/lib/content/onboarding-steps.ts` — Checklist items with tiers
- `src/components/dashboard/getting-started-checklist.tsx` — New onboarding UI
- `src/components/payments/dues-tier-selector.tsx` — Tier selection cards
- `src/lib/email/templates/onboarding-reminder.tsx` — Nudge email
- `supabase/migrations/XXXXX_add_onboarding_tracking.sql` — Schema changes

### Modified Files

- `src/app/(public)/apply/page.tsx` — Add "What You're Signing Up For" section
- `src/app/(public)/apply/components/` — Add Step 0 acknowledgment
- `src/app/(portal)/member/pay-dues/page.tsx` — Full tier selection + context
- `src/app/(portal)/member/dashboard/page.tsx` — Add Getting Started card
- `src/lib/email/templates/application-status.tsx` — Enhanced approved email
- `src/lib/contracts/emails.ts` — Add `onboarding_reminder` type

### Suggested Implementation Order

1. **Database migration** — Add columns and `camp_settings` table
2. **Content constants** — `camp-info.ts` and `onboarding-steps.ts`
3. **Pre-application content** — Landing page + Step 0
4. **Dues tier selection** — Payment page redesign
5. **Onboarding checklist** — Dashboard card + tracking
6. **Email updates** — Enhanced approved email + reminder

---

## Open Questions

- [ ] What's the Meownual URL?
- [ ] What's the bike rental URL/process?
- [ ] How many days before sending onboarding reminder?
- [ ] Should tier selection affect Givebutter widget amount, or just be recorded?
