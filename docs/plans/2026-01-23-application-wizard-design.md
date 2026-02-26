# Application Form Wizard Design

## Overview

Replace the current single-page application form with a 5-step wizard that reduces overwhelm, adds conditional logic, and supports autosave with resume functionality.

## Goals

1. **Reduce overwhelm** - Break the long form into digestible chunks
2. **Conditional logic** - Show relevant questions based on previous answers
3. **Autosave & resume** - Let applicants return later via magic link

## Step Structure

### Step 1: Welcome & Contact
- First name, last name
- Email, phone
- Referral display:
  - If `?ref=` param exists → Show "Referred by [Name]" badge
  - If no ref param → Show member search

### Step 2: Your Connection
- "How did you hear about Waffles & House?" (textarea)
- "Have you been to Burning Man before?" (Yes/No)
  - If No → Show: "Welcome! We love first-timers. Our camp will help you prepare."

### Step 3: Logistics
- Shelter type (radio):
  - Joining an existing RV
  - Bringing an RV
  - Shiftpod / Tent
  - Car / Truck
- Shelter mates (conditional):
  - Show if: joining RV, bringing RV, or shiftpod/tent
  - Hide if: car/truck
- Ticket status:
  - Looking for a ticket
  - Have a ticket
  - If "looking" → Show: "We sometimes have access to tickets for committed members."

### Step 4: Participation
- "Can you help with build week?" (Yes/No)
  - If Yes:
    - "When can you arrive?"
    - "What skills can you contribute?"
- "Can you help with strike?" (Yes/No)
  - If Yes:
    - "When can you stay?"
    - "How can you help with cleanup?"

### Step 5: About You
- "Tell us about yourself" (textarea, min 50 chars)
- 10 Principles checkbox agreement

## UI Design

### Progress Indicator
- 5 dots centered at top of card
- Current step: filled with primary color
- Completed steps: filled with checkmark
- Future steps: outline only

### Card Layout
- Max-width: 600px, centered
- White card on yellow background
- Step title at top of card
- Form fields inside
- Back/Next buttons at bottom
- Back button hidden on Step 1

### Transitions
- Fade + slight slide on step change
- Conditional fields animate in/out (height transition)

### Validation
- Validate current step before allowing "Next"
- Inline errors under fields
- "Next" button disabled until required fields complete

### Autosave Indicator
- Small text near progress dots
- Shows "Saving..." during save
- Shows "Saved ✓" after successful save

### Mobile
- Same layout with responsive padding
- Smaller progress dots
- Full-width buttons

## Autosave & Resume Flow

### Saving Drafts
1. After Step 1 completion (have email), save draft to database
2. Autosave on every field change (debounced 1 second)
3. Store: all form fields + current step + last updated timestamp

### Resume Flow
1. Show "Already started? Enter your email to continue" on `/apply`
2. If draft exists for email, send magic link
3. Magic link loads `/apply?token=xyz`
4. Restore form state and navigate to saved step
5. Show "Welcome back! Continuing from step X"

### Draft Cleanup
- Auto-delete drafts older than 30 days
- Delete draft when application submitted successfully

## Database Changes

### Applications Table Updates
```sql
ALTER TABLE applications
ADD COLUMN IF NOT EXISTS draft_step INTEGER,
ADD COLUMN IF NOT EXISTS build_available BOOLEAN,
ADD COLUMN IF NOT EXISTS strike_available BOOLEAN;

COMMENT ON COLUMN applications.draft_step IS 'Current step in wizard (1-5), null if submitted';
COMMENT ON COLUMN applications.build_available IS 'Can help with build week';
COMMENT ON COLUMN applications.strike_available IS 'Can help with strike/cleanup';
```

## Component Architecture

```
src/app/(public)/apply/
├── page.tsx                    # Page wrapper
├── application-wizard.tsx      # Main orchestrator
├── components/
│   ├── wizard-progress.tsx     # Progress dots
│   ├── wizard-navigation.tsx   # Back/Next buttons
│   ├── step-1-contact.tsx
│   ├── step-2-connection.tsx
│   ├── step-3-logistics.tsx
│   ├── step-4-participation.tsx
│   └── step-5-about.tsx
└── actions.ts                  # Server actions (updated)
```

## Server Actions

### New Actions
- `saveDraft(email: string, formData: Partial<ApplicationFormData>, step: number)` - Upserts draft application
- `getDraftByToken(token: string)` - Retrieves draft by magic link token
- `sendResumeLink(email: string)` - Sends magic link if draft exists for email

### Updated Actions
- `submitApplication(data: ApplicationFormData)` - Delete draft on successful submit

## Validation Strategy

### Per-Step Schemas
Each step has its own Zod schema for validation:

```typescript
const step1Schema = z.object({
  first_name: z.string().min(1),
  last_name: z.string().min(1),
  email: z.string().email(),
  phone: z.string().min(10),
});

const step2Schema = z.object({
  how_heard: z.string().min(1),
  burning_man_before: z.enum(["yes", "no"]),
});

// ... etc
```

### Full Schema
Used on final submit - combines all steps plus conditional requirements.

## Form State

```typescript
interface WizardState {
  currentStep: number;
  formData: ApplicationFormData;
  referrer: { id: string; displayName: string } | null;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error';
  isSubmitting: boolean;
}
```

## Conditional Logic Summary

| Condition | Action |
|-----------|--------|
| `?ref=` param present | Show referrer badge, hide search |
| `burning_man_before === "no"` | Show first-timer welcome message |
| `shelter_type !== "car_truck"` | Show shelter mates field |
| `ticket_status === "looking"` | Show ticket help message |
| `build_available === true` | Show build arrival + skills fields |
| `strike_available === true` | Show strike availability + help fields |

## Implementation Order

1. Create database migration for new columns
2. Build wizard progress and navigation components
3. Build step components with conditional logic
4. Implement autosave functionality
5. Implement resume flow with magic link
6. Add transitions and polish
7. Test full flow end-to-end
