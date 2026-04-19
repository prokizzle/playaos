# Member Dashboard + Sidebar Nav Redesign — Phase 2

> Design spec for the member dashboard visual refresh and sidebar navigation grouping.

## Goal

Bring the member portal to visual parity with the refreshed admin dashboard. Migrate status cards to StatCard, wrap sections in CardSection, add grouped sidebar nav with section headers, and improve the welcome hero with the same gradient + countdown pattern.

## Phasing

| Phase | Scope | Status |
|-------|-------|--------|
| 1 | Shared components + admin dashboard | Merged |
| **2 (this spec)** | Member dashboard + sidebar nav | In progress |
| 3 | Login screens + table styling | Planned |

## Sidebar Navigation Grouping

Current `MemberNav` is a flat list of 13 items. Group into sections matching admin nav pattern:

### Section Groups

| Group | Items |
|-------|-------|
| *(no header)* | Dashboard |
| Camp | Profile, Shelter, Shifts, Meetings, Documents |
| Payments | Payments, Pay Dues |
| Resources | Packing List, Referrals, Directory, Playa Resources, Marketplace |
| Settings | Settings |

### Implementation

- Refactor `src/components/member-nav.tsx` to use a `NavSection[]` data structure (same pattern as `admin-nav.tsx`)
- Section headers: `font-medium text-xs uppercase tracking-wider text-base-content/40 px-3 py-1 mb-1`
- First section (Dashboard) has no header
- Settings section separated by `border-t pt-4 mt-4`

## Member Dashboard Sections

### Section 1: Welcome Hero (modify)

Current: gradient hero with name + logo image
Upgrade:
- Keep `bg-gradient-to-br from-primary/20 to-secondary/20 rounded-xl`
- Add days-to-gate countdown (same pattern as admin `WelcomeBanner`)
- Remove large logo image (already in sidebar)
- Add quick action buttons: "Pay Dues" (if unpaid), "View Shifts"

### Section 2: Status Cards (migrate to StatCard)

Current: 3 raw cards (Dues, Shifts, Next Up)
Upgrade:
- Wrap each in `StatCard` component from Phase 1
- Use semantic variants: dues unpaid = `warning`, dues paid = `success`
- Add a 4th card: Documents (X pending)
- Grid: `grid grid-cols-2 lg:grid-cols-4 gap-3`

### Section 3: Needs Attention (new)

Inspired by admin NeedsAttention tiles:
- Mandatory meetings without RSVP → AlertTile with `warning`
- Unsigned documents → AlertTile with `info`
- Unpaid dues → AlertTile with `error`
- Only shows when attention needed (returns null otherwise)
- Replaces the current inline meeting alert banner

### Section 4: Getting Started + Readiness (wrap in CardSection)

Current: raw card markup
Upgrade:
- Wrap `GettingStartedChecklist` in `CardSection` with title "Getting Started"
- Wrap `CampReadinessChecklist` in `CardSection` with title "Camp Readiness"

### Section 5: Two-column content (new layout)

Left (2/3): Upcoming Meetings (wrapped in CardSection)
Right (1/3): Quick Links (referral, packing list, playa resources)

### Section 6: Dietary + Documents (wrap in CardSection)

Wrap existing `DietaryInfoCard` and documents-needed card in `CardSection`

## Data Sources

All existing queries reused. New query needed:
- Days to gate: from `campYears.startDate` for org (same as admin welcome banner)
- Pending documents count for StatCard

## Files Changed

### Modified files
- `src/components/member-nav.tsx` — grouped nav sections
- `src/app/(app)/(portal)/member/dashboard/page.tsx` — new layout with Suspense
- `src/app/(app)/(portal)/member/dashboard/sections/profile-section.tsx` — welcome hero upgrade
- `src/app/(app)/(portal)/member/dashboard/sections/status-cards-section.tsx` — StatCard migration
- `src/app/(app)/(portal)/member/dashboard/sections/meetings-section.tsx` — wrap in CardSection
- `src/app/(app)/(portal)/member/dashboard/sections/readiness-section.tsx` — wrap in CardSection

### New files
- `src/app/(app)/(portal)/member/dashboard/sections/needs-attention-section.tsx` — member alert tiles

## Out of Scope (Phase 3)

- Login screen refinement
- Table styling across all pages
- Dark theme adjustments
