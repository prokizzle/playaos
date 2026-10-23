# Shelter Gate Improvements Design

**Date:** 2026-03-10
**Status:** Approved

## Problem

During the shelter gate in the members portal, users who want to join another member's RV are forced to create the RV even though they're not the payer. If the designated payer doesn't have an RV yet, the non-payer shouldn't be forced to fill out RV details — it should create a pending request instead. Additionally, shelter naming should feel fun and personal — it's their Burning Man home.

## Changes

### 1. Non-Payer RV Flow

**Current:** Member picks "Someone else is paying" → selects a payer → still fills out full RV details (name, length, amperage, mates).

**New:** Member picks "Someone else is paying" → selects a payer →
- If payer already has a shelter this year → join request to that shelter (existing flow)
- If payer has no shelter → create a pre-shelter pending assignment, send email to payer, mark wizard done

No RV details form for non-payers. The "I'm paying" path stays unchanged.

Success screen: "You've requested to join [Payer]'s RV. We've let them know — they'll set up the details."

### 2. Payer Sees Pending Requests

**Email notification (immediate):**
- New template: `ShelterPayerRequestEmail`
- Content: "[Member] wants to join your RV for [year]. Head to the portal to set up your shelter."
- CTA links to `/member/onboarding` or `/member/shelter`
- No confirm/decline link — payer handles it during RV creation

**During RV creation (in wizard):**
- Query pending requests where `requested_payer_user_id = payer.id`
- Show banner at top of RV details form: "2 members want to join your RV: Nick, Rowan"
- After RV form submission → confirmation step: "Add these members to your RV?" with confirm/reject per person
- Confirmed → assignment gets `shelter_id`, `requested_payer_user_id` cleared, `status: 'confirmed'`
- Rejected → assignment deleted

### 3. Shelter Naming UX

**Relabeling:**
- Field label: "Shelter Name" / "RV Name" → "Name your home"
- Helper text: "Give your Burning Man home a nickname"
- Type-specific placeholder examples:
  - Tent: "e.g., Dust Haven, The Shade Shack"
  - RV: "e.g., The Rolling Palace, Desert Yacht"
  - Shiftpod: "e.g., The Pod Squad, Shimmer Dome"
  - Van: "e.g., Vanadu, The Dust Cruiser"

**AI Name Generator:**
- Button next to name input: sparkle icon + "Surprise me"
- API route: `POST /api/member/shelter/generate-name`
  - Input: `{ shelterType, firstName }`
  - Vercel AI SDK → fast model (Haiku)
  - Prompt: Generate one fun, short Burning Man–themed shelter nickname for a [type] belonging to [name]. Playful, 2-4 words.
  - Returns a single name string
- Replaces name input value on click. User can click again or edit manually.
- Loading state: shimmer on input while generating

## Data Model Changes

### `shelter_assignments` table

Add one column:
```sql
requested_payer_user_id UUID REFERENCES profiles(id)
```

Make `shelter_id` nullable (currently required).

Add CHECK constraint: either `shelter_id` or `requested_payer_user_id` must be set (not both null, not both set).

**Lifecycle:**
1. Non-payer creates assignment: `{ user_id, requested_payer_user_id, shelter_id: null, status: 'pending', is_owner: false }`
2. Payer creates RV → query `shelter_assignments WHERE requested_payer_user_id = payer.id AND status = 'pending'`
3. Payer confirms → `{ shelter_id: newShelterId, requested_payer_user_id: null, status: 'confirmed' }`
4. Payer declines → delete the assignment

## Files Touched

| Change | Files | Migration |
|--------|-------|-----------|
| Non-payer RV flow | `shelter-wizard.tsx`, `onboarding/actions.ts` | `shelter_assignments`: nullable `shelter_id`, add `requested_payer_user_id`, CHECK constraint |
| Payer sees pending requests | `shelter-wizard.tsx`, `onboarding/actions.ts`, new `ShelterPayerRequestEmail.tsx` | None |
| Shelter naming UX | `shelter-wizard.tsx`, new `/api/member/shelter/generate-name/route.ts` | None |

## What's NOT Changing

- "I'm paying" RV path
- "Join Another Member's Shelter" path
- Tent/Shiftpod/Undecided paths (just relabeled name field)
- Existing join request email/confirm flow
- Shelter CRUD actions in `/member/shelter/actions.ts`

## Edge Cases

- **Payer already has a shelter** → falls into existing join flow
- **Multiple members designate same payer** → all show as pending requests during payer's RV creation
- **Payer never creates an RV** → requests stay pending, visible in admin shelter management
- **Non-payer changes their mind** → can go back through wizard, leave the pending assignment
