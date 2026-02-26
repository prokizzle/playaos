# Apply Form DaisyUI Redesign

## Overview

Rebuild the application wizard using pure DaisyUI components. Clean and minimal structure with playful waffle-themed accents.

## Visual Design

### Page Layout
- Brand yellow background (existing)
- Centered container, max-width 600px
- White card (`card bg-base-100 shadow-lg`) pops against yellow

### Card Structure (top to bottom)
1. **Steps indicator** - DaisyUI `steps` component, horizontal
2. **Step header** - Icon + title + description
3. **Form fields** - Labels above inputs, DaisyUI bordered style
4. **Navigation** - Back (ghost) left, Continue (primary) right
5. **Auto-save indicator** - Fixed position/opacity, no layout shift

### Colors & Accents
- Primary buttons: Golden/amber (waffle theme)
- Step icons: Emoji or Lucide icons per step
- Completed steps: Filled primary color
- Current step: Highlighted
- Future steps: Muted outline

## Step Content

### Step 1 - Contact (📋)
- Title: "Let's start with your info"
- Fields: First name + Last name (grid), Email (disabled), Phone
- Referral badge if applicable

### Step 2 - Connection (🔗)
- Title: "Your connection to us"
- Fields: How heard (textarea), Referrer search, Burning Man before (radio)
- First-timer welcome alert

### Step 3 - Logistics (🏕️)
- Title: "Camp logistics"
- Fields: Shelter type (radio), Shelter mates (text), Ticket status (radio)

### Step 4 - Participation (🛠️)
- Title: "Build & Strike"
- Fields: Build available (checkbox), Arrival, Skills, Strike available (checkbox), Departure, Help description

### Step 5 - About (✨)
- Title: "Tell us about yourself"
- Fields: About yourself (textarea), Agree to principles (checkbox)
- Submit button

## Components

### DaisyUI Classes Used
- Card: `card bg-base-100 shadow-lg`
- Steps: `steps steps-horizontal`
- Inputs: `input input-bordered w-full`
- Textarea: `textarea textarea-bordered w-full`
- Buttons: `btn btn-primary`, `btn btn-ghost`
- Radio: `radio radio-primary`
- Checkbox: `checkbox checkbox-primary`
- Alert: `alert alert-error`, `alert alert-info`
- Badge: `badge`

### Form Control Pattern
```html
<div class="form-control w-full">
  <label class="label">
    <span class="label-text">Field Label</span>
  </label>
  <input type="text" class="input input-bordered w-full" />
  <label class="label">
    <span class="label-text-alt text-error">Error message</span>
  </label>
</div>
```

## Interactions

### Validation
- Validate on Continue click
- Show inline errors below fields
- Scroll to first error

### Auto-save
- Save on step navigation
- Indicator uses opacity transition (no layout shift)
- States: idle (invisible), saving, saved, error

### Navigation
- Back: `btn btn-ghost`
- Continue: `btn btn-primary`
- Final step: "Submit Application" with loading spinner

## Responsive

- Steps: Full labels on desktop, abbreviated/icons on mobile
- Name fields: Side-by-side on desktop, stacked on mobile
- Card padding adjusts for mobile

## Implementation Plan

1. Create new DaisyUI step components (not modifying Catalyst)
2. Build reusable form field wrapper component
3. Rebuild each step using pure DaisyUI
4. Update wizard to use new components
5. Style the steps indicator
6. Add auto-save indicator with opacity transition
