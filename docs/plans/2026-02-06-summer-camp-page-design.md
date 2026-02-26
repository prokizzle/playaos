# Summer Camp Page Redesign

## Overview

Transform the existing Summer Camp page from a simple RSVP form into a dual-purpose page:
- **Pre-signup**: Marketing/pitch view with social proof and RSVP flow
- **Post-signup**: Full event hub with itinerary, attendee list, tasks, packing list, and logistics

Summer Camp is a pre-burn work weekend at an Airbnb with a hot tub. During the day, members go to the container yard for carpentry, cleaning, sorting, counting, and repacking containers. Evenings are back at the Airbnb.

## Data Model Changes

### New columns on `summer_camp_events`

| Column | Type | Purpose |
|--------|------|---------|
| `hero_image_url` | TEXT | Banner image for the marketing view |
| `tagline` | TEXT | Short pitch line for hero section |
| `details_markdown` | TEXT | Rich event description (rendered as markdown) |
| `itinerary` | JSONB | Day-by-day schedule with time/title/location |
| `packing_list` | JSONB | Categorized checklist items |
| `directions_url` | TEXT | Google Maps link to container yard or Airbnb |
| `directions_notes` | TEXT | Freeform driving directions or tips |
| `group_chat_url` | TEXT | WhatsApp or Signal group invite link |
| `registration_deadline` | DATE | RSVP form closes after this date |
| `available_nights` | JSONB | Array of date strings members can select from |
| `cost_per_night` | DECIMAL(10,2) | Per-night Airbnb cost split |

### Changes to `summer_camp_rsvps`

**Add:**
| Column | Type | Purpose |
|--------|------|---------|
| `nights_attending` | JSONB | Array of date strings the member is staying |
| `is_day_trip_only` | BOOLEAN DEFAULT false | Coming to work but not sleeping over |

**Drop:** `lodging_type`, `needs_bed`, `owes_airbnb`

Cost calculation becomes: `len(nights_attending) * cost_per_night + food_cost_per_person`

### JSONB Schemas

**itinerary:**
```json
[
  {
    "date": "2026-06-12",
    "label": "Friday",
    "items": [
      { "time": "10:00 AM", "title": "Container yard - sorting & inventory", "location": "yard" },
      { "time": "5:00 PM", "title": "Head back to Airbnb", "location": "airbnb" },
      { "time": "7:00 PM", "title": "Group dinner + hot tub", "location": "airbnb" }
    ]
  }
]
```

**packing_list:**
```json
[
  { "category": "Essentials", "items": ["Sunscreen", "Water bottle", "Work gloves"] },
  { "category": "For the Airbnb", "items": ["Swimsuit", "Towel", "Sleeping bag or bedding"] },
  { "category": "Work clothes", "items": ["Closed-toe shoes", "Hat", "Clothes you can get dirty"] }
]
```

**available_nights:**
```json
["2026-06-12", "2026-06-13", "2026-06-14"]
```

## Page Architecture

The page renders one of three states based on RSVP status:

```
page.tsx (server component)
├── No active event → EmptyState ("No event scheduled for {year}")
├── No RSVP or cancelled → <PreSignupView />
│   ├── SummerCampHero (image, name, tagline, date/location)
│   ├── SummerCampPitch (rendered markdown description)
│   ├── AttendeePreview (avatar stack + confirmed count)
│   ├── CostBreakdown (per-night + food, with night-count calculator)
│   └── RSVPForm (NightPicker + day-trip toggle + dietary + notes)
└── Confirmed or pending RSVP → <PostSignupView />
    ├── RSVPStatusBanner ("You're in!" / "Pending", nights, edit, owed/paid)
    ├── EventDetails (dates, location, directions, group chat link)
    ├── EventItinerary (day-by-day accordion/timeline)
    ├── AttendeeList (name, playa name, photo, nights staying)
    ├── TaskList (existing - work task signups)
    ├── PackingChecklist (interactive local-state checklist)
    └── EventLinks (directions, group chat, other admin links)
```

## Component Details

### PreSignupView

#### SummerCampHero
- Full-width banner with `hero_image_url` as background (fallback to gradient)
- Event name as h1, tagline below
- Date range and location as badges/chips
- Spots remaining if `max_attendees` is set

#### SummerCampPitch
- Renders `details_markdown` field as HTML
- Admin writes the "sell" — what to expect, why it's fun, past highlights

#### AttendeePreview
- Circular avatar stack (first 8 confirmed attendees' profile photos)
- "12 members confirmed" text
- Clicking expands to show names
- Creates social proof / FOMO

#### RSVPForm (modified)
- **NightPicker**: Toggle buttons for each available night, shows running cost total
- **Day trip toggle**: "I'm just coming for the day" checkbox — hides NightPicker, sets `is_day_trip_only`
- **Dietary**: Text field (pre-filled from profile if available)
- **Notes**: Optional freeform
- Submit creates RSVP with status `confirmed` (no pending state needed for members)

### PostSignupView

#### RSVPStatusBanner
- Green "You're confirmed!" banner (or yellow "Pending" if that status is used)
- Shows: nights selected (e.g., "Fri-Sat"), lodging cost, food cost, total owed
- "Edit RSVP" button to modify nights or cancel
- Payment status if `amount_paid > 0`

#### EventItinerary
- DaisyUI collapse/accordion, one section per day
- Each item shows time, title, location badge ("Yard" / "Airbnb")
- Only renders if `itinerary` JSONB is non-empty

#### AttendeeList
- Grid of attendee cards: profile photo, name, playa name
- Badge showing which nights they're staying
- "Day trip" badge for day-trip-only folks
- Query: `summer_camp_rsvps` JOIN `profiles` WHERE status = 'confirmed'

#### PackingChecklist
- Renders `packing_list` JSONB as interactive checkboxes
- State stored in localStorage (not persisted to DB — it's a personal helper)
- Grouped by category with progress indicators

#### EventLinks
- Card with icon links: directions (map icon), group chat (message icon)
- Renders `directions_notes` if present

## Migration

Single migration file: `00097_enhance_summer_camp.sql`

1. Add new columns to `summer_camp_events`
2. Add `nights_attending` and `is_day_trip_only` to `summer_camp_rsvps`
3. Drop `lodging_type`, `needs_bed`, `owes_airbnb` from `summer_camp_rsvps`
4. Update check constraint on `status` if needed

## Files to Create/Modify

### New files:
- `src/app/(portal)/member/summer-camp/pre-signup-view.tsx`
- `src/app/(portal)/member/summer-camp/post-signup-view.tsx`
- `src/app/(portal)/member/summer-camp/summer-camp-hero.tsx`
- `src/app/(portal)/member/summer-camp/summer-camp-pitch.tsx`
- `src/app/(portal)/member/summer-camp/attendee-preview.tsx`
- `src/app/(portal)/member/summer-camp/attendee-list.tsx`
- `src/app/(portal)/member/summer-camp/night-picker.tsx`
- `src/app/(portal)/member/summer-camp/cost-breakdown.tsx`
- `src/app/(portal)/member/summer-camp/rsvp-status-banner.tsx`
- `src/app/(portal)/member/summer-camp/event-itinerary.tsx`
- `src/app/(portal)/member/summer-camp/packing-checklist.tsx`
- `src/app/(portal)/member/summer-camp/event-links.tsx`
- `supabase/migrations/00097_enhance_summer_camp.sql`

### Modified files:
- `src/app/(portal)/member/summer-camp/page.tsx` — conditional rendering split
- `src/app/(portal)/member/summer-camp/rsvp-form.tsx` — NightPicker, day-trip toggle
- `src/app/(portal)/member/summer-camp/actions.ts` — updated RSVP payload

## Implementation Order

1. **Migration** — add columns, modify RSVP schema
2. **Page split** — refactor page.tsx into pre/post signup conditional
3. **Pre-signup components** — Hero, Pitch, AttendeePreview, CostBreakdown
4. **RSVP form update** — NightPicker, day-trip toggle, cost calculation
5. **Post-signup components** — StatusBanner, Itinerary, AttendeeList, PackingChecklist, EventLinks
6. **Admin tooling** — ability to populate the new event fields (separate card)
