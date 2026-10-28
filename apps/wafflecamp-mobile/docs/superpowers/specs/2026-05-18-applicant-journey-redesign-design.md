# Applicant Journey Redesign

**Date:** 2026-05-18
**Status:** Approved (pending user review of this spec)
**Scope:** Full applicant journey — welcome → apply-info → apply-requirements → 6-step wizard → status — with new foundation primitives, dark mode, native autofill, and a city autocomplete restricted to major metros.

## Context

The applicant wizard at `app/(applicant)/application/index.tsx` is the membership application for Waffles & House. A code-level audit (see `docs/skills/signup-flow-cro.md` for the CRO rubric this is held against) surfaced 5 critical UX failures and 7 high-priority CRO/UX failures. The most consequential:

- **No per-step validation gate.** `handleSaveAndContinue` advances regardless of field state. Backend `stripEmptyEnums` silently swallows empty enums. Users reach Review with `"-"` in every row.
- **Personal info absent from Review.** The summary in `review-summary.tsx` shows steps 2–4 only; users can't verify their name/phone without back-navigating.
- **10 Principles checkbox has no link.** Users agree to a document they haven't seen.
- **Disabled Submit gives no reason.** `disabled={!canSubmit}` with no explanation; the green "ready" banner appears only when valid.
- **No save-and-exit affordance.** The only escape is a destructive "Sign Out" link at the bottom.
- **Inconsistent step card design.** Step 2 (Background) uses Paper `Card.Title` + `mode="outlined"`; Steps 1/3/4/5 use a custom icon-circle header. No shared primitive.
- **Hardcoded light-mode hex throughout** — `#dbeafe`, `#3b82f6`, `#d1fae5`, `#10b981`, `#ede9fe`, `#8b5cf6`, `#f0fdf4`, `#22c55e`, etc. — breaks dark mode and bypasses MD3 tokens.
- **Highest-friction question is buried last.** The 50-character "Why do you want to join?" essay sits inside the Review step, hit when users are fatigued.
- **No native autofill wiring.** Name/phone fields don't set `autoComplete` or `textContentType`, so iOS Quick Type and Android Autofill never offer Contacts values.

The redesign treats completion as a floor, applicant quality as the dial, and camp personality as the finish.

## Decisions (locked during brainstorming)

| Axis | Decision |
|---|---|
| Primary goal | Completion floor + quality dial + personality finish (weighted) |
| Scope | Full applicant journey (welcome, apply-info, apply-requirements, wizard, status) |
| Tone | Friendly-Crafty — warm, grounded, witty without being silly; "why we ask" microcopy |
| Step model | 6 steps: Basics → **Story** → Background → Camp → Contribute → Review |
| Dark mode | Full dark mode in this initiative; all new components MD3-token-driven |
| Shipping approach | Foundation PR (primitives, no user-visible change) → Journey PR (rebuild each screen) |
| DB schema | Locked. No new columns or renames. `home_city` already exists on `profiles`. |
| Enum option sets | Locked. `HOW_HEARD_OPTIONS`, `SHELTER_TYPE_OPTIONS`, `TICKET_STATUS_OPTIONS`, `BUILD_SKILLS`, `STRIKE_SKILLS` unchanged. |
| Brand imagery | Locked. Cat memes on status screen, mascot (`acid-cat-9.jpg`), logo, building photo, waffle texture all preserved. |
| 10 Principles wording | Locked verbatim. Linkable to a modal/sheet with the full text. |
| City UX | Mapbox autocomplete restricted to `MAJOR_METROS` only via proximity matching. |

## Architecture

```text
PR 1 (Foundation) — no user-visible change
└── components/forms/        new primitives, fully theme-driven, light + dark snapshots
    ├── WizardShell.tsx
    ├── StepCard.tsx
    ├── FormTextInput.tsx           wraps Paper TextInput with autofill role mapping
    ├── ChipGroup.tsx               single-select chip row with 8px gap, MD3 selection state
    ├── MultiChipGroup.tsx          multi-select; internal string[] with serialize prop
    ├── FieldLabel.tsx              label + required marker + helper + error
    ├── DateGridPicker.tsx          bottom-sheet of large date cards (replaces Paper Menu)
    ├── NoticeCard.tsx              info | success | warn | danger variants
    ├── ChecklistRow.tsx            bullet-row primitive used by apply-requirements & summary
    └── CityAutocompleteField.tsx   Mapbox + MAJOR_METROS restriction
├── hooks/
│   └── use-step-validation.ts      Zod-driven step gate
├── lib/theme/
│   ├── colors.ts                   extends MD3LightTheme/MD3DarkTheme
│   ├── typography.ts               adjusted line-heights, slight headline tightening
│   └── motion.ts                   spring/timing constants for transitions, success, banners
└── lib/content/
    ├── applicant-copy.ts           wizard headers/subheads/helper text/disabled banners
    ├── ten-principles.ts           verbatim 10 Principles text for the modal
    ├── major-metros.ts             ~150 curated metros with lat/lon + aliases
    └── status-imagery.ts           typed re-export of the existing STATUS_IMAGES literal

PR 2 (Journey) — uses primitives, replaces screens
└── app/(applicant)/application/index.tsx   becomes a thin orchestrator over WizardShell
├── components/applicant/application/
│   ├── step-basics.tsx       + step-basics.schema.ts
│   ├── step-story.tsx        + step-story.schema.ts
│   ├── step-background.tsx   + step-background.schema.ts
│   ├── step-camp.tsx         + step-camp.schema.ts
│   ├── step-contribute.tsx   + step-contribute.schema.ts
│   ├── step-review.tsx       + step-review.schema.ts
│   └── review-summary.tsx    includes name + phone + city
├── app/(applicant)/status.tsx              re-skinned with NoticeCard, MD3 tokens
├── app/(auth)/apply-info.tsx               theme-driven background, NoticeCard for sections
├── app/(auth)/apply-requirements.tsx       NoticeCard variants, ChecklistRow for commitments
└── app/(auth)/welcome.tsx                  small theme touch-ups; dues range line added
```

## PR 1 — Foundation primitives

Lands the primitives in isolation. **No screen consumes them in PR 1.** Each primitive ships with unit tests and light/dark snapshots so regressions in PR 2 are caught fast.

### 1.1 `WizardShell`

```tsx
interface WizardShellProps {
  steps: ReadonlyArray<{ id: string; label: string; icon: string }>;
  currentStepIndex: number;
  canAdvance: boolean;
  disabledReason?: string;          // shown above Continue when canAdvance is false
  autoSaveStatus: 'idle' | 'saving' | 'saved' | 'error';
  isFirstStep: boolean;
  isLastStep: boolean;
  onBack: () => void;
  onContinue: () => void;
  onSubmit: () => void;
  isSubmitting?: boolean;
  onSaveAndExit: () => void;        // header kebab → status screen
  onSignOut: () => void;
  onDeleteDraft: () => void;
  children: React.ReactNode;        // the active step body
}
```

Renders:
- Sticky header: 6 segmented progress bits (gray / amber-current / green-done), step label + index, time anchor ("~5 min total" / "You're almost done"), auto-save pill, overflow kebab menu (Save & finish later / Sign out / Delete draft)
- ScrollView body for the step content, KeyboardAvoiding wrapping it (`behavior: 'padding'` on iOS)
- Sticky footer: Back (or empty for step 1) + Continue/Submit. When `canAdvance` is false, the dashed amber `disabledReason` banner appears above Continue.

Replaces ad-hoc UI in `app/(applicant)/application/index.tsx` lines 161–256.

### 1.2 `StepCard`

```tsx
interface StepCardProps {
  icon: string;                     // MaterialCommunity glyph
  title: string;
  subtitle?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}
```

Single layout: 36px icon chip + title + subtitle, body slot, optional footer slot. Always renders with `surfaceContainer` color, MD3 elevation 1, 14px radius. Replaces five inconsistent step layouts across `step-info.tsx`, `step-background.tsx`, `step-camp.tsx`, `step-participate.tsx`, `step-review.tsx`.

### 1.3 `FormTextInput` (with native autofill)

```tsx
type Autofill =
  | 'given-name'
  | 'family-name'
  | 'tel'
  | 'email'
  | 'name'
  | 'address-city'
  | 'one-time-code';

interface FormTextInputProps extends Omit<TextInputProps, 'autoComplete' | 'textContentType'> {
  label: string;
  required?: boolean;
  autofill?: Autofill;
  helperText?: string;
  errorText?: string;
}
```

Derives platform-correct autofill props from the `autofill` role:

| `autofill` | `autoComplete` (RN unified) | `textContentType` (iOS) | `keyboardType` | `autoCapitalize` | `autoCorrect` | `spellCheck` |
|---|---|---|---|---|---|---|
| `given-name` | `name-given` | `givenName` | default | `words` | false | false |
| `family-name` | `name-family` | `familyName` | default | `words` | false | false |
| `tel` | `tel` | `telephoneNumber` | `phone-pad` | `none` | false | false |
| `email` | `email` | `emailAddress` | `email-address` | `none` | false | false |
| `name` | `name` | `name` | default | `words` | false | false |
| `address-city` | `postal-address-locality` | `addressCity` | default | `words` | false | false |
| `one-time-code` | `sms-otp` | `oneTimeCode` | `number-pad` | `none` | false | false |

Also sets `importantForAutofill="yes"` on Android. RN 0.83 supports unified `autoComplete` on both platforms; iOS `textContentType` is set as well for Quick Type bar reliability on older devices.

### 1.4 `ChipGroup` and `MultiChipGroup`

Wrap Paper `Chip` with:
- 8px gap between chips (current `gap: 4` fails WCAG hit-target spacing)
- MD3 `secondaryContainer` selection state with `showSelectedOverlay`
- Optional `helperText` and `errorText`
- `MultiChipGroup` stores internally as `string[]`; exposes `value: string[]`, `onChange: (string[]) => void`, plus a `serialize: (string[]) => string` prop. The wizard's auto-save layer calls `serialize` so the wire format stays comma-joined (`buildSkills: 'Carpentry,Welding'`) without the rest of the codebase having to know.

### 1.5 `FieldLabel`

```tsx
interface FieldLabelProps {
  label: string;
  required?: boolean;
  helperText?: string;
  errorText?: string;
}
```

Standalone label primitive for fields that aren't `FormTextInput` (chip groups, switches, date pickers). Renders a red `*` after `label` when `required`.

### 1.6 `DateGridPicker`

Replaces the Paper `Menu` used for `BUILD_ARRIVAL_OPTIONS` and `STRIKE_DEPARTURE_OPTIONS` in `step-participate.tsx`. Opens a bottom sheet of large date cards (each ~64px tall, easy tap targets). Up to 6 dates per range, so vertical scrolling is unnecessary.

### 1.7 `NoticeCard`

```tsx
interface NoticeCardProps {
  variant: 'info' | 'success' | 'warn' | 'danger';
  title?: string;
  children: React.ReactNode;
}
```

Theme-driven backgrounds via tokens (`primaryContainer` / `successContainer` / `tertiaryContainer` / `dangerContainer`). Replaces:
- The inline notice blocks in `status.tsx` (currently hardcoded `#3b82f6`/`#22c55e`)
- The `theme.colors.errorContainer` hack in `apply-requirements.tsx`
- The green "ready to submit" banner in `step-review.tsx`
- The cards on `status.tsx` for `pending` / `interview_scheduled`

### 1.7b `ChecklistRow`

```tsx
interface ChecklistRowProps {
  children: React.ReactNode;
}
```

Small primitive: leading-aligned bullet (theme-driven dot, not the `•` glyph) + body slot. Used by:
- `apply-requirements.tsx` for the Commitments list (replaces the inline `•` text rows)
- The Review summary in Step 6 when rendering parsed multi-chip skill lists

### 1.8 `CityAutocompleteField`

```tsx
interface CityAutocompleteFieldProps {
  label: string;
  value: string;                   // canonical MAJOR_METROS.name or empty
  onChange: (value: string) => void;
  helperText?: string;
}
```

Uses Mapbox Geocoding API with `types=place`, restricted client-side to `MAJOR_METROS`. See § 1.13 for full behavior.

### 1.9 `useStepValidation` hook

```tsx
function useStepValidation<S extends z.ZodSchema>(
  schema: S,
  formData: unknown,
): {
  canAdvance: boolean;
  errors: Record<string, string>;     // keyed by field path
  firstError?: string;                // first error message in declaration order
  validate: () => boolean;            // imperative — fires fresh safeParse, returns canAdvance
};
```

`safeParse`-driven. `firstError` powers the `WizardShell` disabled banner. Each step exports its own Zod schema from a sibling `.schema.ts` file:

```ts
// step-basics.schema.ts
export const stepBasicsSchema = z.object({
  firstName: z.string().trim().min(1, "We need your first name"),
  lastName: z.string().trim().min(1, "We need your last name"),
  phone: z.string().regex(/^[\d\s().+-]{7,}$/, "Phone needs to look like a phone number"),
  homeCity: z.string().optional(),   // optional, restricted to MAJOR_METROS at the field level
});
```

### 1.10 Theme tokens

`lib/theme/colors.ts` extends `MD3LightTheme` and `MD3DarkTheme`. Token mapping:

| Token | Light | Dark | Use |
|---|---|---|---|
| `primary` | `#b45309` (waffle amber) | `#fcd34d` | CTAs, current-step progress bit |
| `primaryContainer` | `#fef3c7` (cream) | `#451a03` (deep brown) | StepCard surface, primary chips selected state |
| `secondary` | `#365314` (deep olive) | `#bef264` (lime) | Accent links, secondary chips |
| `tertiary` | `#1d4ed8` (info blue) | `#93c5fd` | "What happens next" info cards on status |
| `surfaceWarm` *(new)* | `#fffbeb` | `#1c1917` | Page background — replaces hardcoded `#fffbeb` in apply-info |
| `dangerContainer` *(new)* | `#fee2e2` | `#7f1d1d` | "Not a service camp" warning surface |
| `successContainer` *(new)* | `#dcfce7` | `#14532d` | Submit-success banner, status approved |
| `onSurfaceVariant` | MD3 default | MD3 default | Field helper text, subtitles |
| `outline` / `outlineVariant` | MD3 default | MD3 default | Borders, dividers |

**Every hardcoded hex in the source tree is migrated to a token during PR 2.** Audit set: `#dbeafe`, `#3b82f6`, `#d1fae5`, `#10b981`, `#ede9fe`, `#8b5cf6`, `#f0fdf4`, `#22c55e`, `#bbf7d0`, `#eff6ff`, `#4b5563`, `#fffbeb` (`status.tsx`, `apply-info.tsx`, all `step-*.tsx`).

### 1.11 Typography

Keep MD3's variant scale (Paper components already use it). `lib/theme/typography.ts` builds `campFonts` by starting from `lightTheme.fonts` (from `lib/paper-fonts.ts`, preserving Fraunces/Inter) and applying two adjustments:
- `letterSpacing: -0.4` on `headlineSmall` and `headlineMedium` for tighter StepCard titles.
- `lineHeight: 1.55 × fontSize` on `bodyMedium` for breathable helper text.

Custom font families (Fraunces for display, Inter for body) are preserved via composition with `lib/paper-fonts.ts` — no fallback to the system stack.

### 1.12 Motion

`lib/theme/motion.ts` exports timing constants and spring configs. Powered by `react-native-reanimated` v3 (already in deps).

| Animation | Where | Spec | Reduced-motion fallback |
|---|---|---|---|
| Step transition | between wizard steps | 280ms slide-fade left, `Easing.out(Easing.quad)` | Instant |
| StepCard mount | on step change | 240ms fade-up 8px, 40ms after slide | Opacity only |
| Disabled banner | when `canAdvance` flips false | 200ms fade-in + 4px slide | Opacity only |
| Chip selection | tap | 120ms scale 0.96 → 1.0 + color tween | Color tween only |
| Submit success | on Step 6 → status | 600ms confetti burst | No confetti; instant route |
| Progress bit "done" | on advance | 200ms gray → green tween; 600ms pulse on current | Color tween only |

All animations honor `AccessibilityInfo.isReduceMotionEnabled()`.

### 1.13 Mapbox city autocomplete

**Provider:** Mapbox Geocoding API. Reasons: 100k requests/month free tier (~10k applications/mo would still be free), 4× cheaper than Google Places after free tier, no SDK required (plain `fetch`), token is public and restrictable by app bundle.

**Env var:** `EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN`. Added to `.env`, EAS secrets, and the Environment section of `CLAUDE.md`. Restricted to the iOS bundle ID and Android SHA-1 fingerprint in Mapbox's dashboard.

**Endpoint:**

```text
GET https://api.mapbox.com/geocoding/v5/mapbox.places/{encodedQuery}.json
  ?types=place
  &autocomplete=true
  &limit=5
  &access_token=$EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN
```

**`MAJOR_METROS` data:**

```ts
// lib/content/major-metros.ts
export interface MajorMetro {
  name: string;
  region: string;           // "CA, USA" / "BC, Canada" / "Tel Aviv, Israel"
  lat: number;
  lon: number;
  aliases?: string[];
}

export const MAJOR_METROS: MajorMetro[] = [
  { name: 'San Francisco', region: 'CA, USA', lat: 37.7749, lon: -122.4194, aliases: ['SF', 'San Fran', 'Bay Area'] },
  { name: 'Oakland', region: 'CA, USA', lat: 37.8044, lon: -122.2712 },
  { name: 'Los Angeles', region: 'CA, USA', lat: 34.0522, lon: -118.2437, aliases: ['LA'] },
  { name: 'New York City', region: 'NY, USA', lat: 40.7128, lon: -74.0060, aliases: ['NYC', 'New York'] },
  // ~150 entries total — US top 50 metros + 30 international Burner-heavy cities
];
```

Initial seed of ~150 entries; final list is curated by querying the existing `profiles.home_city` distribution in the directory data once the foundation PR lands (out of scope to do here — flagged as a coordination item in § 6).

**Restriction & dropdown rendering:**

1. User types → 300ms debounce → Mapbox query fires.
2. For each Mapbox result, resolve to a `MAJOR_METROS` entry:
   - **Direct match** — Mapbox `text` (or aliases) fuzzy-matches a `MAJOR_METROS.name` or alias (case-insensitive, edit distance ≤ 2). → Map directly.
   - **Proximity match** — no name match; compute Haversine distance from Mapbox result's `center` to every `MAJOR_METROS` entry; if closest is < 50 mi, map to that.
   - **No match** — Mapbox result is > 50 mi from any major metro. Discarded.
3. Dedupe: multiple Mapbox results resolving to the same metro collapse to one dropdown row.
4. Render rows:
   - Direct match: `"San Francisco · CA, USA"`
   - Proximity match: `"San Francisco · CA, USA"` with subtitle `"matched from Pleasanton, CA"`
5. On pick: `onChange(metro.name)` — `home_city` is always the canonical `MAJOR_METROS.name` string. Never raw Mapbox output.

**Empty state:** When the typed query has results but none resolve to a metro, show a single info row:
> *No major metros found near that location. Try a larger city you live near, or leave blank.*

**Resilience:**
- Mapbox fetch fails (network, 5xx, timeout): degrade to free-form `FormTextInput` with no dropdown; helper text changes to `"Type your city"`. Logged via `lib/logger`.
- Mapbox 401 / invalid key: same as above, plus Sentry error-level log. Should never happen in prod.
- Offline: no dropdown, free-form input. User can pick a metro later by re-editing the field once online (but the field is optional anyway).

**Haversine helper:** `lib/geo/haversine.ts` — pure function, unit tested.

**Fuzzy match helper:** `lib/geo/fuzzy-match.ts` — case-insensitive, edit distance ≤ 2, prioritizes alias > name > region. Unit tested.

### 1.14 Tests for PR 1

- **Unit (vitest):**
  - `useStepValidation` — schema pass/fail, `firstError` ordering, `validate()` imperative correctness
  - `FormTextInput` — autofill role prop derivation matrix
  - `MultiChipGroup` — `string[]` ↔ comma-joined serialization round-trip
  - `CityAutocompleteField` — fuzzy match precedence, Haversine distance, proximity threshold (50 mi), dedupe behavior, restriction filter (Pleasanton resolves to SF, Antarctica returns empty), 401/network fallback
  - `lib/geo/haversine.ts` — known-distance fixtures (SF↔Oakland, SF↔LA, SF↔NYC)
- **Snapshot:** every primitive in light + dark mode, with selected / unselected / error states.

## PR 2 — The new wizard

### 2.1 Step model

| # | Step | Fields | Validation gate (`canAdvance`) | Header / subtitle |
|---|---|---|---|---|
| 1 | **Basics** | firstName, lastName, phone, homeCity *(optional)* | `firstName`, `lastName` non-empty (trimmed); `phone` matches `/^[\d\s().+-]{7,}$/`; `homeCity` either empty or one of `MAJOR_METROS.name` | "Let's start with the basics" / "30 seconds. We use this to reach you." |
| 2 | **Story** | aboutYourself | `aboutYourself.length ≥ 50` after trim | "Tell us your story" / "Why do you want to be part of Waffles & House?" |
| 3 | **Background** | howHeard, burningManBefore | Both equal to a valid enum value from their option sets | "How'd you find us?" / "Two quick questions about where you're coming from." |
| 4 | **Camp** | shelterType, ticketStatus, shelterMates *(optional)* | `shelterType` and `ticketStatus` are valid enums | "Where you'll lay your head" / "Shelter and ticket — we coordinate logistics around these." |
| 5 | **Contribute** | buildAvailable, strikeAvailable; if either is true: corresponding `*Arrival`/`*Departure` (`BUILD_ARRIVAL_OPTIONS`/`STRIKE_DEPARTURE_OPTIONS`) + ≥1 skill from `BUILD_SKILLS`/`STRIKE_SKILLS` | If `buildAvailable`: `buildArrival` selected, `buildSkills` non-empty. Same for strike. If both false: pass. | "How will you pitch in?" / "Camps are built and broken down by hand. Most members help with one." |
| 6 | **Review** | agreesToPrinciples *(via 10P modal link)*, plus read-only summary of steps 1–5 | `agreesToPrinciples === true`; the schemas for all prior steps must currently pass | "Look good?" / "A quick check before you send it off." |

### 2.2 Step 1 — Basics (field order)

1. First name *(required, `autofill="given-name"`)*
2. Last name *(required, `autofill="family-name"`)*
3. Phone *(required, `autofill="tel"`)* — helper: *"We only text you when something matters — interview, decisions, build week."*
4. Home city *(optional, `CityAutocompleteField`)* — helper: *"Optional. Helps us coordinate rides + know where the camp is coming from."*
5. Email *(read-only, current behavior preserved)*

### 2.3 Step 5 — Contribute (multi-select skill behavior)

`MultiChipGroup` internally manages `string[]`. Wire format remains comma-joined string in the API payload (`stripEmptyEnums` / `useSaveDraft`) via the `serialize` prop. No DB schema change. The Review summary on Step 6 renders the parsed list as a clean `"Carpentry, Cooking"` instead of raw `"Carpentry,Cooking"`.

### 2.4 Step 6 — Review

`ReviewSummary` is rewritten to include name, phone, **and** city alongside the existing fields. Each row has an inline edit-pencil button → `setCurrentStep(idx)` for the step that owns that field. Form state is preserved (state lives in the parent wizard screen).

10 Principles row: `<Checkbox>` + label *"I agree to follow the [10 Principles]"* where `[10 Principles]` is a Pressable that opens a modal with the verbatim 10 Principles text from `lib/content/ten-principles.ts`.

The "ready to submit" green banner is replaced by the standard `WizardShell` disabled-banner pattern — when the gate fails, banner tells the user what's missing (almost always "Agree to the 10 Principles to send").

### 2.5 Header overflow menu (replaces "Sign Out" link)

`WizardShell` header includes a kebab menu with three actions:
- **Save and finish later** → `router.replace('/(applicant)/status')` (auto-save covers persistence; no extra mutation)
- **Sign out** → existing `signOut()` from `hooks/use-sign-out`
- **Delete draft** → new mutation `useDeleteDraft()` that calls the admin app's `/api/applications/draft` DELETE; on success routes to `(auth)/welcome`. Confirmation dialog before firing.

### 2.6 Auto-save behavior

`useAutoSaveDraft` hook unchanged. Wizard passes `currentStep` and `formData` to it as before. The new addition: when Continue is tapped, `useStepValidation.validate()` runs first; if it fails, the auto-save is *not* cancelled but the step does not advance.

## PR 2 — Journey screens

### 3.1 `(applicant)/status.tsx`

- Wrap status content in `<StepCard>`. Status images stay 1:1 — `STATUS_IMAGES` moves into `lib/content/status-imagery.ts` so the wizard's submit-success state can also borrow `waffle-eyes-cat.png`.
- Hardcoded notice hex → `<NoticeCard variant="info|success">`.
- New transient state: `submitted_just_now` — for 10 seconds after submit, show the success cat plus a one-shot reduced-motion-aware confetti burst. Implemented via a 10s timer in `useApplication` or a `lastSubmittedAt` field on the response (whichever the admin app endpoint exposes). After expiry, falls through to `pending`.
- "What happens next?" card and the informational notices for `pending`/`invite_sent`/`interview_scheduled`/`approved`/`waitlisted` all use `NoticeCard`. No copy changes.

### 3.2 `(auth)/apply-info.tsx`

- Background `#fffbeb` → `theme.colors.surfaceWarm` (cream in light, near-black in dark).
- Three collapsible sections (Events / Contributing / Dues) keep their behavior but each section's content wraps in `<StepCard>` with `react-native-reanimated` spring-animated expand instead of `LayoutAnimation` (which is jarring on iOS 17+).
- Waffle-texture hero opacity adapts in dark mode (lower opacity to avoid noise on a dark surface).
- All `theme.colors.*` references already in use stay; the only change is removing the hardcoded background.

### 3.3 `(auth)/apply-requirements.tsx`

- "This is Not a Service Camp" → `<NoticeCard variant="danger">` using `dangerContainer` surface. Drops the `theme.colors.errorContainer` hack.
- Commitments bullets → `<ChecklistRow>` (a small primitive added in PR 1 alongside `NoticeCard`; small enough to define here without bloating the foundation). "Follow the 10 Principles" bullet becomes a Pressable that opens the same `TenPrinciplesModal` used in Step 6.
- "Camp Dues" card: no copy change; theme-driven surface.

### 3.4 `(auth)/welcome.tsx`

- Stays cinematic; outlined "Sign In" button switches `rgba(255,255,255,0.4)` border to `theme.colors.outline` so the button adapts if the hero image is ever swapped.
- Add a one-line caption above the buttons: *"Dues from $995 · scholarships available"* (seeds financial-commitment expectation before apply-requirements).

### 3.5 `(auth)/otp-verify.tsx` (drive-by)

Wire `autofill="one-time-code"` on the OTP input via `FormTextInput`. Enables iOS Quick Type auto-paste of SMS codes — small change, large completion-rate win on the auth side.

## Data flow & API contract

```text
Step component        local state via useState, controlled inputs
   ↓
WizardShell           reads useStepValidation(schema, formData)
                      Auto-save debounced 1.5s via useAutoSaveDraft (unchanged)
   ↓
useSaveDraft          existing mutation, payload now includes homeCity
   ↓
admin app /api/applications/draft
   ↓
profiles (name, phone, home_city) + applications (other fields)
```

**Coordination item:** The admin app's `/api/applications/draft` endpoint must accept a `homeCity` field on the request body and write it to `profiles.home_city`. This is a **prerequisite checkpoint** for PR 2 merge — see § 6.

## Error handling

| Source | Old behavior | New behavior |
|---|---|---|
| Empty required field on Continue | Silent advance; backend strips empties | `useStepValidation` blocks `canAdvance`; `WizardShell` shows `disabledReason` banner |
| `aboutYourself < 50` chars | Submit greyed at end | Continue greyed on Step 2 with banner "Continue once you've added at least 50 characters. You're at {n}." |
| Auto-save failure (transient) | "Save failed" text near progress bar; no retry | Snackbar via `useToastStore().showToast('error', '...')` with **Retry** action; pill in header turns amber |
| Explicit save on Continue fails | `Alert.alert('Error', ...)` modal | Snackbar with retry. Step does not advance. |
| Submit failure | `Alert.alert('Error', ...)` | Snackbar; StepCard flashes danger border once; button label reverts to "Send it ✨" for retry |
| Mapbox network/5xx | n/a | Silent degradation to free-form input; logged via `lib/logger` |
| Mapbox 401 / invalid key | n/a | Sentry error log; field becomes free-form |
| `member_current_year` view missing | already-handled fallback | Unchanged |
| `getMyProfile` returns "New User" placeholder | hardcoded magic check at lines 53–55 of index.tsx | Stays; moves to `PLACEHOLDER_NAME` constant in `lib/queries/profiles.ts` so the coupling is named |

## Telemetry (Sentry breadcrumbs)

Added via `lib/logger.ts` calls inside `WizardShell` and `CityAutocompleteField`:

- `wizard.step.entered { step }`
- `wizard.step.advanced { from, to }`
- `wizard.step.blocked { step, reason }`
- `wizard.autosave.failed { step }`
- `wizard.submit.success`
- `wizard.submit.failed { reason }`
- `city.suggestion.matched { typed, matched, distanceMi }`
- `city.suggestion.no_metro_nearby { typed }`

These power a Sentry-side funnel for step drop-off, blocked-reason distribution, and save-failure rates.

## Testing strategy

| Layer | Tool | Tests |
|---|---|---|
| Pure logic | vitest | Each step's Zod schema, `useStepValidation`, Haversine fixtures, fuzzy matcher precedence, autofill prop derivation, comma-string serializer |
| Component render | vitest + react-test-renderer | Light + dark snapshots for `StepCard`, `WizardShell` (including disabled-banner state), `NoticeCard` (all 4 variants), `MultiChipGroup` (selected/unselected), `CityAutocompleteField` (loading / results / empty / error) |
| Hooks | vitest | `useAutoSaveDraft` (existing coverage), `useStepValidation` (new) |
| Integration E2E | Maestro | `e2e-applicant-full.yaml` updated for the 6-step flow including city autocomplete picking; staged Mapbox fixture for determinism |
| iOS Detox smoke | Detox | `e2e/applicant-shell.test.js` — step 1 → step 2 advances when valid, stays put when invalid |
| Visual / Manual | manual + `axiom:simulator-tester` | Light + dark mode pass on every screen; reduced-motion verification |

**Mock layer:** `__mocks__/mapbox.ts` (registered in `vitest.config.ts` `resolve.alias`) returns deterministic fixtures for "SF" / "Pleasanton" / "antarctica" / network-failure cases.

## Rollout plan

### Step 1 — Foundation PR
Branch: `feat/applicant-foundation`.
- Land all `components/forms/*` primitives, `hooks/use-step-validation.ts`, `lib/theme/*`, `lib/content/applicant-copy.ts`, `lib/content/ten-principles.ts`, `lib/content/major-metros.ts`, `lib/content/status-imagery.ts`, `lib/geo/*`.
- No screen imports them yet. No user-visible change.
- Adds `EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN` to env config + EAS secrets + CLAUDE.md.
- All primitives ship with vitest unit tests and light/dark snapshots.

### Step 2 — Admin app endpoint coordination
- Confirm `/api/applications/draft` accepts `homeCity` field and writes to `profiles.home_city`.
- If it doesn't, open a tracking ticket against `../waffles-admin-app` and block the Journey PR until it's deployed.

### Step 3 — Journey PR
Branch: `feat/applicant-journey`.
- Rewrite `app/(applicant)/application/index.tsx` as a thin orchestrator using `WizardShell`.
- New `step-basics.tsx`, `step-story.tsx`, `step-background.tsx`, `step-camp.tsx`, `step-contribute.tsx`, `step-review.tsx` (and their `.schema.ts` siblings) replace `step-info.tsx`, `step-background.tsx`, `step-camp.tsx`, `step-participate.tsx`, `step-review.tsx`.
- Re-skin `(applicant)/status.tsx`, `(auth)/apply-info.tsx`, `(auth)/apply-requirements.tsx`, `(auth)/welcome.tsx` using the new tokens and `NoticeCard`.
- Wire `autofill="one-time-code"` on `otp-verify.tsx`.
- Run the Maestro suite (`applicant-full`) against both light + dark modes.
- Manual QA pass with `axiom:simulator-tester` per platform.

## Open questions

1. **Final `MAJOR_METROS` curation.** The seeded ~150 list is a starting point. After PR 1 lands we should run a one-off query against `profiles.home_city` distribution in production to make sure no large existing member city is missing from the list. If material gaps exist, the list is amended in a follow-up content commit (no code change required).
2. **Admin app `/api/applications/draft` accepts `homeCity`?** If yes, no admin-side change is needed. If no, blocks the Journey PR.
3. **Mapbox token billing.** Free tier covers expected volume by an order of magnitude. Confirm the workspace is on a free Mapbox account or migrate to one before token issuance.
4. **`submitted_just_now` status state.** Either added as a transient client-side computed state from `submittedAt` timestamp (no admin change) or a brief overlay shown only on the submit-success route push (cleanest). Will be decided when writing the implementation plan; both are viable.
