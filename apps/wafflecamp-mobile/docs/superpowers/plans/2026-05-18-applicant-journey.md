# Applicant Journey Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the entire applicant journey (wizard + status + apply-info + apply-requirements + welcome) on top of the primitives shipped in the Foundation PR. Six-step wizard with per-step validation, full dark mode, Friendly-Crafty tone, city autocomplete restricted to major metros.

**Architecture:** Per ADR-0001, this is the Journey PR. The Foundation PR has already landed (primitives in `components/forms/`, theme tokens in `lib/theme/`, content in `lib/content/`, hooks in `hooks/`). This plan replaces five screens and adds two screen-local components (TenPrinciplesModal, useDeleteDraft) without touching the primitives.

**Tech Stack:** React Native (Expo 55, RN 0.83), React Native Paper (MD3), TanStack Query, Zod, react-native-reanimated v3, Maestro, Detox

**Spec:** `docs/superpowers/specs/2026-05-18-applicant-journey-redesign-design.md`

**ADRs referenced:** 0002 (step model), 0003 (Mapbox + MAJOR_METROS), 0004 (MD3 tokens)

**Prerequisites:**
- Foundation PR merged into `main` (the project's active trunk; `develop` is dormant and behind main)
- Admin app `/api/applications/draft` endpoint accepts `homeCity` field and writes it to `profiles.home_city` (confirm before merging this PR)

---

## Task 1: `step-basics.schema.ts` + `step-basics.tsx`

**Files:**
- Create: `components/applicant/application/step-basics.schema.ts`
- Create: `components/applicant/application/step-basics.tsx`
- Test: `__tests__/components/applicant/step-basics.test.tsx`

Replaces `step-info.tsx`. Captures name + phone + optional city. Field order per spec § 2.2.

- [ ] **Step 1: Schema test**

```typescript
import { describe, expect, it } from 'vitest';
import { stepBasicsSchema } from '@/components/applicant/application/step-basics.schema';

describe('stepBasicsSchema', () => {
  it('passes with name + valid phone', () => {
    expect(stepBasicsSchema.safeParse({ firstName: 'Nick', lastName: 'Parker', phone: '5551234567' }).success).toBe(true);
  });
  it('passes with homeCity included', () => {
    expect(stepBasicsSchema.safeParse({ firstName: 'Nick', lastName: 'Parker', phone: '555 123 4567', homeCity: 'San Francisco' }).success).toBe(true);
  });
  it('fails on empty firstName', () => {
    expect(stepBasicsSchema.safeParse({ firstName: '', lastName: 'Parker', phone: '5551234567' }).success).toBe(false);
  });
  it('fails on bad phone', () => {
    expect(stepBasicsSchema.safeParse({ firstName: 'Nick', lastName: 'Parker', phone: 'abc' }).success).toBe(false);
  });
});
```

- [ ] **Step 2: Run, fail**

- [ ] **Step 3: Implement schema**

```typescript
import { z } from 'zod';

export const stepBasicsSchema = z.object({
  firstName: z.string().trim().min(1, 'We need your first name'),
  lastName: z.string().trim().min(1, 'We need your last name'),
  phone: z.string().regex(/^[\d\s().+-]{7,}$/, 'Phone needs to look like a phone number'),
  homeCity: z.string().optional(),
});

export type StepBasicsData = z.infer<typeof stepBasicsSchema>;
```

- [ ] **Step 4: Run schema test, verify pass**

- [ ] **Step 5: Implement component**

```tsx
import { View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import CityAutocompleteField from '@/components/forms/CityAutocompleteField';
import FormTextInput from '@/components/forms/FormTextInput';
import StepCard from '@/components/forms/StepCard';
import { STEP_COPY } from '@/lib/content/applicant-copy';

export interface StepBasicsProps {
  firstName: string;
  lastName: string;
  phone: string;
  homeCity: string;
  email: string;
  onChange: (field: string, value: string) => void;
}

export default function StepBasics({ firstName, lastName, phone, homeCity, email, onChange }: StepBasicsProps) {
  const theme = useTheme();
  const copy = STEP_COPY.basics;
  return (
    <StepCard icon={copy.icon} title={copy.title} subtitle={copy.subtitle}>
      <FormTextInput label="First name" autofill="given-name" value={firstName} onChangeText={(v) => onChange('firstName', v)} />
      <FormTextInput label="Last name" autofill="family-name" value={lastName} onChangeText={(v) => onChange('lastName', v)} />
      <FormTextInput label="Phone" autofill="tel" value={phone} onChangeText={(v) => onChange('phone', v)} placeholder="(555) 123-4567" />
      <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: -4 }}>{copy.phoneHelper}</Text>
      <CityAutocompleteField label="Home city" value={homeCity} onChange={(v) => onChange('homeCity', v)} helperText={copy.cityHelper} />
      <View style={{ paddingTop: 4 }}>
        <Text variant="labelMedium" style={{ color: theme.colors.onSurface }}>Email</Text>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>{email}</Text>
        <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}>{copy.emailHelper}</Text>
      </View>
    </StepCard>
  );
}
```

- [ ] **Step 6: Component test**

```typescript
import { fireEvent, render, screen } from '@testing-library/react-native';
import { describe, expect, it, vi } from 'vitest';
import StepBasics from '@/components/applicant/application/step-basics';

describe('StepBasics', () => {
  it('renders all fields', () => {
    render(<StepBasics firstName="" lastName="" phone="" homeCity="" email="applicant@example.com" onChange={() => {}} />);
    expect(screen.getByText(/let's start with the basics/i)).toBeTruthy();
    expect(screen.getByText('applicant@example.com')).toBeTruthy();
  });
  it('calls onChange with field and value', () => {
    const onChange = vi.fn();
    render(<StepBasics firstName="" lastName="" phone="" homeCity="" email="x@x.com" onChange={onChange} />);
    fireEvent.changeText(screen.getByLabelText('First name'), 'Nick');
    expect(onChange).toHaveBeenCalledWith('firstName', 'Nick');
  });
});
```

- [ ] **Step 7: Run tests, verify pass**

- [ ] **Step 8: Commit**

```bash
git add components/applicant/application/step-basics.tsx components/applicant/application/step-basics.schema.ts __tests__/components/applicant/step-basics.test.tsx
git commit -m "feat(applicant): add step-basics with autofill + city autocomplete"
```

---

## Task 2: `step-story.schema.ts` + `step-story.tsx`

**Files:**
- Create: `components/applicant/application/step-story.schema.ts`
- Create: `components/applicant/application/step-story.tsx`
- Test: `__tests__/components/applicant/step-story.test.tsx`

Essay step (50-char min). Per ADR-0002 this is now Step 2.

- [ ] **Step 1: Schema test**

```typescript
import { describe, expect, it } from 'vitest';
import { stepStorySchema } from '@/components/applicant/application/step-story.schema';

describe('stepStorySchema', () => {
  it('passes with 50+ chars', () => {
    expect(stepStorySchema.safeParse({ aboutYourself: 'a'.repeat(50) }).success).toBe(true);
  });
  it('fails under 50 chars', () => {
    expect(stepStorySchema.safeParse({ aboutYourself: 'a'.repeat(49) }).success).toBe(false);
  });
  it('trims whitespace', () => {
    expect(stepStorySchema.safeParse({ aboutYourself: '   ' + 'a'.repeat(50) + '   ' }).success).toBe(true);
  });
});
```

- [ ] **Step 2: Run, fail**

- [ ] **Step 3: Implement schema**

```typescript
import { z } from 'zod';

export const stepStorySchema = z.object({
  aboutYourself: z.string().trim().min(50, 'Continue once you have added at least 50 characters'),
});

export type StepStoryData = z.infer<typeof stepStorySchema>;
```

- [ ] **Step 4: Implement component**

```tsx
import { Text, useTheme } from 'react-native-paper';
import FormTextInput from '@/components/forms/FormTextInput';
import StepCard from '@/components/forms/StepCard';
import { STEP_COPY } from '@/lib/content/applicant-copy';

export interface StepStoryProps {
  aboutYourself: string;
  onChange: (field: string, value: string) => void;
}

export default function StepStory({ aboutYourself, onChange }: StepStoryProps) {
  const theme = useTheme();
  const copy = STEP_COPY.story;
  const len = aboutYourself.trim().length;
  return (
    <StepCard icon={copy.icon} title={copy.title} subtitle={copy.subtitle}>
      <FormTextInput
        label="Your story"
        value={aboutYourself}
        onChangeText={(v) => onChange('aboutYourself', v)}
        multiline
        numberOfLines={6}
        placeholder="Share what excites you about the camp..."
      />
      <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant, textAlign: 'right' }}>
        {len} / 50 characters {len >= 50 ? '✓' : ''}
      </Text>
      <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>{copy.essayHelper}</Text>
    </StepCard>
  );
}
```

- [ ] **Step 5: Component test**

```typescript
import { fireEvent, render, screen } from '@testing-library/react-native';
import { describe, expect, it, vi } from 'vitest';
import StepStory from '@/components/applicant/application/step-story';

describe('StepStory', () => {
  it('renders header + counter', () => {
    render(<StepStory aboutYourself="" onChange={() => {}} />);
    expect(screen.getByText(/tell us your story/i)).toBeTruthy();
    expect(screen.getByText(/0 \/ 50/)).toBeTruthy();
  });
  it('shows ✓ at 50+ chars', () => {
    render(<StepStory aboutYourself={'a'.repeat(50)} onChange={() => {}} />);
    expect(screen.getByText(/50 \/ 50/)).toBeTruthy();
    expect(screen.getByText(/✓/)).toBeTruthy();
  });
  it('forwards onChange', () => {
    const onChange = vi.fn();
    render(<StepStory aboutYourself="" onChange={onChange} />);
    fireEvent.changeText(screen.getByLabelText(/your story/i), 'hi');
    expect(onChange).toHaveBeenCalledWith('aboutYourself', 'hi');
  });
});
```

- [ ] **Step 6: Run tests, verify pass**

- [ ] **Step 7: Commit**

```bash
git add components/applicant/application/step-story.tsx components/applicant/application/step-story.schema.ts __tests__/components/applicant/step-story.test.tsx
git commit -m "feat(applicant): add step-story (essay at Step 2)"
```

---

## Task 3: `step-background.schema.ts` + `step-background.tsx`

**Files:**
- Replace: `components/applicant/application/step-background.tsx`
- Create: `components/applicant/application/step-background.schema.ts`
- Test: `__tests__/components/applicant/step-background.test.tsx`

- [ ] **Step 1: Schema test**

```typescript
import { describe, expect, it } from 'vitest';
import { stepBackgroundSchema } from '@/components/applicant/application/step-background.schema';

describe('stepBackgroundSchema', () => {
  it('passes with both values', () => {
    expect(stepBackgroundSchema.safeParse({ howHeard: 'friend', burningManBefore: 'yes' }).success).toBe(true);
  });
  it('fails on empty howHeard', () => {
    expect(stepBackgroundSchema.safeParse({ howHeard: '', burningManBefore: 'yes' }).success).toBe(false);
  });
  it('fails on out-of-set burningManBefore', () => {
    expect(stepBackgroundSchema.safeParse({ howHeard: 'friend', burningManBefore: 'maybe' }).success).toBe(false);
  });
});
```

- [ ] **Step 2: Run, fail**

- [ ] **Step 3: Implement schema**

```typescript
import { z } from 'zod';
import { HOW_HEARD_OPTIONS } from '@/types/application';

const howHeardValues = HOW_HEARD_OPTIONS.map((o) => o.value) as [string, ...string[]];

export const stepBackgroundSchema = z.object({
  howHeard: z.enum(howHeardValues, { errorMap: () => ({ message: 'Pick one to continue' }) }),
  burningManBefore: z.enum(['yes', 'no'], { errorMap: () => ({ message: 'Pick yes or no' }) }),
});
```

- [ ] **Step 4: Implement component**

```tsx
import { View } from 'react-native';
import ChipGroup from '@/components/forms/ChipGroup';
import FieldLabel from '@/components/forms/FieldLabel';
import StepCard from '@/components/forms/StepCard';
import { STEP_COPY } from '@/lib/content/applicant-copy';
import { HOW_HEARD_OPTIONS } from '@/types/application';

export interface StepBackgroundProps {
  howHeard: string;
  burningManBefore: string;
  onChange: (field: string, value: string) => void;
}

const BM_OPTIONS = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];

export default function StepBackground({ howHeard, burningManBefore, onChange }: StepBackgroundProps) {
  const copy = STEP_COPY.background;
  return (
    <StepCard icon={copy.icon} title={copy.title} subtitle={copy.subtitle}>
      <View style={{ gap: 8 }}>
        <FieldLabel label="How did you hear about Waffles & House?" required />
        <ChipGroup options={HOW_HEARD_OPTIONS} value={howHeard} onChange={(v) => onChange('howHeard', v)} />
      </View>
      <View style={{ gap: 8 }}>
        <FieldLabel label="Have you been to Burning Man before?" required />
        <ChipGroup options={BM_OPTIONS} value={burningManBefore} onChange={(v) => onChange('burningManBefore', v)} />
      </View>
    </StepCard>
  );
}
```

- [ ] **Step 5: Component test**

```typescript
import { fireEvent, render, screen } from '@testing-library/react-native';
import { describe, expect, it, vi } from 'vitest';
import StepBackground from '@/components/applicant/application/step-background';

describe('StepBackground', () => {
  it('renders both questions', () => {
    render(<StepBackground howHeard="" burningManBefore="" onChange={() => {}} />);
    expect(screen.getByText(/how did you hear/i)).toBeTruthy();
    expect(screen.getByText(/burning man before/i)).toBeTruthy();
  });
  it('forwards howHeard', () => {
    const onChange = vi.fn();
    render(<StepBackground howHeard="" burningManBefore="" onChange={onChange} />);
    fireEvent.press(screen.getByText('Friend or camp member'));
    expect(onChange).toHaveBeenCalledWith('howHeard', 'friend');
  });
  it('forwards burningManBefore', () => {
    const onChange = vi.fn();
    render(<StepBackground howHeard="" burningManBefore="" onChange={onChange} />);
    fireEvent.press(screen.getByText('Yes'));
    expect(onChange).toHaveBeenCalledWith('burningManBefore', 'yes');
  });
});
```

- [ ] **Step 6: Run tests, verify pass**

- [ ] **Step 7: Commit**

```bash
git add components/applicant/application/step-background.tsx components/applicant/application/step-background.schema.ts __tests__/components/applicant/step-background.test.tsx
git commit -m "feat(applicant): rewrite step-background with ChipGroup + Zod"
```

---

## Task 4: `step-camp.schema.ts` + `step-camp.tsx`

**Files:**
- Replace: `components/applicant/application/step-camp.tsx`
- Create: `components/applicant/application/step-camp.schema.ts`
- Test: `__tests__/components/applicant/step-camp.test.tsx`

- [ ] **Step 1: Schema test**

```typescript
import { describe, expect, it } from 'vitest';
import { stepCampSchema } from '@/components/applicant/application/step-camp.schema';

describe('stepCampSchema', () => {
  it('passes with required enums', () => {
    expect(stepCampSchema.safeParse({ shelterType: 'joining_rv', ticketStatus: 'have_ticket' }).success).toBe(true);
  });
  it('passes with optional shelterMates', () => {
    expect(stepCampSchema.safeParse({ shelterType: 'shiftpod_tent', ticketStatus: 'looking', shelterMates: 'Alice + Bob' }).success).toBe(true);
  });
  it('fails on missing shelterType', () => {
    expect(stepCampSchema.safeParse({ shelterType: '', ticketStatus: 'have_ticket' }).success).toBe(false);
  });
});
```

- [ ] **Step 2: Run, fail**

- [ ] **Step 3: Implement schema**

```typescript
import { z } from 'zod';
import { SHELTER_TYPE_OPTIONS, TICKET_STATUS_OPTIONS } from '@/types/application';

const shelterValues = SHELTER_TYPE_OPTIONS.map((o) => o.value) as [string, ...string[]];
const ticketValues = TICKET_STATUS_OPTIONS.map((o) => o.value) as [string, ...string[]];

export const stepCampSchema = z.object({
  shelterType: z.enum(shelterValues, { errorMap: () => ({ message: 'Pick a shelter type' }) }),
  ticketStatus: z.enum(ticketValues, { errorMap: () => ({ message: 'Pick a ticket status' }) }),
  shelterMates: z.string().optional(),
});
```

- [ ] **Step 4: Implement component**

```tsx
import { View } from 'react-native';
import ChipGroup from '@/components/forms/ChipGroup';
import FieldLabel from '@/components/forms/FieldLabel';
import FormTextInput from '@/components/forms/FormTextInput';
import StepCard from '@/components/forms/StepCard';
import { STEP_COPY } from '@/lib/content/applicant-copy';
import { SHELTER_TYPE_OPTIONS, TICKET_STATUS_OPTIONS } from '@/types/application';

export interface StepCampProps {
  shelterType: string;
  ticketStatus: string;
  shelterMates: string;
  onChange: (field: string, value: string) => void;
}

export default function StepCamp({ shelterType, ticketStatus, shelterMates, onChange }: StepCampProps) {
  const copy = STEP_COPY.camp;
  return (
    <StepCard icon={copy.icon} title={copy.title} subtitle={copy.subtitle}>
      <View style={{ gap: 8 }}>
        <FieldLabel label="Shelter type" required />
        <ChipGroup options={SHELTER_TYPE_OPTIONS} value={shelterType} onChange={(v) => onChange('shelterType', v)} />
      </View>
      <FormTextInput label="Shelter mates" value={shelterMates} onChangeText={(v) => onChange('shelterMates', v)} placeholder="Who are you sharing with?" />
      <View style={{ gap: 8 }}>
        <FieldLabel label="Ticket status" required />
        <ChipGroup options={TICKET_STATUS_OPTIONS} value={ticketStatus} onChange={(v) => onChange('ticketStatus', v)} />
      </View>
    </StepCard>
  );
}
```

- [ ] **Step 5: Component test**

```typescript
import { fireEvent, render, screen } from '@testing-library/react-native';
import { describe, expect, it, vi } from 'vitest';
import StepCamp from '@/components/applicant/application/step-camp';

describe('StepCamp', () => {
  it('renders fields', () => {
    render(<StepCamp shelterType="" ticketStatus="" shelterMates="" onChange={() => {}} />);
    expect(screen.getByText(/shelter type/i)).toBeTruthy();
    expect(screen.getByText(/ticket status/i)).toBeTruthy();
  });
  it('forwards shelterType', () => {
    const onChange = vi.fn();
    render(<StepCamp shelterType="" ticketStatus="" shelterMates="" onChange={onChange} />);
    fireEvent.press(screen.getByText('Joining an RV'));
    expect(onChange).toHaveBeenCalledWith('shelterType', 'joining_rv');
  });
});
```

- [ ] **Step 6: Run tests, verify pass**

- [ ] **Step 7: Commit**

```bash
git add components/applicant/application/step-camp.tsx components/applicant/application/step-camp.schema.ts __tests__/components/applicant/step-camp.test.tsx
git commit -m "feat(applicant): rewrite step-camp with ChipGroup + Zod"
```

---

## Task 5: `step-contribute.schema.ts` + `step-contribute.tsx`

**Files:**
- Replace: `components/applicant/application/step-participate.tsx` → `step-contribute.tsx` (new filename)
- Delete the old `step-participate.tsx` after the new one is in place.
- Create: `components/applicant/application/step-contribute.schema.ts`
- Test: `__tests__/components/applicant/step-contribute.test.tsx`

Build/strike toggles with conditional sub-sections, multi-select skills via `MultiChipGroup`, dates via `DateGridPicker`.

- [ ] **Step 1: Schema test**

```typescript
import { describe, expect, it } from 'vitest';
import { stepContributeSchema } from '@/components/applicant/application/step-contribute.schema';

describe('stepContributeSchema', () => {
  it('passes with both toggles off', () => {
    expect(stepContributeSchema.safeParse({ buildAvailable: false, strikeAvailable: false }).success).toBe(true);
  });
  it('requires date + skill when buildAvailable', () => {
    expect(stepContributeSchema.safeParse({ buildAvailable: true, strikeAvailable: false }).success).toBe(false);
    expect(stepContributeSchema.safeParse({ buildAvailable: true, strikeAvailable: false, buildArrival: '2026-08-24', buildSkills: 'Carpentry' }).success).toBe(true);
  });
  it('requires date + skill when strikeAvailable', () => {
    expect(stepContributeSchema.safeParse({ buildAvailable: false, strikeAvailable: true }).success).toBe(false);
    expect(stepContributeSchema.safeParse({ buildAvailable: false, strikeAvailable: true, strikeDeparture: '2026-09-07', strikeHelp: 'Packing' }).success).toBe(true);
  });
});
```

**Note:** `BUILD_ARRIVAL_OPTIONS` / `STRIKE_DEPARTURE_OPTIONS` come from `new Date().getFullYear()` at module load — the test dates `2026-08-24` / `2026-09-07` assume the test runs in 2026. If running in another year, update fixture dates to match `BUILD_WEEK_START` / `STRIKE_START` constants in `types/application.ts`.

- [ ] **Step 2: Run, fail**

- [ ] **Step 3: Implement schema**

```typescript
import { z } from 'zod';
import { BUILD_ARRIVAL_OPTIONS, STRIKE_DEPARTURE_OPTIONS } from '@/types/application';

const buildArrivalValues = BUILD_ARRIVAL_OPTIONS.map((o) => o.value) as [string, ...string[]];
const strikeDepartureValues = STRIKE_DEPARTURE_OPTIONS.map((o) => o.value) as [string, ...string[]];

export const stepContributeSchema = z.object({
  buildAvailable: z.boolean(),
  buildArrival: z.string().optional(),
  buildSkills: z.string().optional(),
  strikeAvailable: z.boolean(),
  strikeDeparture: z.string().optional(),
  strikeHelp: z.string().optional(),
}).superRefine((data, ctx) => {
  if (data.buildAvailable) {
    if (!data.buildArrival || !buildArrivalValues.includes(data.buildArrival)) {
      ctx.addIssue({ code: 'custom', path: ['buildArrival'], message: 'Pick a build arrival date' });
    }
    if (!data.buildSkills) {
      ctx.addIssue({ code: 'custom', path: ['buildSkills'], message: 'Pick at least one build skill' });
    }
  }
  if (data.strikeAvailable) {
    if (!data.strikeDeparture || !strikeDepartureValues.includes(data.strikeDeparture)) {
      ctx.addIssue({ code: 'custom', path: ['strikeDeparture'], message: 'Pick a strike departure date' });
    }
    if (!data.strikeHelp) {
      ctx.addIssue({ code: 'custom', path: ['strikeHelp'], message: 'Pick at least one strike skill' });
    }
  }
});
```

- [ ] **Step 4: Implement component**

```tsx
import { View } from 'react-native';
import { List, Surface, Switch, useTheme } from 'react-native-paper';
import DateGridPicker from '@/components/forms/DateGridPicker';
import FieldLabel from '@/components/forms/FieldLabel';
import MultiChipGroup from '@/components/forms/MultiChipGroup';
import StepCard from '@/components/forms/StepCard';
import { STEP_COPY } from '@/lib/content/applicant-copy';
import { BUILD_ARRIVAL_OPTIONS, BUILD_SKILLS, STRIKE_DEPARTURE_OPTIONS, STRIKE_SKILLS } from '@/types/application';

export interface StepContributeProps {
  buildAvailable: boolean;
  buildArrival: string;
  buildSkills: string;
  strikeAvailable: boolean;
  strikeDeparture: string;
  strikeHelp: string;
  onChange: (field: string, value: string | boolean) => void;
}

export default function StepContribute(props: StepContributeProps) {
  const { buildAvailable, buildArrival, buildSkills, strikeAvailable, strikeDeparture, strikeHelp, onChange } = props;
  const theme = useTheme();
  const copy = STEP_COPY.contribute;
  const buildSkillsArr = MultiChipGroup.parse(buildSkills);
  const strikeSkillsArr = MultiChipGroup.parse(strikeHelp);

  return (
    <StepCard icon={copy.icon} title={copy.title} subtitle={copy.subtitle}>
      <List.Item
        title="Available for build week?"
        right={() => <Switch value={buildAvailable} onValueChange={(v) => onChange('buildAvailable', v)} />}
        style={{ paddingHorizontal: 0 }}
      />
      {buildAvailable && (
        <Surface style={{ borderRadius: 12, padding: 12, gap: 12, backgroundColor: theme.colors.surfaceVariant }}>
          <View style={{ gap: 8 }}>
            <FieldLabel label="Build arrival date" required />
            <DateGridPicker options={BUILD_ARRIVAL_OPTIONS} value={buildArrival} onChange={(v) => onChange('buildArrival', v)} placeholder="Select your arrival date" />
          </View>
          <View style={{ gap: 8 }}>
            <FieldLabel label="Build skills" required helperText={copy.buildSkillsHelper} />
            <MultiChipGroup options={BUILD_SKILLS} value={buildSkillsArr} onChange={(next) => onChange('buildSkills', MultiChipGroup.serialize(next))} />
          </View>
        </Surface>
      )}
      <List.Item
        title="Available for strike?"
        right={() => <Switch value={strikeAvailable} onValueChange={(v) => onChange('strikeAvailable', v)} />}
        style={{ paddingHorizontal: 0 }}
      />
      {strikeAvailable && (
        <Surface style={{ borderRadius: 12, padding: 12, gap: 12, backgroundColor: theme.colors.surfaceVariant }}>
          <View style={{ gap: 8 }}>
            <FieldLabel label="Strike departure date" required />
            <DateGridPicker options={STRIKE_DEPARTURE_OPTIONS} value={strikeDeparture} onChange={(v) => onChange('strikeDeparture', v)} placeholder="Select your departure date" />
          </View>
          <View style={{ gap: 8 }}>
            <FieldLabel label="Strike skills" required helperText={copy.strikeSkillsHelper} />
            <MultiChipGroup options={STRIKE_SKILLS} value={strikeSkillsArr} onChange={(next) => onChange('strikeHelp', MultiChipGroup.serialize(next))} />
          </View>
        </Surface>
      )}
    </StepCard>
  );
}
```

- [ ] **Step 5: Component test**

```typescript
import { render, screen } from '@testing-library/react-native';
import { describe, expect, it } from 'vitest';
import StepContribute from '@/components/applicant/application/step-contribute';

describe('StepContribute', () => {
  it('renders both toggles', () => {
    render(<StepContribute buildAvailable={false} buildArrival="" buildSkills="" strikeAvailable={false} strikeDeparture="" strikeHelp="" onChange={() => {}} />);
    expect(screen.getByText(/available for build week/i)).toBeTruthy();
    expect(screen.getByText(/available for strike/i)).toBeTruthy();
  });
  it('shows build sub-section when buildAvailable', () => {
    render(<StepContribute buildAvailable={true} buildArrival="" buildSkills="" strikeAvailable={false} strikeDeparture="" strikeHelp="" onChange={() => {}} />);
    expect(screen.getByText(/build arrival date/i)).toBeTruthy();
    expect(screen.getByText(/build skills/i)).toBeTruthy();
  });
});
```

- [ ] **Step 6: Run tests, verify pass**

- [ ] **Step 7: Delete the old `step-participate.tsx`**

```bash
git rm components/applicant/application/step-participate.tsx
```

- [ ] **Step 8: Commit**

```bash
git add components/applicant/application/step-contribute.tsx components/applicant/application/step-contribute.schema.ts __tests__/components/applicant/step-contribute.test.tsx
git commit -m "feat(applicant): replace step-participate with step-contribute"
```

---

## Task 6: `step-review.schema.ts` + `step-review.tsx` + new `review-summary.tsx`

**Files:**
- Replace: `components/applicant/application/step-review.tsx`
- Replace: `components/applicant/application/review-summary.tsx`
- Create: `components/applicant/application/step-review.schema.ts`
- Test: `__tests__/components/applicant/step-review.test.tsx`

Review step summarizes ALL steps including name/phone/city (fixes audit C2), plus the 10P agreement.

- [ ] **Step 1: Schema test**

```typescript
import { describe, expect, it } from 'vitest';
import { stepReviewSchema } from '@/components/applicant/application/step-review.schema';

describe('stepReviewSchema', () => {
  it('passes with agreesToPrinciples: true', () => {
    expect(stepReviewSchema.safeParse({ agreesToPrinciples: true }).success).toBe(true);
  });
  it('fails when false', () => {
    expect(stepReviewSchema.safeParse({ agreesToPrinciples: false }).success).toBe(false);
  });
});
```

- [ ] **Step 2: Run, fail**

- [ ] **Step 3: Implement schema**

```typescript
import { z } from 'zod';

export const stepReviewSchema = z.object({
  agreesToPrinciples: z.literal(true, { errorMap: () => ({ message: 'Agree to the 10 Principles to send' }) }),
});
```

- [ ] **Step 4: Implement `review-summary.tsx`** with name/phone/city + Edit pencils

```tsx
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, Text, useTheme } from 'react-native-paper';
import MultiChipGroup from '@/components/forms/MultiChipGroup';
import type { ApplicationDraftRequest } from '@/types/application';
import { HOW_HEARD_OPTIONS, SHELTER_TYPE_OPTIONS, TICKET_STATUS_OPTIONS } from '@/types/application';

interface Props {
  formData: Partial<ApplicationDraftRequest>;
  onEditStep: (stepIndex: number) => void;
}

interface Row { label: string; value: string; step: number; }

export default function ReviewSummary({ formData, onEditStep }: Props) {
  const theme = useTheme();
  const buildSkillsLabel = MultiChipGroup.parse(formData.buildSkills).join(', ');
  const strikeSkillsLabel = MultiChipGroup.parse(formData.strikeHelp).join(', ');

  const rows: Row[] = [
    { label: 'Name', value: `${formData.firstName ?? ''} ${formData.lastName ?? ''}`.trim() || '—', step: 0 },
    { label: 'Phone', value: formData.phone || '—', step: 0 },
    { label: 'Home city', value: formData.homeCity || '—', step: 0 },
    { label: 'How heard', value: HOW_HEARD_OPTIONS.find((o) => o.value === formData.howHeard)?.label ?? '—', step: 2 },
    { label: 'Burning Man before', value: formData.burningManBefore || '—', step: 2 },
    { label: 'Shelter type', value: SHELTER_TYPE_OPTIONS.find((o) => o.value === formData.shelterType)?.label ?? '—', step: 3 },
    { label: 'Shelter mates', value: formData.shelterMates || '—', step: 3 },
    { label: 'Ticket status', value: TICKET_STATUS_OPTIONS.find((o) => o.value === formData.ticketStatus)?.label ?? '—', step: 3 },
    { label: 'Build week', value: formData.buildAvailable ? 'Yes' : 'No', step: 4 },
    ...(formData.buildAvailable
      ? [
          { label: 'Build arrival', value: formData.buildArrival || '—', step: 4 },
          { label: 'Build skills', value: buildSkillsLabel || '—', step: 4 },
        ]
      : []),
    { label: 'Strike', value: formData.strikeAvailable ? 'Yes' : 'No', step: 4 },
    ...(formData.strikeAvailable
      ? [
          { label: 'Strike departure', value: formData.strikeDeparture || '—', step: 4 },
          { label: 'Strike skills', value: strikeSkillsLabel || '—', step: 4 },
        ]
      : []),
  ];

  return (
    <View style={styles.rows}>
      {rows.map((row) => (
        <View key={row.label} style={[styles.row, { borderBottomColor: theme.colors.outlineVariant }]}>
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, flex: 1 }}>{row.label}</Text>
          <Text variant="bodyMedium" style={{ fontWeight: '500', color: theme.colors.onSurface, flex: 2, textAlign: 'right' }}>{row.value}</Text>
          <Pressable onPress={() => onEditStep(row.step)} hitSlop={8} style={styles.editBtn} testID={`edit-step-${row.step}`}>
            <Icon source="pencil-outline" size={16} color={theme.colors.primary} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  rows: { gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  editBtn: { padding: 4 },
});
```

- [ ] **Step 5: Implement `step-review.tsx`**

```tsx
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Checkbox, Text, useTheme } from 'react-native-paper';
import ReviewSummary from '@/components/applicant/application/review-summary';
import TenPrinciplesModal from '@/components/applicant/ten-principles-modal';
import StepCard from '@/components/forms/StepCard';
import { STEP_COPY } from '@/lib/content/applicant-copy';
import type { ApplicationDraftRequest } from '@/types/application';

export interface StepReviewProps {
  formData: Partial<ApplicationDraftRequest>;
  agreesToPrinciples: boolean;
  onEditStep: (stepIndex: number) => void;
  onChange: (field: string, value: boolean) => void;
}

export default function StepReview({ formData, agreesToPrinciples, onEditStep, onChange }: StepReviewProps) {
  const theme = useTheme();
  const [tpOpen, setTpOpen] = useState(false);
  const copy = STEP_COPY.review;
  return (
    <>
      <StepCard icon={copy.icon} title={copy.title} subtitle={copy.subtitle}>
        <ReviewSummary formData={formData} onEditStep={onEditStep} />
      </StepCard>
      <View style={{ marginTop: 12, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.outlineVariant, flexDirection: 'row', alignItems: 'center', gap: 8 }} testID="agree-principles-row">
        <Checkbox
          status={agreesToPrinciples ? 'checked' : 'unchecked'}
          onPress={() => onChange('agreesToPrinciples', !agreesToPrinciples)}
        />
        <Text variant="bodyMedium" style={{ flex: 1, color: theme.colors.onSurface }}>
          I agree to follow the{' '}
          <Pressable onPress={() => setTpOpen(true)} hitSlop={4}>
            <Text variant="bodyMedium" style={{ color: theme.colors.primary, textDecorationLine: 'underline' }}>
              10 Principles
            </Text>
          </Pressable>
          .
        </Text>
      </View>
      <TenPrinciplesModal visible={tpOpen} onDismiss={() => setTpOpen(false)} />
    </>
  );
}
```

- [ ] **Step 6: Component test**

```typescript
import { fireEvent, render, screen } from '@testing-library/react-native';
import { describe, expect, it, vi } from 'vitest';
import StepReview from '@/components/applicant/application/step-review';

describe('StepReview', () => {
  it('renders name and phone in review', () => {
    render(<StepReview formData={{ firstName: 'Nick', lastName: 'Parker', phone: '(555) 123-4567' }} agreesToPrinciples={false} onEditStep={() => {}} onChange={() => {}} />);
    expect(screen.getByText(/Nick Parker/)).toBeTruthy();
    expect(screen.getByText(/\(555\) 123-4567/)).toBeTruthy();
  });
  it('fires onEditStep when pencil tapped', () => {
    const onEditStep = vi.fn();
    render(<StepReview formData={{ firstName: 'A', lastName: 'B', phone: '5551234567' }} agreesToPrinciples={false} onEditStep={onEditStep} onChange={() => {}} />);
    fireEvent.press(screen.getByTestId('edit-step-0'));
    expect(onEditStep).toHaveBeenCalledWith(0);
  });
});
```

- [ ] **Step 7: Run tests, verify pass**

- [ ] **Step 8: Commit**

```bash
git add components/applicant/application/step-review.tsx components/applicant/application/step-review.schema.ts components/applicant/application/review-summary.tsx __tests__/components/applicant/step-review.test.tsx
git commit -m "feat(applicant): rewrite step-review with full summary + 10P modal"
```

---

## Task 7: `TenPrinciplesModal`

**Files:**
- Create: `components/applicant/ten-principles-modal.tsx`
- Test: `__tests__/components/applicant/ten-principles-modal.test.tsx`

- [ ] **Step 1: Test**

```typescript
import { render, screen } from '@testing-library/react-native';
import { describe, expect, it } from 'vitest';
import TenPrinciplesModal from '@/components/applicant/ten-principles-modal';

describe('TenPrinciplesModal', () => {
  it('renders all 10 principle titles when visible', () => {
    render(<TenPrinciplesModal visible onDismiss={() => {}} />);
    expect(screen.getByText('Radical Inclusion')).toBeTruthy();
    expect(screen.getByText('Immediacy')).toBeTruthy();
  });
  it('hides content when not visible', () => {
    render(<TenPrinciplesModal visible={false} onDismiss={() => {}} />);
    expect(screen.queryByText('Radical Inclusion')).toBeNull();
  });
});
```

- [ ] **Step 2: Run, fail**

- [ ] **Step 3: Implement**

```tsx
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Modal, Portal, Text, useTheme } from 'react-native-paper';
import { TEN_PRINCIPLES } from '@/lib/content/ten-principles';

interface Props { visible: boolean; onDismiss: () => void; }

export default function TenPrinciplesModal({ visible, onDismiss }: Props) {
  const theme = useTheme();
  return (
    <Portal>
      <Modal visible={visible} onDismiss={onDismiss} contentContainerStyle={[styles.sheet, { backgroundColor: theme.colors.surface }]}>
        <Text variant="titleLarge" style={[styles.title, { color: theme.colors.onSurface }]}>The 10 Principles</Text>
        <ScrollView style={{ maxHeight: 480 }}>
          {TEN_PRINCIPLES.map((p) => (
            <View key={p.title} style={styles.row}>
              <Text variant="titleSmall" style={{ color: theme.colors.onSurface }}>{p.title}</Text>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>{p.body}</Text>
            </View>
          ))}
        </ScrollView>
        <Button mode="contained" onPress={onDismiss} style={{ marginTop: 12 }}>Close</Button>
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  sheet: { margin: 16, borderRadius: 16, padding: 16 },
  title: { marginBottom: 12 },
  row: { paddingVertical: 8, gap: 4 },
});
```

- [ ] **Step 4: Run test, verify pass**

- [ ] **Step 5: Commit**

```bash
git add components/applicant/ten-principles-modal.tsx __tests__/components/applicant/ten-principles-modal.test.tsx
git commit -m "feat(applicant): add TenPrinciplesModal"
```

---

## Task 8: `useDeleteDraft` hook

**Files:**
- Create: `hooks/use-delete-draft.ts`

Mutation that calls admin app's `DELETE /api/applications/draft`.

- [ ] **Step 1: Implement**

```typescript
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export function useDeleteDraft() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => api.delete('/api/applications/draft'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['application'] }),
  });
}
```

- [ ] **Step 2: Commit**

```bash
git add hooks/use-delete-draft.ts
git commit -m "feat(hooks): add useDeleteDraft mutation"
```

(Integration test covered via the wizard E2E in Task 16.)

---

## Task 9: Wizard orchestrator rewrite

**Files:**
- Replace: `app/(applicant)/application/index.tsx`
- Delete: `components/applicant/application/step-info.tsx`
- Modify: `types/application.ts` (add `homeCity?: string` to `ApplicationDraftRequest`; also add `homeCity?: string` to the profile shape used by `useApplication` if needed for response typing)

- [ ] **Step 1: Extend `ApplicationDraftRequest`**

In `types/application.ts`, add the `homeCity?: string;` field to `ApplicationDraftRequest`. Also confirm the profile shape returned by `useApplication` carries `homeCity` (likely under `response.profile.homeCity`; check `hooks/use-application.ts` and `lib/queries/profiles.ts` for naming).

- [ ] **Step 2: Replace `app/(applicant)/application/index.tsx`**

```tsx
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import StepBackground from '@/components/applicant/application/step-background';
import { stepBackgroundSchema } from '@/components/applicant/application/step-background.schema';
import StepBasics from '@/components/applicant/application/step-basics';
import { stepBasicsSchema } from '@/components/applicant/application/step-basics.schema';
import StepCamp from '@/components/applicant/application/step-camp';
import { stepCampSchema } from '@/components/applicant/application/step-camp.schema';
import StepContribute from '@/components/applicant/application/step-contribute';
import { stepContributeSchema } from '@/components/applicant/application/step-contribute.schema';
import StepReview from '@/components/applicant/application/step-review';
import { stepReviewSchema } from '@/components/applicant/application/step-review.schema';
import StepStory from '@/components/applicant/application/step-story';
import { stepStorySchema } from '@/components/applicant/application/step-story.schema';
import WizardShell, { type WizardStep } from '@/components/forms/WizardShell';
import { useApplication, useSaveDraft, useSubmitApplication } from '@/hooks/use-application';
import { useAutoSaveDraft } from '@/hooks/use-auto-save-draft';
import { useDeleteDraft } from '@/hooks/use-delete-draft';
import { signOut } from '@/hooks/use-sign-out';
import { useStepValidation } from '@/hooks/use-step-validation';
import { SAVE_FAILED_MSG, SUBMIT_FAILED_MSG } from '@/lib/content/applicant-copy';
import { getUserErrorMessage } from '@/lib/user-error';
import { useToastStore } from '@/stores/toast-store';
import type { ApplicationDraftRequest } from '@/types/application';

const STEPS: WizardStep[] = [
  { id: 'basics', label: 'Basics', icon: 'account-outline' },
  { id: 'story', label: 'Story', icon: 'pencil-outline' },
  { id: 'background', label: 'Background', icon: 'compass-outline' },
  { id: 'camp', label: 'Camp', icon: 'tent' },
  { id: 'contribute', label: 'Contribute', icon: 'hammer' },
  { id: 'review', label: 'Review', icon: 'check-circle-outline' },
];

const PLACEHOLDER_FIRSTNAME = 'New';
const PLACEHOLDER_LASTNAME = 'User';

function schemaForStep(idx: number): z.ZodTypeAny {
  switch (idx) {
    case 0: return stepBasicsSchema;
    case 1: return stepStorySchema;
    case 2: return stepBackgroundSchema;
    case 3: return stepCampSchema;
    case 4: return stepContributeSchema;
    case 5: return stepReviewSchema;
    default: return stepBasicsSchema;
  }
}

export default function ApplicationWizardScreen() {
  const { data: response, isLoading, error } = useApplication();
  const saveDraft = useSaveDraft();
  const submitApplication = useSubmitApplication();
  const deleteDraft = useDeleteDraft();
  const showToast = useToastStore((s) => s.showToast);

  const [currentStep, setCurrentStep] = useState(0);
  const hasInitialized = useRef(false);
  const [formData, setFormData] = useState<Partial<ApplicationDraftRequest>>({
    firstName: '', lastName: '', phone: '', homeCity: '',
    howHeard: '', burningManBefore: '',
    shelterType: '', shelterMates: '', ticketStatus: '',
    buildAvailable: false, buildArrival: '', buildSkills: '',
    strikeAvailable: false, strikeDeparture: '', strikeHelp: '',
    aboutYourself: '', agreesToPrinciples: false,
  });

  useEffect(() => {
    if (response && !hasInitialized.current) {
      hasInitialized.current = true;
      const app = response.application;
      const prof = response.profile;
      const isPlaceholder = prof.firstName === PLACEHOLDER_FIRSTNAME && prof.lastName === PLACEHOLDER_LASTNAME;
      setCurrentStep(app?.draftStep ?? 0);
      setFormData({
        firstName: isPlaceholder ? '' : (prof.firstName ?? ''),
        lastName: isPlaceholder ? '' : (prof.lastName ?? ''),
        phone: prof.phone ?? '',
        homeCity: (prof as { homeCity?: string }).homeCity ?? '',
        howHeard: app?.howHeard ?? '',
        burningManBefore: app?.burningManBefore ?? '',
        shelterType: app?.shelterType ?? '',
        shelterMates: app?.shelterMates ?? '',
        ticketStatus: app?.ticketStatus ?? '',
        buildAvailable: app?.buildAvailable ?? false,
        buildArrival: app?.buildArrival ?? '',
        buildSkills: app?.buildSkills ?? '',
        strikeAvailable: app?.strikeAvailable ?? false,
        strikeDeparture: app?.strikeDeparture ?? '',
        strikeHelp: app?.strikeHelp ?? '',
        aboutYourself: app?.aboutYourself ?? '',
        agreesToPrinciples: app?.agreesToPrinciples ?? false,
      });
    }
  }, [response]);

  const stripEmptyEnums = useCallback(<T extends Record<string, unknown>>(obj: T): T => {
    const ENUM_FIELDS = ['howHeard', 'burningManBefore', 'shelterType', 'ticketStatus'] as const;
    for (const key of ENUM_FIELDS) {
      if ((obj as Record<string, unknown>)[key] === '') delete (obj as Record<string, unknown>)[key];
    }
    return obj;
  }, []);

  const { status: autoSaveStatus, cancel: cancelAutoSave } = useAutoSaveDraft({
    formData,
    saveDraft,
    hasInitialized: hasInitialized.current,
    currentStep,
    stripEmptyEnums,
  });

  const validation = useStepValidation(schemaForStep(currentStep), formData);
  const disabledReason = !validation.canAdvance ? validation.firstError : undefined;

  function updateField(field: string, value: string | boolean) {
    setFormData((prev) => ({ ...prev, [field]: value }));
  }

  async function handleContinue() {
    if (!validation.canAdvance) return;
    cancelAutoSave();
    try {
      const payload = stripEmptyEnums({ ...formData, draftStep: currentStep + 1 });
      await saveDraft.mutateAsync(payload as ApplicationDraftRequest);
      setCurrentStep((p) => p + 1);
    } catch (e) {
      showToast('error', getUserErrorMessage(e, 'application-save-draft', SAVE_FAILED_MSG));
    }
  }

  async function handleSubmit() {
    if (!validation.canAdvance) return;
    cancelAutoSave();
    try {
      const payload = stripEmptyEnums({
        ...formData,
        draftStep: STEPS.length,
        aboutYourself: formData.aboutYourself ?? '',
        agreesToPrinciples: true,
      });
      await submitApplication.mutateAsync(payload as never);
      router.replace('/(applicant)/status');
    } catch (e) {
      showToast('error', getUserErrorMessage(e, 'application-submit', SUBMIT_FAILED_MSG));
    }
  }

  async function handleDeleteDraft() {
    try {
      await deleteDraft.mutateAsync();
      router.replace('/(auth)/welcome');
    } catch (e) {
      showToast('error', getUserErrorMessage(e, 'application-delete-draft', 'Could not delete draft'));
    }
  }

  if (isLoading) return null;
  if (error) {
    showToast('error', error.message);
    return null;
  }

  return (
    <WizardShell
      steps={STEPS}
      currentStepIndex={currentStep}
      canAdvance={validation.canAdvance}
      disabledReason={disabledReason}
      autoSaveStatus={autoSaveStatus}
      isFirstStep={currentStep === 0}
      isLastStep={currentStep === STEPS.length - 1}
      isSubmitting={submitApplication.isPending}
      onBack={() => setCurrentStep((p) => Math.max(0, p - 1))}
      onContinue={handleContinue}
      onSubmit={handleSubmit}
      onSaveAndExit={() => router.replace('/(applicant)/status')}
      onSignOut={signOut}
      onDeleteDraft={handleDeleteDraft}
    >
      {currentStep === 0 && <StepBasics firstName={formData.firstName ?? ''} lastName={formData.lastName ?? ''} phone={formData.phone ?? ''} homeCity={formData.homeCity ?? ''} email={response?.profile?.email ?? ''} onChange={updateField} />}
      {currentStep === 1 && <StepStory aboutYourself={formData.aboutYourself ?? ''} onChange={updateField} />}
      {currentStep === 2 && <StepBackground howHeard={formData.howHeard ?? ''} burningManBefore={formData.burningManBefore ?? ''} onChange={updateField} />}
      {currentStep === 3 && <StepCamp shelterType={formData.shelterType ?? ''} shelterMates={formData.shelterMates ?? ''} ticketStatus={formData.ticketStatus ?? ''} onChange={updateField} />}
      {currentStep === 4 && <StepContribute buildAvailable={formData.buildAvailable ?? false} buildArrival={formData.buildArrival ?? ''} buildSkills={formData.buildSkills ?? ''} strikeAvailable={formData.strikeAvailable ?? false} strikeDeparture={formData.strikeDeparture ?? ''} strikeHelp={formData.strikeHelp ?? ''} onChange={updateField} />}
      {currentStep === 5 && <StepReview formData={formData} agreesToPrinciples={formData.agreesToPrinciples ?? false} onEditStep={(idx) => setCurrentStep(idx)} onChange={updateField} />}
    </WizardShell>
  );
}
```

- [ ] **Step 3: Delete old `step-info.tsx`**

```bash
git rm components/applicant/application/step-info.tsx
```

- [ ] **Step 4: Run app on iOS simulator**

Run: `npm run ios` and walk all 6 steps. Verify Continue is disabled with the right banner on incomplete steps. Submit fires from Step 6.

- [ ] **Step 5: Lint + typecheck**

Run: `npm run lint && npx tsc --noEmit`

- [ ] **Step 6: Commit**

```bash
git add app/(applicant)/application/index.tsx types/application.ts
git commit -m "feat(applicant): rewrite wizard orchestrator on top of WizardShell"
```

---

## Task 10: Re-skin `(applicant)/status.tsx`

**Files:**
- Modify: `app/(applicant)/status.tsx`

- [ ] **Step 1: Remove inline `STATUS_IMAGES`**

Replace the inline `STATUS_IMAGES` map with `import { STATUS_IMAGES } from '@/lib/content/status-imagery';`.

- [ ] **Step 2: Replace inline notice blocks with `NoticeCard`**

Each `<View style={[styles.notice, styles.noticeInfo]}>...</View>` becomes:

```tsx
<NoticeCard variant="info" title="Check your email">
  Look for an email from Waffles & House with your interview invitation and next steps.
</NoticeCard>
```

Repeat for `noticeSuccess` (`variant="success"`).

- [ ] **Step 3: Remove the `notice`/`noticeInfo`/`noticeSuccess`/`noticeMessage` styles** from the StyleSheet (no longer used).

- [ ] **Step 4: Run app, walk status states manually**

Run: `npm run ios`. Verify each status state renders correctly in light + dark.

- [ ] **Step 5: Commit**

```bash
git add app/(applicant)/status.tsx
git commit -m "refactor(applicant): re-skin status screen with NoticeCard + theme tokens"
```

---

## Task 11: Re-skin `(auth)/apply-info.tsx`

**Files:**
- Modify: `app/(auth)/apply-info.tsx`

- [ ] **Step 1: Replace hardcoded background**

In `styles.screen`, replace `backgroundColor: '#fffbeb'` with `backgroundColor: theme.colors.surfaceWarm`. Apply via inline style on the `SafeAreaView` since the static `StyleSheet` can't access `useTheme()`.

- [ ] **Step 2: Wrap collapsible bodies in `StepCard`**

For each of Events / Contributing / Dues sections, wrap the inner content in `<StepCard icon="..." title="...">...</StepCard>` — preserve the existing Pressable collapsible header.

- [ ] **Step 3: Replace `LayoutAnimation` with reanimated**

Remove `LayoutAnimation.configureNext(...)`. Import `Animated, FadeInDown, FadeOutUp` from `react-native-reanimated`. Wrap collapsed content:

```tsx
{expandedSections.events && (
  <Animated.View entering={FadeInDown.duration(240)} exiting={FadeOutUp.duration(180)}>
    {/* existing content */}
  </Animated.View>
)}
```

- [ ] **Step 4: Verify visually in light + dark**

Run: `npm run ios`

- [ ] **Step 5: Commit**

```bash
git add app/(auth)/apply-info.tsx
git commit -m "refactor(auth): apply-info screen with theme tokens + reanimated"
```

---

## Task 12: Re-skin `(auth)/apply-requirements.tsx`

**Files:**
- Modify: `app/(auth)/apply-requirements.tsx`

- [ ] **Step 1: Replace warning card with `NoticeCard variant="danger"`**

The Card with `errorContainer` background becomes:

```tsx
<NoticeCard variant="danger" title="This isn't a service camp">
  <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
    Waffles & House is a participatory community. Every member contributes.
  </Text>
</NoticeCard>
```

- [ ] **Step 2: Replace bulleted Commitments with `ChecklistRow`**

Each `<Text>{'•'} ...</Text>` becomes `<ChecklistRow><Text>...</Text></ChecklistRow>`. For the "Follow the 10 Principles" item, wrap the text in a Pressable that opens the modal.

- [ ] **Step 3: Add modal state + import**

```tsx
import { useState } from 'react';
import TenPrinciplesModal from '@/components/applicant/ten-principles-modal';

const [tpOpen, setTpOpen] = useState(false);
// ... at end of return:
<TenPrinciplesModal visible={tpOpen} onDismiss={() => setTpOpen(false)} />
```

- [ ] **Step 4: Verify visually**

Run: `npm run ios`

- [ ] **Step 5: Commit**

```bash
git add app/(auth)/apply-requirements.tsx
git commit -m "refactor(auth): apply-requirements with NoticeCard + ChecklistRow + 10P modal"
```

---

## Task 13: Welcome screen tweaks

**Files:**
- Modify: `app/(auth)/welcome.tsx`

- [ ] **Step 1: Replace outline button border**

Add `useTheme` hook. Replace `borderColor: 'rgba(255,255,255,0.4)'` with `borderColor: theme.colors.outline`.

- [ ] **Step 2: Add dues caption** above the CTA group:

```tsx
<Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, marginBottom: 4 }}>
  Dues from $995 · scholarships available
</Text>
```

- [ ] **Step 3: Commit**

```bash
git add app/(auth)/welcome.tsx
git commit -m "feat(auth): welcome screen dues caption + theme outline"
```

---

## Task 14: OTP verify autofill drive-by

**Files:**
- Modify: `app/(auth)/otp-verify.tsx`

- [ ] **Step 1: Find OTP TextInput**

Run: `grep -n 'TextInput\|code\|otp' app/\(auth\)/otp-verify.tsx`

- [ ] **Step 2: Replace input with `FormTextInput` + autofill**

```tsx
import FormTextInput from '@/components/forms/FormTextInput';

<FormTextInput
  label="6-digit code"
  value={code}
  onChangeText={setCode}
  autofill="one-time-code"
  maxLength={6}
/>
```

- [ ] **Step 3: Verify**

iOS simulator: the field's `textContentType="oneTimeCode"` makes Quick Type auto-paste SMS codes.

- [ ] **Step 4: Commit**

```bash
git add app/(auth)/otp-verify.tsx
git commit -m "feat(auth): wire one-time-code autofill on OTP verify"
```

---

## Task 15: Hardcoded-hex sweep

**Files:**
- Modify any remaining hardcoded hex in `app/(applicant)/status.tsx`, `app/(auth)/apply-info.tsx`, `app/(auth)/apply-requirements.tsx`

Per ADR-0004, zero hardcoded hex in newly-rewritten screens.

- [ ] **Step 1: Audit**

```bash
grep -rn '#[0-9a-fA-F]\{3,8\}' app/\(applicant\) app/\(auth\) 2>/dev/null | grep -v 'png\|jpg'
```

- [ ] **Step 2: Token substitution**

Substitute each remaining literal:
- `#3b82f6` → `theme.colors.tertiary`
- `#eff6ff` → `theme.colors.tertiaryContainer`
- `#22c55e` → semantic context-appropriate token (often `primary` or new `successContainer`)
- `#f0fdf4` → `theme.colors.successContainer`
- `#fffbeb` → `theme.colors.surfaceWarm`
- `#4b5563` → `theme.colors.onSurfaceVariant`

- [ ] **Step 3: Re-audit, confirm clean**

- [ ] **Step 4: Commit**

```bash
git add app/(applicant)/status.tsx app/(auth)/apply-info.tsx app/(auth)/apply-requirements.tsx
git commit -m "refactor: purge hardcoded hex from applicant journey screens"
```

---

## Task 16: Update Maestro flow

**Files:**
- Modify: the existing `applicant-full` Maestro flow (run `find . -name '*applicant-full*' -o -name 'application*.yaml' 2>/dev/null | grep -v node_modules` to locate)

- [ ] **Step 1: Find flow file**

Run: `find . -path ./node_modules -prune -o -name 'applicant-full*' -print 2>/dev/null`

- [ ] **Step 2: Update step names**

The flow likely walks Info → Background → Camp → Participate → Review. Update to Basics → Story → Background → Camp → Contribute → Review.

- [ ] **Step 3: Add city autocomplete step**

After the phone field:

```yaml
- tapOn: "Home city"
- inputText: "SF"
- tapOn:
    text: "San Francisco · CA, USA"
- assertVisible: "San Francisco"
```

- [ ] **Step 4: Add the new Story step**

After Basics → Continue, expect Step 2 "Tell us your story":

```yaml
- assertVisible: "Tell us your story"
- tapOn:
    id: "Your story"
- inputText: "I love waffles and want to be part of this beautiful camp community."
- assertVisible: "characters"
- tapOn: "Continue →"
```

- [ ] **Step 5: Run flow**

```bash
npm run ios &
npm run e2e:applicant-full
```

- [ ] **Step 6: Commit**

```bash
git add <flow-file-path>
git commit -m "test(e2e): update applicant-full Maestro flow for 6-step wizard"
```

---

## Task 17: Detox smoke test for step gate

**Files:**
- Create: `e2e/applicant-shell.test.js`

- [ ] **Step 1: Implement**

```javascript
describe('Applicant Step 1 gate', () => {
  beforeAll(async () => {
    await device.launchApp({ newInstance: true });
  });

  it('stays on Step 1 when Continue tapped with empty fields', async () => {
    await expect(element(by.text(/Step 1 of 6/))).toBeVisible();
    await element(by.label('Continue →')).tap();
    await expect(element(by.text(/Step 1 of 6/))).toBeVisible();
  });

  it('advances to Step 2 once basics are filled', async () => {
    await element(by.label('First name')).typeText('Nick');
    await element(by.label('Last name')).typeText('Parker');
    await element(by.label('Phone')).typeText('5551234567');
    await element(by.label('Continue →')).tap();
    await expect(element(by.text(/Step 2 of 6/))).toBeVisible();
  });
});
```

(Requires a signed-in simulator state with role=applicant routed to the wizard. See CLAUDE.md `detox:test:ios:member-shell` pattern for an analogous setup.)

- [ ] **Step 2: Build + run**

```bash
npm run detox:build:ios
npm run detox:test:ios -- --testNamePattern="Applicant Step 1 gate"
```

- [ ] **Step 3: Commit**

```bash
git add e2e/applicant-shell.test.js
git commit -m "test(detox): add applicant Step 1 gate smoke test"
```

---

## Task 18: Final QA + open Journey PR

- [ ] **Step 1: Full test suite**

```bash
npm test
```

- [ ] **Step 2: Lint + typecheck**

```bash
npm run lint && npx tsc --noEmit
```

- [ ] **Step 3: Maestro suite**

```bash
npm run ios &
npm run e2e:applicant-full
```

- [ ] **Step 4: Manual QA per platform**

iOS + Android simulators. Walk: Welcome → Apply Now → apply-info → apply-requirements → sign-in → 6-step wizard → submit → status pending. Verify dark mode on every screen (iOS Appearance → Dark). Verify reduced-motion (Accessibility → Reduce Motion).

- [ ] **Step 5: Confirm admin app endpoint accepts homeCity**

Manually POST a draft with `homeCity: 'San Francisco'` and verify the response includes it back on next GET. If not, block the merge and open a ticket against `../waffles-admin-app`.

- [ ] **Step 6: Push + open PR**

```bash
git push -u origin feat/applicant-journey
gh pr create --base main --title "[mobile] Applicant journey: 6-step wizard, dark mode, city autocomplete" --body "..."
```

The `--base main` override is required because the remote's `origin/HEAD -> origin/develop` is stale; main is the active trunk.

PR body references:
- `docs/superpowers/specs/2026-05-18-applicant-journey-redesign-design.md`
- ADRs 0002, 0003, 0004
- The Foundation PR it builds on
- Notes that `EXPO_PUBLIC_MAPBOX_PUBLIC_TOKEN` must be set in EAS secrets
- Note confirming admin app `/api/applications/draft` accepts `homeCity`

---

## Self-review checklist

- [ ] All 6 step components created and tested
- [ ] Old `step-info.tsx` and `step-participate.tsx` removed
- [ ] Wizard advances through 6 steps; `useStepValidation` blocks Continue on invalid steps with meaningful banner
- [ ] Step 6 Review shows name + phone + city alongside other rows
- [ ] 10 Principles checkbox links to a modal showing the full text
- [ ] Header kebab menu shows Save & finish later / Sign out / Delete draft
- [ ] Status / apply-info / apply-requirements / welcome render correctly in dark mode without hardcoded hex
- [ ] OTP verify wires `autofill="one-time-code"`
- [ ] Maestro flow passes
- [ ] Detox smoke test passes the step gate scenario
- [ ] All 18 commits on the branch
