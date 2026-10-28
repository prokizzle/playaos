# WaffleCamp Mobile — Expo Port Design

Port the iOS app (source of truth) to Expo/React Native, replacing both native apps with a single cross-platform codebase.

## Tech Stack

| Layer | Choice | Rationale |
|-------|--------|-----------|
| Framework | Expo ~54, React Native 0.81, Expo Router ~6 | Already scaffolded, file-based routing |
| Data (server) | TanStack Query + Supabase JS | Direct DB access, caching, background refetch |
| Data (client) | Zustand | Lightweight stores for auth and UI state |
| Styling | NativeWind (Tailwind CSS) | Utility-first, maps iOS design tokens directly |
| Auth | Supabase Auth (Apple + Google + OTP) | All three methods, SDK handles token refresh |
| CMS | Storyblok (`@storyblok/react`) | Same stories as admin web app |
| Testing | Vitest + React Native Testing Library | Fast, ESM-native, avoids Jest config pain |
| E2E | Maestro | Device-level flow testing |

## Architecture

```
wafflecamp-mobile/
├── app/                          # Expo Router
│   ├── _layout.tsx               # Auth gate + role redirect
│   ├── (auth)/                   # Sign-in, OTP verify
│   ├── (member)/
│   │   ├── (tabs)/               # Dashboard, Directory, Shifts, Documents, Payments
│   │   ├── profile/
│   │   ├── settings/
│   │   └── onboarding/           # Gates flow
│   ├── (applicant)/
│   │   ├── application/          # 5-step wizard
│   │   └── status.tsx
│   ├── (admin)/
│   │   ├── (tabs)/               # Applications, Inventory, Tasks, Packing Lists
│   │   └── application/[id].tsx
│   └── modal.tsx
├── components/
│   ├── ui/                       # Design system (WaffleButton, WaffleCard, etc.)
│   └── features/                 # Feature-specific components
├── lib/
│   ├── supabase.ts               # Client init
│   ├── storyblok.ts              # Storyblok client init
│   ├── api.ts                    # Next.js API helper for complex ops
│   └── utils.ts
├── stores/
│   ├── auth-store.ts             # Session, role, admin view toggle
│   └── ui-store.ts               # Toasts, sheets, loading
├── hooks/                        # TanStack Query hooks per feature
├── types/                        # TypeScript domain models
├── constants/
│   └── theme.ts                  # Design tokens
├── tailwind.config.ts            # WaffleTheme tokens
├── __tests__/
└── maestro/
```

## Data Layer

### Supabase JS Client (primary)

Direct PostgREST queries for reads. RPC calls or Next.js API for complex mutations (shift signup, document signing, admin actions).

### TanStack Query Hooks

Each screen gets a hook wrapping Supabase queries:

- `useDashboard()`, `useDirectory(search, page)`, `useShifts()`, `useDocuments()`, `usePayments()`, `useProfile()`
- Mutation hooks: `useSignUpForShift()`, `useCancelShift()`, `useUpdateProfile()`, `useSignDocument()`
- Admin: `useAdminApplications(filters)`, `useAdminApplicationDetail(id)`, admin action mutations
- Mutations invalidate related query keys automatically

### Zustand Stores

- **auth-store** — Session, user, role (`member` | `applicant` | `admin`), `activeView` for admin/member toggle, sign-out
- **ui-store** — Toast queue, bottom sheet state, loading overlays

### Data Flow

```
Screen → useFeature() hook → TanStack Query → supabase.from(...).select(...)
                                             → cached, refetched on focus
                                             → { data, isLoading, error }
```

## Design System

### Tailwind Config (from WaffleTheme.swift)

```
spacing: { sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 }
borderRadius: { sm: 4, md: 8, lg: 12, xl: 16 }
```

Colors, typography, and shadows mapped from the iOS design system.

### Components (`components/ui/`)

| Component | Variants |
|-----------|----------|
| WaffleButton | Primary, Secondary, Outlined, Ghost, Destructive, Icon |
| WaffleTextField | Text, Secure, TextArea with error/helper |
| WaffleCard | Card, SectionCard, ListRow, InfoRow |
| WaffleChip | Chip, FilterChip, StatusBadge, CountBadge, Tag |
| WaffleAlert | AlertBanner, Toast, EmptyState, LoadingState, ErrorState |
| WaffleProgress | ProgressBar, StepProgress, Skeleton, Shimmer |
| WaffleForm | Picker, DatePicker, FormSection, FormRow, BottomSheet |
| WaffleAvatar | Avatar with fallback initials |
| WaffleDialog | Confirmation dialogs |

### State Feedback (consistent across all screens)

- Loading: Skeleton/Shimmer
- Empty: EmptyState with illustration + action
- Error: ErrorState with retry
- Success: Data renders, pull-to-refresh available

### Accessibility

All components include `accessibilityLabel` and `accessibilityRole`. Dynamic text sizing via NativeWind. Reduced motion support via `useReducedMotion()`.

## Authentication

### Three Methods

1. Sign in with Apple (`expo-apple-authentication`)
2. Sign in with Google (`@react-native-google-signin/google-signin`)
3. OTP fallback (email/phone → verify code)

All handled by Supabase Auth.

### Auth Flow

1. User signs in → Supabase returns session
2. Auth store updates (session, user)
3. Root layout reads auth state and role:
   - No session → `(auth)` routes
   - Applicant → `(applicant)/`
   - Member → check onboarding gates → `(member)/` or onboarding
   - Admin → `(admin)/` (default admin view)
4. `supabase.auth.onAuthStateChange()` persists session
5. Token refresh handled by SDK

### Admin View Toggle

Admins can switch between admin and member views. `activeView` in the auth store controls which route group renders. Toggle in admin header — no re-auth required.

## Navigation (Expo Router)

### Route Groups by Role

- `(auth)` — Sign in, OTP verification
- `(member)` — Tab navigator: Dashboard, Directory, Shifts, Documents, Payments. Plus Profile, Settings, Onboarding as stack screens
- `(applicant)` — Application wizard (5 steps), status screen
- `(admin)` — Tab navigator: Applications, Inventory, Tasks, Packing Lists. Plus application detail as stack screen

Root layout checks auth state and role, redirects to the correct group.

## Screens

### Member

| Screen | Key Behavior |
|--------|-------------|
| Dashboard | Welcome, payment status, upcoming shifts, shelter, dates, referral link |
| Directory | Searchable member list, pagination, tap → detail modal |
| Shifts | Available / My Shifts tabs, sign up, cancel with confirmation |
| Documents | Unsigned docs list, signature workflow |
| Payments | Status, amount breakdown, history |
| Profile | View/edit personal, emergency, camp, preference sections |
| Settings | Account info, sign out, version, admin toggle (if admin) |
| Onboarding | Horizontal pager: profile fields, shelter, payment, completion |

### Applicant

| Screen | Key Behavior |
|--------|-------------|
| Application Wizard | 5 steps with StepProgress, draft saves per step |
| Application Status | Current status display (draft/pending/approved/rejected/waitlisted/interview) |

### Admin

| Screen | Key Behavior |
|--------|-------------|
| Applications List | Filter by status/year, paginated, application cards |
| Application Detail | Full profile, notes, red flags, actions (approve/reject/waitlist/invite/interview/note) |
| Inventory | Item list with condition tracking |
| Tasks | Task list with status updates |
| Packing Lists | Community lists management |

## Storyblok Integration

### Content Managed

Same stories as the admin web app:

- `apply/apply-signup` — Apply page hero, perks, camp info, events, tiers, email form
- `apply/apply-step-0` — Requirements, commitments, dues explanation
- `members/pay-dues-page` — Hero, scholarship banner, dues cover, tiers, payment, help

### Integration

- `@storyblok/react` SDK, same Content Delivery API token
- `useStoryblokStory(slug)` TanStack Query hook, 1-hour stale time
- Block component mapper (switch/case) renders React Native components
- Three-tier fallback: Storyblok field → app constant → component default

### Skipped for Mobile

- Visual Editor bridge (web only)
- Webhook revalidation (server-side; TanStack Query handles client refetch)
- Draft mode (preview stays in admin web app)

## Testing

### Vitest + React Native Testing Library

| Layer | Coverage |
|-------|----------|
| Stores | Zustand state transitions (auth, UI) |
| Hooks | TanStack Query hooks with mocked Supabase |
| Components | UI component rendering, prop variants |
| Screens | Full screen render with mocked data |
| Storyblok | Block mapper renders, fallback defaults |

### Test Utilities

- `test-utils.tsx` — Wraps with QueryClientProvider, Zustand, NativeWind
- `mocks/supabase.ts` — Mock client
- `mocks/storyblok.ts` — Mock story responses

### Maestro E2E

- `auth-sign-in.yaml` — OTP sign in, verify role redirect
- `member-shifts.yaml` — Browse, sign up, verify
- `applicant-wizard.yaml` — Complete application, check status
- `admin-review.yaml` — Review and approve application

## Implementation Phases

### Phase 1 — Foundation

- NativeWind + Tailwind config with WaffleTheme tokens
- Supabase client init
- Zustand auth store + TanStack Query provider
- Auth screens (Apple, Google, OTP)
- Root layout with auth gate and role routing
- Core design system: WaffleButton, WaffleTextField, WaffleCard, WaffleAlert

### Phase 2 — Member Screens

- Dashboard, Directory, Profile, Settings
- Shifts (tabs, signup, cancel)
- Documents (list, signature)
- Payments (status, breakdown, history)
- Onboarding gates flow
- Additional design system components as needed

### Phase 3 — Applicant + Admin

- Application wizard (5 steps, draft saving, StepProgress)
- Application status screen
- Admin applications list with filters
- Admin application detail with actions
- Admin inventory, tasks, packing lists
- Admin/member view toggle

### Phase 4 — Content + Polish

- Storyblok integration (apply pages, pay dues)
- Maestro E2E flows
- Error boundaries, offline handling
- App icon, splash screen, final theming
- iOS + Android build configuration

Each phase ends with passing Vitest tests for all features built in that phase.
