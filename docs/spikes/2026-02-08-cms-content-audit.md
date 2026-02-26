# Spike: Audit User-Facing Pages for CMS-Manageable Content

Trello: Audit user-facing pages for CMS-manageable content

## Context

Playa resources are now CMS-managed via the Payload `MemberContent` collection (shipped Feb 2026). This audit identifies which other user-facing pages have static content that admins should be able to edit without code changes.

**Existing CMS infrastructure:** Payload CMS v3 with 6 collections (Users, Media, Pages, Posts, Guides, MemberContent), Lexical rich text, draft/publish workflow, Supabase auth integration. Query helpers in `src/lib/cms/index.ts`. Admin panel at `/admin/cms`.

## Pages Audited

### 1. Application Entry (`/apply`)

| Content Block | File | Lines | Type | Recommendation |
|---|---|---|---|---|
| "Camper Application" + subtitle | `(public)/apply/page.tsx` | 64-65 | Heading | CMS (Pages) |
| Value proposition bullets (4 items) | `(public)/apply/page.tsx` | 29-44 | Feature list | CMS (Pages) |
| "Takes about 5 minutes" | `(public)/apply/page.tsx` | 46 | Instruction | CMS (Pages) |

### 2. Camp Info Section (`/apply` expandable)

| Content Block | File | Lines | Type | Recommendation |
|---|---|---|---|---|
| Camp overview + tagline | `lib/content/camp-info.ts` | 12-16 | Body text | CMS (MemberContent) |
| Key events (3 items) | `lib/content/camp-info.ts` | 22-38 | Structured list | CMS (MemberContent) |
| Shift expectations + requirements | `lib/content/camp-info.ts` | 44-76 | Structured list | CMS (Guides) |
| Amenities (10 items) | `lib/content/camp-info.ts` | 82-93 | Feature list | CMS (MemberContent) |
| Dues tiers (4 tiers with pricing) | `lib/content/camp-info.ts` | 109-138 | Pricing data | CMS (MemberContent) |
| Dues info + scholarship note | `lib/content/camp-info.ts` | 140-159 | Body text | CMS (MemberContent) |
| RV fees + options | `lib/content/camp-info.ts` | 165-182 | Pricing data | CMS (MemberContent) |

### 3. Application Form Steps

| Content Block | File | Type | Recommendation |
|---|---|---|---|
| Step 0: "Before You Apply" expectations + checkbox | `step-0-acknowledgment.tsx` | Instructions | CMS (Pages) |
| Step 0: Self-reliance warning box | `step-0-acknowledgment.tsx` | Alert | CMS (Pages) |
| Step 2: First-timer welcome message | `step-2-connection.tsx` | Conditional alert | CMS (Pages) |
| Step 3: Ticket availability message | `step-3-logistics.tsx` | Conditional alert | CMS (Pages) |
| Form field labels + placeholders | All step files | UI labels | Keep hardcoded |

### 4. Legal Pages

| Content Block | File | Lines | Type | Recommendation |
|---|---|---|---|---|
| Privacy Policy (full text) | `(public)/privacy/page.tsx` | 1-166 | Legal doc | CMS (Pages) |
| Terms of Service (full text) | `(public)/terms/page.tsx` | 1-143 | Legal doc | CMS (Pages) |

### 5. Member Dashboard (`/member/dashboard`)

| Content Block | File | Type | Recommendation |
|---|---|---|---|
| Getting Started checklist items | `getting-started-checklist.tsx` | Structured list | CMS (MemberContent) |
| Card titles + descriptions | `dashboard/page.tsx` | UI labels | Keep hardcoded |
| Dietary info hint text | `dashboard/page.tsx` | Instruction | Keep hardcoded |

### 6. Email Templates (`src/lib/email/templates/`)

| Template | Key Static Content | Recommendation |
|---|---|---|
| `application-received.tsx` | Welcome copy, team names (Rowan, Ellis, Sage), "Vibe Check" | CMS |
| `interview-confirmation.tsx` | Interview guidance, tips, expectations | CMS |
| `payment-reminder.tsx` | Reminder message, instructions | CMS |
| `onboarding-reminder.tsx` | Onboarding nudge copy | CMS |
| `donation-thanks.tsx` | Thank-you message | CMS |
| `shift-reminder.tsx` | Shift details copy | CMS |
| `travel-date-nudge.tsx` | Travel encouragement | CMS |
| `bulk-import-welcome.tsx` | Welcome message for imported members | CMS |

### 7. Onboarding Steps (`src/lib/content/onboarding-steps.ts`)

| Content Block | Type | Recommendation |
|---|---|---|
| 6 onboarding step definitions (title, description, URL, tier) | Structured config | CMS (MemberContent) |

## Recommendation Summary

### Priority 1 — High Impact, Low Effort

| Block | Effort | Why |
|---|---|---|
| **Legal pages** (Privacy, Terms) | 1 hour | Already fits Pages collection. Content changes need legal review, not deploys. |
| **Camp info constants** (`camp-info.ts`) | 2-3 hours | Single file with all camp details. Move to MemberContent with contentType="camp-info". Admins can update pricing, events, amenities. |
| **Email template copy** | 3-4 hours | Team names change. Copy evolves. Use Resend template variables or Payload "email-template" contentType. |

### Priority 2 — Medium Impact

| Block | Effort | Why |
|---|---|---|
| **Application intro/instructions** | 2 hours | Step 0 acknowledgment text, value proposition, conditional alerts. Use Pages collection with slug-based lookup. |
| **Onboarding checklist** | 1-2 hours | Move step definitions to MemberContent. Admins can add/remove/reorder steps. |

### Priority 3 — Low Priority

| Block | Effort | Why |
|---|---|---|
| **Dashboard labels** | Skip | UI-level text that rarely changes. CMS overhead not justified. |
| **Form field labels/placeholders** | Skip | Tightly coupled to validation logic. Keep in code. |
| **GiveButter checkout help** | 30 min | Small text block, but changes when payment flow changes. |

## Implementation Pattern

For each content block, follow the established playa resources pattern:

1. Add `contentType` value to `MemberContent` collection (or use `Pages` for standalone pages)
2. Add conditional fields in Payload schema
3. Add query helper in `src/lib/cms/index.ts`
4. Replace hardcoded constants with CMS query in the server component
5. Add fallback to hardcoded defaults if CMS returns empty (graceful degradation)

Example for camp info:
```typescript
// src/lib/cms/index.ts
export async function getCampInfo() {
  const payload = await getPayloadClient();
  return payload.find({
    collection: "member-content",
    where: {
      contentType: { equals: "camp-info" },
      status: { equals: "published" },
    },
  });
}
```

## Follow-Up Cards

1. **Move legal pages to Payload Pages collection** (Priority 1)
2. **Move camp-info.ts content to Payload MemberContent** (Priority 1)
3. **CMS-manage email template copy via Resend or Payload** (Priority 1)
4. **Move application intro text to Payload Pages** (Priority 2)
5. **Move onboarding checklist to Payload MemberContent** (Priority 2)
