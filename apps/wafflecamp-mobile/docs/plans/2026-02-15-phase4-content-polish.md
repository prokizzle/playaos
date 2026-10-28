# Phase 4: Content + Polish Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add Storyblok CMS integration for content-driven pages, error boundaries, Maestro E2E flows, and final app polish (splash, icons, build config).

**Architecture:** Storyblok content is fetched via TanStack Query with 1-hour stale time and three-tier fallback (Storyblok → app constant → component default). Block mapper renders React Native components from CMS blocks. Error boundaries wrap each route group. Maestro YAML flows cover critical user journeys.

**Tech Stack:** `@storyblok/js` for API, TanStack Query for caching, Expo config for build, Maestro for E2E

---

### Task 1: Content Constants + Utilities

**Files:**
- Create: `lib/content/camp-info.ts`
- Create: `lib/utils.ts`

**Step 1: Write the failing test**

Create `__tests__/lib/utils.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { formatCurrency } from '@/lib/utils';

describe('formatCurrency', () => {
  it('formats whole numbers', () => {
    expect(formatCurrency(995)).toBe('$995');
  });

  it('formats thousands with comma', () => {
    expect(formatCurrency(1747)).toBe('$1,747');
  });

  it('formats zero', () => {
    expect(formatCurrency(0)).toBe('$0');
  });
});
```

Create `__tests__/lib/content/camp-info.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import {
  CAMP_OVERVIEW,
  CAMP_EVENTS,
  SHIFT_EXPECTATIONS,
  CAMP_AMENITIES,
  DUES_TIERS,
  DUES_INFO,
  GIVEBUTTER_CHECKOUT_HELP,
} from '@/lib/content/camp-info';

describe('camp-info constants', () => {
  it('has camp overview with tagline and description', () => {
    expect(CAMP_OVERVIEW.tagline).toBeTruthy();
    expect(CAMP_OVERVIEW.description).toBeTruthy();
  });

  it('has camp events', () => {
    expect(CAMP_EVENTS.length).toBeGreaterThan(0);
    expect(CAMP_EVENTS[0]).toHaveProperty('name');
    expect(CAMP_EVENTS[0]).toHaveProperty('day');
  });

  it('has shift expectations', () => {
    expect(SHIFT_EXPECTATIONS.summary).toBeTruthy();
    expect(SHIFT_EXPECTATIONS.requirements.length).toBeGreaterThan(0);
  });

  it('has camp amenities', () => {
    expect(CAMP_AMENITIES.length).toBeGreaterThan(0);
    expect(CAMP_AMENITIES[0]).toHaveProperty('name');
  });

  it('has 4 dues tiers', () => {
    expect(DUES_TIERS).toHaveLength(4);
    expect(DUES_TIERS[0].id).toBe('base');
    expect(DUES_TIERS[0].amount).toBe(995);
    expect(DUES_TIERS[3].id).toBe('patron');
  });

  it('has dues info with min/max amounts', () => {
    expect(DUES_INFO.minAmount).toBe(995);
    expect(DUES_INFO.maxAmount).toBe(3747);
    expect(DUES_INFO.whatItCovers.length).toBeGreaterThan(0);
  });

  it('has checkout help with steps', () => {
    expect(GIVEBUTTER_CHECKOUT_HELP.title).toBeTruthy();
    expect(GIVEBUTTER_CHECKOUT_HELP.steps.length).toBeGreaterThan(0);
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `cd apps/wafflecamp-mobile && npx vitest run __tests__/lib/utils.test.ts __tests__/lib/content/camp-info.test.ts`
Expected: FAIL

**Step 3: Write the implementations**

Create `lib/utils.ts`:

```typescript
export function formatCurrency(amount: number): string {
  return `$${amount.toLocaleString()}`;
}
```

Create `lib/content/camp-info.ts` — Copy the constants from the web app at `<workspace>/waffles-admin-app/src/lib/content/camp-info.ts`. Include:
- `CAMP_OVERVIEW` (tagline + description)
- `CAMP_EVENTS` (array of { name, day, description })
- `SHIFT_EXPECTATIONS` (summary + requirements array)
- `CAMP_AMENITIES` (array of { name, icon })
- `DuesTier` type, `DuesTierInfo` interface, `DUES_TIERS` array (4 tiers: base $995, standard $1747, supporter $2747, patron $3747)
- `DUES_INFO` (minAmount, maxAmount, whatItCovers, nonprofitNote, scholarshipNote)
- `GIVEBUTTER_CHECKOUT_HELP` (title + steps array)

**Step 4: Run tests to verify they pass**

Expected: PASS

**Step 5: Commit**

```bash
git add lib/utils.ts lib/content/ __tests__/lib/utils.test.ts __tests__/lib/content/
git commit -m "feat: add content constants and utility functions"
```

---

### Task 2: Storyblok Client + Hook

**Files:**
- Create: `lib/storyblok.ts`
- Create: `hooks/use-storyblok-story.ts`
- Create: `constants/storyblok.ts`

**Step 1: Write the failing test**

Create `__tests__/lib/storyblok.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';

// Mock the @storyblok/js module
vi.mock('@storyblok/js', () => ({
  storyblokInit: vi.fn(() => () => ({
    get: vi.fn(),
  })),
  apiPlugin: {},
}));

import { getStoryblokApi } from '@/lib/storyblok';

describe('getStoryblokApi', () => {
  it('returns an API object with get method', () => {
    const api = getStoryblokApi();
    expect(api).toHaveProperty('get');
  });

  it('returns same instance on second call', () => {
    const api1 = getStoryblokApi();
    const api2 = getStoryblokApi();
    expect(api1).toBe(api2);
  });
});
```

Create `__tests__/hooks/use-storyblok-story.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/storyblok', () => ({
  getStoryblokApi: vi.fn(() => ({
    get: vi.fn(),
  })),
}));

import { storyblokStoryQueryOptions } from '@/hooks/use-storyblok-story';

describe('storyblokStoryQueryOptions', () => {
  it('has correct query key for slug', () => {
    const options = storyblokStoryQueryOptions('members/pay-dues-page');
    expect(options.queryKey).toEqual(['storyblok', 'members/pay-dues-page']);
  });

  it('sets staleTime to 1 hour', () => {
    const options = storyblokStoryQueryOptions('apply/apply-signup');
    expect(options.staleTime).toBe(60 * 60 * 1000);
  });
});
```

Create `__tests__/constants/storyblok.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import {
  APPLY_SIGNUP_BLOCK_NAMES,
  APPLY_STEP0_BLOCK_NAMES,
  PAY_DUES_BLOCK_NAMES,
} from '@/constants/storyblok';

describe('storyblok block names', () => {
  it('has apply signup blocks', () => {
    expect(APPLY_SIGNUP_BLOCK_NAMES.hero).toBe('apply_signup_hero');
    expect(APPLY_SIGNUP_BLOCK_NAMES.perks).toBe('apply_signup_perks');
    expect(APPLY_SIGNUP_BLOCK_NAMES.tier).toBe('apply_signup_tier');
  });

  it('has apply step0 blocks', () => {
    expect(APPLY_STEP0_BLOCK_NAMES.hero).toBe('apply_step0_hero');
    expect(APPLY_STEP0_BLOCK_NAMES.commitments).toBe('apply_step0_commitments');
  });

  it('has pay dues blocks', () => {
    expect(PAY_DUES_BLOCK_NAMES.hero).toBe('pay_dues_hero');
    expect(PAY_DUES_BLOCK_NAMES.tier_section).toBe('pay_dues_tier_section');
    expect(PAY_DUES_BLOCK_NAMES.checkout_help).toBe('pay_dues_checkout_help');
  });
});
```

**Step 2: Run tests to verify they fail**

Expected: FAIL

**Step 3: Write the implementations**

**`lib/storyblok.ts`:**
```typescript
import { storyblokInit, apiPlugin } from '@storyblok/js';

let api: ReturnType<ReturnType<typeof storyblokInit>> | null = null;

export function getStoryblokApi() {
  if (!api) {
    const init = storyblokInit({
      accessToken: process.env.EXPO_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN,
      use: [apiPlugin],
      apiOptions: {
        region: (process.env.EXPO_PUBLIC_STORYBLOK_REGION as 'eu' | 'us' | 'ca' | 'ap') || 'us',
      },
    });
    api = init();
  }
  return api;
}
```

**`hooks/use-storyblok-story.ts`:**
```typescript
import { queryOptions, useQuery } from '@tanstack/react-query';
import { getStoryblokApi } from '@/lib/storyblok';

export function storyblokStoryQueryOptions(slug: string) {
  return queryOptions({
    queryKey: ['storyblok', slug],
    queryFn: async () => {
      const api = getStoryblokApi();
      const { data } = await api.get(`cdn/stories/${slug}`, { version: 'published' });
      return data?.story?.content ?? null;
    },
    staleTime: 60 * 60 * 1000, // 1 hour
  });
}

export function useStoryblokStory(slug: string) {
  return useQuery(storyblokStoryQueryOptions(slug));
}
```

**`constants/storyblok.ts`:**
```typescript
export const APPLY_SIGNUP_BLOCK_NAMES = {
  hero: 'apply_signup_hero',
  perks: 'apply_signup_perks',
  perk_item: 'apply_signup_perk_item',
  camp_info: 'apply_signup_camp_info',
  event: 'apply_signup_event',
  shift: 'apply_signup_shift',
  amenity: 'apply_signup_amenity',
  tier: 'apply_signup_tier',
  email_form: 'apply_signup_email_form',
} as const;

export const APPLY_STEP0_BLOCK_NAMES = {
  hero: 'apply_step0_hero',
  what_we_do: 'apply_step0_what_we_do',
  commitments: 'apply_step0_commitments',
  requirement: 'apply_step0_requirement',
  dues: 'apply_step0_dues',
  warning: 'apply_step0_warning',
  acknowledgment: 'apply_step0_acknowledgment',
} as const;

export const PAY_DUES_BLOCK_NAMES = {
  hero: 'pay_dues_hero',
  scholarship_banner: 'pay_dues_scholarship_banner',
  dues_cover: 'pay_dues_dues_cover',
  dues_cover_item: 'pay_dues_dues_cover_item',
  paid_message: 'pay_dues_paid_message',
  tier_section: 'pay_dues_tier_section',
  choose_tier: 'pay_dues_choose_tier',
  complete_payment: 'pay_dues_complete_payment',
  financial_assistance: 'pay_dues_financial_assistance',
  rv: 'pay_dues_rv',
  partner: 'pay_dues_partner',
  checkout_help: 'pay_dues_checkout_help',
} as const;
```

Install dependency: `npx expo install @storyblok/js`

**Step 4: Run tests to verify they pass**

Expected: PASS

**Step 5: Commit**

```bash
git add lib/storyblok.ts hooks/use-storyblok-story.ts constants/storyblok.ts __tests__/
git commit -m "feat: add Storyblok client, story hook, and block name constants"
```

---

### Task 3: Storyblok Block Mapper Components

**Files:**
- Create: `components/storyblok/block-mapper.tsx`
- Create: `components/storyblok/hero-block.tsx`
- Create: `components/storyblok/perks-block.tsx`
- Create: `components/storyblok/tier-block.tsx`
- Create: `components/storyblok/info-block.tsx`

**Step 1: Write the failing test**

Create `__tests__/components/storyblok/block-mapper.test.tsx`:

```typescript
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { StoryblokBlockMapper } from '@/components/storyblok/block-mapper';

describe('StoryblokBlockMapper', () => {
  it('renders hero block', () => {
    const blocks = [
      { component: 'apply_signup_hero', _uid: '1', title: 'Join WaffleCamp', subtitle: 'Best camp ever' },
    ];
    const { getByText } = render(<StoryblokBlockMapper blocks={blocks} />);
    expect(getByText('Join WaffleCamp')).toBeTruthy();
  });

  it('renders tier block', () => {
    const blocks = [
      { component: 'apply_signup_tier', _uid: '2', name: 'Base', amount: '$995', guideline: 'Economy' },
    ];
    const { getByText } = render(<StoryblokBlockMapper blocks={blocks} />);
    expect(getByText('Base')).toBeTruthy();
    expect(getByText('$995')).toBeTruthy();
  });

  it('renders perks block with items', () => {
    const blocks = [
      { component: 'apply_signup_perks', _uid: '3', title: 'What You Get', items: [
        { text: 'Free waffles', _uid: 'p1' },
        { text: 'Dance party', _uid: 'p2' },
      ]},
    ];
    const { getByText } = render(<StoryblokBlockMapper blocks={blocks} />);
    expect(getByText('What You Get')).toBeTruthy();
    expect(getByText('Free waffles')).toBeTruthy();
  });

  it('renders info block with title and body', () => {
    const blocks = [
      { component: 'apply_step0_what_we_do', _uid: '4', title: 'What We Do', body: 'We make waffles' },
    ];
    const { getByText } = render(<StoryblokBlockMapper blocks={blocks} />);
    expect(getByText('What We Do')).toBeTruthy();
  });

  it('skips unknown block types', () => {
    const blocks = [
      { component: 'unknown_block', _uid: '5' },
    ];
    const { container } = render(<StoryblokBlockMapper blocks={blocks} />);
    // Should render empty (no crash)
    expect(container).toBeTruthy();
  });
});
```

**Step 2: Run test to verify it fails**

Expected: FAIL

**Step 3: Write the implementations**

**`components/storyblok/block-mapper.tsx`** — Switch/case mapping block `component` field to React Native components:
- `*_hero` → `HeroBlock` (title, subtitle)
- `*_perks` → `PerksBlock` (title, items list)
- `*_tier` / `*_tier_section` / `*_choose_tier` → `TierBlock` (name, amount, guideline)
- `*_camp_info` / `*_what_we_do` / `*_commitments` / `*_dues` / `*_dues_cover` → `InfoBlock` (title, body/description, items)
- `*_event` / `*_shift` / `*_amenity` → rendered within parent blocks
- `*_warning` / `*_acknowledgment` → `WaffleAlertBanner`
- `*_checkout_help` → `InfoBlock` with steps
- Unknown → `null`

**`components/storyblok/hero-block.tsx`**:
```
Props: { title?: string; subtitle?: string; }
Render: View with title (text-waffle-display) + subtitle (text-waffle-body-lg text-gray-500)
```

**`components/storyblok/perks-block.tsx`**:
```
Props: { title?: string; items?: Array<{ text: string; _uid?: string }> }
Render: title + FlatList/map of bullet items
```

**`components/storyblok/tier-block.tsx`**:
```
Props: { name?: string; amount?: string; guideline?: string }
Render: WaffleCard with name (headline), amount (display), guideline (body)
```

**`components/storyblok/info-block.tsx`**:
```
Props: { title?: string; body?: string; items?: Array<{ title?: string; text?: string; _uid?: string }> }
Render: WaffleCard with title, body text, optional items list
```

**Step 4: Run tests to verify they pass**

Expected: PASS

**Step 5: Commit**

```bash
git add components/storyblok/ __tests__/components/storyblok/
git commit -m "feat: add Storyblok block mapper and content components"
```

---

### Task 4: Pay Dues Content Screen

**Files:**
- Create: `app/(member)/pay-dues.tsx`
- Modify: `app/(member)/_layout.tsx` — Add pay-dues route

The pay dues screen is the primary Storyblok-powered screen for members.

**Step 1: Write the implementation**

**`app/(member)/pay-dues.tsx`:**
```
Uses: useStoryblokStory('members/pay-dues-page'), usePayments()
Fallbacks: DUES_TIERS, DUES_INFO, GIVEBUTTER_CHECKOUT_HELP from lib/content/camp-info

Layout:
  SafeAreaView flex-1 bg-white
  ScrollView p-waffle-lg:

    If Storyblok data available:
      StoryblokBlockMapper with blocks from story content body array
    Else (fallback):
      - Hero: "Camp Dues" title, DUES_INFO description
      - Payment status card (from usePayments data)
      - Tier cards: map DUES_TIERS → WaffleCard with name, formatCurrency(amount), guideline
      - "What Your Dues Cover" section: DUES_INFO.whatItCovers as bullet list
      - Checkout help: GIVEBUTTER_CHECKOUT_HELP.title + steps
      - Financial assistance note: DUES_INFO.scholarshipNote
      - Make Payment button → opens external link via expo-web-browser

  Loading: WaffleLoadingState
  Error: fallback content (never show error for Storyblok — graceful degradation)
```

**`app/(member)/_layout.tsx`:** Add `pay-dues` route to the Stack.

**Step 2: Run tests**

Run: `cd apps/wafflecamp-mobile && npx vitest run`
Expected: All tests pass

**Step 3: Commit**

```bash
git add app/(member)/pay-dues.tsx app/(member)/_layout.tsx
git commit -m "feat: implement pay dues screen with Storyblok + fallback content"
```

---

### Task 5: Apply Info Screens (Pre-Auth Content)

**Files:**
- Create: `app/(auth)/apply-info.tsx` — Apply signup info page
- Create: `app/(auth)/apply-requirements.tsx` — Before you apply (step 0)
- Modify: `app/(auth)/_layout.tsx` — Add routes

These are content-driven pages visible before the user signs in (pre-auth). They use Storyblok stories with fallback constants.

**Step 1: Write the implementation**

**`app/(auth)/apply-info.tsx`:**
```
Uses: useStoryblokStory('apply/apply-signup')
Fallbacks: CAMP_OVERVIEW, CAMP_EVENTS, SHIFT_EXPECTATIONS, CAMP_AMENITIES, DUES_TIERS

Layout:
  ScrollView bg-white:
    If Storyblok data: StoryblokBlockMapper
    Else fallback:
      - Hero: CAMP_OVERVIEW.tagline + description
      - Perks section: camp amenities list
      - Events section: CAMP_EVENTS cards
      - Shifts section: SHIFT_EXPECTATIONS
      - Dues tiers section: DUES_TIERS cards
      - CTA: "Apply Now" button → router.push('/(auth)/apply-requirements')
```

**`app/(auth)/apply-requirements.tsx`:**
```
Uses: useStoryblokStory('apply/apply-step-0')
Fallback: hardcoded requirements text

Layout:
  ScrollView bg-white:
    If Storyblok data: StoryblokBlockMapper
    Else fallback:
      - "Before You Apply" title
      - What We Do section
      - Commitments section (list of requirements)
      - Dues explanation
      - Warning: "This is not a service camp"
      - Acknowledgment checkbox + "Continue to Application" button

    "Continue" → router.push('/(applicant)/application') (if authenticated)
    Or shows sign-in prompt if not authenticated
```

**Step 2: Run tests**

Expected: All tests pass

**Step 3: Commit**

```bash
git add app/(auth)/apply-info.tsx app/(auth)/apply-requirements.tsx app/(auth)/_layout.tsx
git commit -m "feat: implement apply info and requirements screens with Storyblok"
```

---

### Task 6: Error Boundary Component

**Files:**
- Create: `components/error-boundary.tsx`

**Step 1: Write the failing test**

Create `__tests__/components/error-boundary.test.tsx`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { ErrorBoundary } from '@/components/error-boundary';

function ThrowingChild() {
  throw new Error('Test error');
  return null;
}

function GoodChild() {
  return <div>Working</div>;
}

describe('ErrorBoundary', () => {
  // Suppress console.error for expected errors
  const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

  it('renders children when no error', () => {
    const { getByText } = render(
      <ErrorBoundary>
        <GoodChild />
      </ErrorBoundary>
    );
    expect(getByText('Working')).toBeTruthy();
  });

  it('renders fallback when child throws', () => {
    const { getByText } = render(
      <ErrorBoundary>
        <ThrowingChild />
      </ErrorBoundary>
    );
    expect(getByText('Something went wrong')).toBeTruthy();
  });
});
```

**Step 2: Run test to verify it fails**

Expected: FAIL

**Step 3: Write the implementation**

**`components/error-boundary.tsx`** — Class component (React error boundaries require class components):

```typescript
import React from 'react';
import { View, Text } from 'react-native';
import { WaffleButton } from '@/components/ui/waffle-button';

interface Props {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.error('[ErrorBoundary]', error);
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback ?? (
        <View className="flex-1 items-center justify-center p-waffle-xl">
          <Text className="text-waffle-headline-md text-gray-900 text-center">
            Something went wrong
          </Text>
          <Text className="text-waffle-body-md text-gray-500 text-center mt-waffle-sm">
            Please try again
          </Text>
          <View className="mt-waffle-lg">
            <WaffleButton
              label="Try Again"
              onPress={() => this.setState({ hasError: false })}
              variant="outlined"
            />
          </View>
        </View>
      );
    }
    return this.props.children;
  }
}
```

**Step 4: Run test to verify it passes**

Expected: PASS

**Step 5: Commit**

```bash
git add components/error-boundary.tsx __tests__/components/error-boundary.test.tsx
git commit -m "feat: add ErrorBoundary component"
```

---

### Task 7: Wrap Route Groups with Error Boundaries

**Files:**
- Modify: `app/(member)/_layout.tsx`
- Modify: `app/(admin)/_layout.tsx`
- Modify: `app/(applicant)/_layout.tsx`

**Step 1: Write the implementation**

Wrap each layout's children with `<ErrorBoundary>`:

```typescript
import { ErrorBoundary } from '@/components/error-boundary';

// In each layout, wrap the Stack:
<ErrorBoundary>
  <Stack ...>
    ...
  </Stack>
</ErrorBoundary>
```

The member layout already has the admin banner wrapper — nest ErrorBoundary inside that.

**Step 2: Run tests**

Expected: All tests pass

**Step 3: Commit**

```bash
git add app/(member)/_layout.tsx app/(admin)/_layout.tsx app/(applicant)/_layout.tsx
git commit -m "feat: wrap route groups with error boundaries"
```

---

### Task 8: Maestro E2E Flow Files

**Files:**
- Create: `maestro/auth-sign-in.yaml`
- Create: `maestro/member-shifts.yaml`
- Create: `maestro/applicant-wizard.yaml`
- Create: `maestro/admin-review.yaml`

These are Maestro E2E flow definitions. They don't need unit tests — they're run against a running app.

**Step 1: Write the Maestro flows**

**`maestro/auth-sign-in.yaml`:**
```yaml
appId: com.wafflecamp.mobile
---
- launchApp
- assertVisible: "Sign In"
- tapOn: "Continue with Email"
- inputText: "test@wafflecamp.com"
- tapOn: "Send Code"
- assertVisible: "Enter your verification code"
# OTP entry would be mocked in test environment
```

**`maestro/member-shifts.yaml`:**
```yaml
appId: com.wafflecamp.mobile
---
- launchApp
# Assumes authenticated as member
- tapOn: "Shifts"
- assertVisible: "Available"
- assertVisible: "My Shifts"
- tapOn: "Available"
# Verify shift list loads
- assertVisible:
    text: "Sign Up"
    optional: true
```

**`maestro/applicant-wizard.yaml`:**
```yaml
appId: com.wafflecamp.mobile
---
- launchApp
# Assumes authenticated as applicant
- assertVisible: "Start Your Application"
- tapOn: "Continue Application"
- assertVisible: "Step 1 of 5"
- tapOn: "Save & Continue"
- assertVisible: "Step 2 of 5"
# Continue through steps...
```

**`maestro/admin-review.yaml`:**
```yaml
appId: com.wafflecamp.mobile
---
- launchApp
# Assumes authenticated as admin
- assertVisible: "Applications"
- tapOn:
    text: "Pending"
    index: 0
# Verify filter works
- tapOn:
    index: 0
    id: "application-row"
    optional: true
# Verify detail loads
```

**Step 2: Commit**

```bash
git add maestro/
git commit -m "feat: add Maestro E2E flow definitions"
```

---

### Task 9: App Config Polish

**Files:**
- Modify: `app.json` — Update app name, bundle IDs, version, build number
- Create: `.env.example` — Document all required env vars

**Step 1: Write the implementation**

**`app.json` updates:**
```json
{
  "expo": {
    "name": "WaffleCamp",
    "slug": "wafflecamp",
    "version": "1.0.0",
    "orientation": "portrait",
    "icon": "./assets/images/icon.png",
    "scheme": "wafflecamp",
    "userInterfaceStyle": "automatic",
    "newArchEnabled": true,
    "ios": {
      "supportsTablet": true,
      "bundleIdentifier": "com.wafflecamp.mobile",
      "buildNumber": "1"
    },
    "android": {
      "package": "com.wafflecamp.mobile",
      "versionCode": 1,
      "adaptiveIcon": { ... }
    },
    ...
  }
}
```

**`.env.example`:**
```bash
# Supabase
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-key

# API
EXPO_PUBLIC_API_BASE_URL=https://app.wafflecamp.com

# Storyblok CMS
EXPO_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN=your-storyblok-token
EXPO_PUBLIC_STORYBLOK_REGION=us
```

**Step 2: Commit**

```bash
git add app.json .env.example
git commit -m "chore: polish app config with bundle IDs and env example"
```

---

### Task 10: Test Suite + Coverage

**Files:**
- Update existing tests and add new ones for coverage
- Update `vitest.config.ts` if needed

**Step 1: Run coverage and identify gaps**

Run: `cd apps/wafflecamp-mobile && npx vitest run --coverage`

**Step 2: Fix coverage gaps**

Expected gaps:
- `lib/storyblok.ts` — Already tested
- `lib/utils.ts` — Already tested
- `lib/content/camp-info.ts` — Already tested
- `hooks/use-storyblok-story.ts` — Need renderHook wrapper test
- `components/storyblok/` — Already tested block mapper
- `components/error-boundary.tsx` — Already tested
- `constants/storyblok.ts` — Already tested

Add to `vitest.config.ts` excludes if needed:
- `constants/storyblok.ts` — Has no functions, only constants (but tests already cover it, so leave in)
- `lib/storyblok.ts` — Exclude from coverage (depends on external @storyblok/js)

Add hook wrapper test for `useStoryblokStory`:
```typescript
it('useStoryblokStory returns query result', () => {
  const { result } = renderHook(() => useStoryblokStory('test/slug'), { wrapper: createWrapper() });
  expect(result.current).toHaveProperty('data');
});
```

**Step 3: Achieve 100% coverage**

Target: 100% statements, branches, functions, lines

**Step 4: Commit**

```bash
git add __tests__/ vitest.config.ts
git commit -m "test: achieve 100% coverage for Phase 4"
```

---

### Task 11: Final Integration Verification

**Step 1: TypeScript check**

Run: `cd apps/wafflecamp-mobile && npx tsc --noEmit`
Expected: Clean (no errors)

**Step 2: Full test suite**

Run: `cd apps/wafflecamp-mobile && npx vitest run --coverage`
Expected: All tests pass, 100% coverage

**Step 3: Commit any final fixes**

```bash
git add -A
git commit -m "chore: Phase 4 integration verification and final fixes"
```
