# Phase 3: Applicant + Admin Screens Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build applicant screens (5-step wizard + status) and admin screens (applications, inventory, tasks, packing lists) with admin/member view toggle.

**Architecture:** Type-first approach — define all TypeScript models, then hooks, then screens. Applicant and admin are independent route groups with separate tab navigators. The admin/member toggle is already wired in auth-store.

**Tech Stack:** Expo Router 6, TanStack Query v5, Zustand, NativeWind 4, Vitest

---

### Task 1: Applicant TypeScript Types

**Files:**
- Create: `types/application.ts`

**Step 1: Write the failing test**

Create `__tests__/types/application.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import {
  APPLICATION_STEPS,
  HOW_HEARD_OPTIONS,
  SHELTER_TYPE_OPTIONS,
  TICKET_STATUS_OPTIONS,
  BUILD_SKILLS,
  STRIKE_SKILLS,
  formatStepLabel,
} from '@/types/application';

describe('application constants', () => {
  it('has 5 steps', () => {
    expect(APPLICATION_STEPS).toHaveLength(5);
    expect(APPLICATION_STEPS).toEqual(['Info', 'Background', 'Camp', 'Participate', 'Review']);
  });

  it('has howHeard options', () => {
    expect(HOW_HEARD_OPTIONS).toContainEqual(
      expect.objectContaining({ value: 'friend' })
    );
  });

  it('has shelter type options', () => {
    expect(SHELTER_TYPE_OPTIONS).toContainEqual(
      expect.objectContaining({ value: 'shiftpod_tent' })
    );
  });

  it('has ticket status options', () => {
    expect(TICKET_STATUS_OPTIONS).toContainEqual(
      expect.objectContaining({ value: 'have_ticket' })
    );
  });

  it('has build and strike skills', () => {
    expect(BUILD_SKILLS.length).toBeGreaterThan(0);
    expect(STRIKE_SKILLS.length).toBeGreaterThan(0);
  });

  it('formatStepLabel returns "Step N of 5"', () => {
    expect(formatStepLabel(1)).toBe('Step 1 of 5');
    expect(formatStepLabel(5)).toBe('Step 5 of 5');
  });
});
```

**Step 2: Run test to verify it fails**

Run: `cd apps/wafflecamp-mobile && npx vitest run __tests__/types/application.test.ts`
Expected: FAIL — module not found

**Step 3: Write the implementation**

Create `types/application.ts`:

```typescript
export const APPLICATION_STEPS = ['Info', 'Background', 'Camp', 'Participate', 'Review'] as const;

export type ApplicationStep = (typeof APPLICATION_STEPS)[number];

export interface LabeledOption {
  value: string;
  label: string;
}

export const HOW_HEARD_OPTIONS: LabeledOption[] = [
  { value: 'friend', label: 'Friend or camp member' },
  { value: 'social_media', label: 'Social media' },
  { value: 'burning_man_forums', label: 'Burning Man forums' },
  { value: 'other_event', label: 'Another event' },
  { value: 'other', label: 'Other' },
];

export const SHELTER_TYPE_OPTIONS: LabeledOption[] = [
  { value: 'joining_rv', label: 'Joining an RV' },
  { value: 'bringing_rv', label: 'Bringing my own RV' },
  { value: 'shiftpod_tent', label: 'Shiftpod / tent' },
  { value: 'car_truck', label: 'Car / truck' },
];

export const TICKET_STATUS_OPTIONS: LabeledOption[] = [
  { value: 'have_ticket', label: 'I have a ticket' },
  { value: 'looking', label: 'Still looking' },
];

export const BUILD_SKILLS = [
  'Carpentry', 'Electrical', 'Plumbing', 'Painting', 'Welding', 'Cooking',
  'Heavy Lifting', 'Driving', 'Organization', 'First Aid', 'Sound/DJ', 'Lighting',
];

export const STRIKE_SKILLS = [
  'Packing', 'Heavy Lifting', 'Driving', 'Cleaning', 'Sorting',
  'Loading Trucks', 'Trash/MOOP', 'Organization', 'Inventory',
];

export function formatStepLabel(step: number): string {
  return `Step ${step} of ${APPLICATION_STEPS.length}`;
}

export interface ApplicationData {
  id: string;
  status?: string;
  draftStep?: number;
  submittedAt?: string;
  year: number;

  // Step 2 — Background
  howHeard?: string;
  burningManBefore?: string;

  // Step 3 — Camp
  shelterType?: string;
  shelterMates?: string;
  ticketStatus?: string;

  // Step 4 — Participation
  buildAvailable?: boolean;
  buildArrival?: string;
  buildSkills?: string;
  strikeAvailable?: boolean;
  strikeDeparture?: string;
  strikeHelp?: string;

  // Step 5 — Review
  aboutYourself?: string;
  agreesToPrinciples?: boolean;

  // Admin-managed
  interviewScheduledAt?: string;
  interviewedAt?: string;
  decision?: string;
  rejectionReason?: string;
}

export interface ApplicationDraftRequest {
  draftStep: number;
  howHeard?: string;
  burningManBefore?: string;
  shelterType?: string;
  shelterMates?: string;
  ticketStatus?: string;
  buildAvailable?: boolean;
  buildArrival?: string;
  buildSkills?: string;
  strikeAvailable?: boolean;
  strikeDeparture?: string;
  strikeHelp?: string;
  aboutYourself?: string;
  agreesToPrinciples?: boolean;
}

export interface ApplicationSubmitRequest extends ApplicationDraftRequest {
  aboutYourself: string;
  agreesToPrinciples: true;
}
```

**Step 4: Run test to verify it passes**

Run: `cd apps/wafflecamp-mobile && npx vitest run __tests__/types/application.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add types/application.ts __tests__/types/application.test.ts
git commit -m "feat: add applicant TypeScript types and constants"
```

---

### Task 2: Admin TypeScript Types

**Files:**
- Create: `types/admin.ts`

**Step 1: Write the failing test**

Create `__tests__/types/admin.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import {
  ADMIN_ACTION_TYPES,
  INVENTORY_CATEGORIES,
  INVENTORY_LOCATIONS,
  INVENTORY_CONDITIONS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  PACKING_PRIORITIES,
  PACKING_STATUSES,
  conditionColor,
  priorityColor,
} from '@/types/admin';

describe('admin constants', () => {
  it('has all admin action types', () => {
    expect(ADMIN_ACTION_TYPES).toContain('approve');
    expect(ADMIN_ACTION_TYPES).toContain('reject');
    expect(ADMIN_ACTION_TYPES).toContain('waitlist');
    expect(ADMIN_ACTION_TYPES).toContain('send_interview_invite');
    expect(ADMIN_ACTION_TYPES).toContain('mark_interviewed');
    expect(ADMIN_ACTION_TYPES).toContain('add_note');
  });

  it('has inventory categories', () => {
    expect(INVENTORY_CATEGORIES.length).toBeGreaterThan(0);
    expect(INVENTORY_CATEGORIES).toContainEqual(
      expect.objectContaining({ value: 'kitchen' })
    );
  });

  it('conditionColor returns correct colors', () => {
    expect(conditionColor('functional')).toBe('green');
    expect(conditionColor('needs_repair')).toBe('orange');
    expect(conditionColor('broken')).toBe('red');
    expect(conditionColor('unknown')).toBe('gray');
  });

  it('priorityColor returns correct colors', () => {
    expect(priorityColor('urgent')).toBe('red');
    expect(priorityColor('high')).toBe('orange');
    expect(priorityColor('medium')).toBe('yellow');
    expect(priorityColor('low')).toBe('gray');
  });
});
```

**Step 2: Run test to verify it fails**

Run: `cd apps/wafflecamp-mobile && npx vitest run __tests__/types/admin.test.ts`
Expected: FAIL

**Step 3: Write the implementation**

Create `types/admin.ts`:

```typescript
import type { LabeledOption } from './application';

// ─── Admin Application Types ───────────────────────────

export const ADMIN_ACTION_TYPES = [
  'approve', 'reject', 'waitlist',
  'send_interview_invite', 'mark_interviewed', 'add_note',
] as const;

export type AdminActionType = (typeof ADMIN_ACTION_TYPES)[number];

export interface ApplicantInfo {
  id?: string;
  name?: string;
  email?: string;
  profilePhotoUrl?: string;
}

export interface ReferrerInfo {
  id: string;
  name?: string;
}

export interface AdminApplicationSummary {
  id: string;
  status?: string;
  submittedAt?: string;
  year: number;
  isVirginBurner: boolean;
  shelterType?: string;
  ticketStatus?: string;
  buildAvailable?: boolean;
  strikeAvailable?: boolean;
  interviewScheduledAt?: string;
  interviewedAt?: string;
  hasInterviewer: boolean;
  applicant: ApplicantInfo;
  referredBy?: ReferrerInfo;
}

export interface AdminApplicationsResponse {
  applications: AdminApplicationSummary[];
  total: number;
  hasMore: boolean;
}

export interface InterviewNote {
  note: string;
  by: string;
  at: string;
}

export interface RedFlag {
  flag: string;
  loggedBy: string;
  loggedAt: string;
}

export interface InterviewerInfo {
  id: string;
  name?: string;
}

export interface AdminApplicationDetail {
  id: string;
  status?: string;
  submittedAt?: string;
  year: number;
  applicant: ApplicantInfo & { phone?: string };
  howHeard?: string;
  burningManBefore?: boolean;
  shelterType?: string;
  shelterMates?: string;
  ticketStatus?: string;
  buildAvailable?: boolean;
  buildArrival?: string;
  buildSkills?: string;
  strikeAvailable?: boolean;
  strikeDeparture?: string;
  strikeHelp?: string;
  aboutYourself?: string;
  agreesToPrinciples?: boolean;
  interviewScheduledAt?: string;
  interviewedAt?: string;
  interviewer?: InterviewerInfo;
  interviewerNotes?: InterviewNote[];
  redFlags?: RedFlag[];
  decision?: string;
  rejectionReason?: string;
  decisionMadeAt?: string;
  referredBy?: ReferrerInfo;
}

export interface AdminActionRequest {
  action: AdminActionType;
  reason?: string;
  note?: string;
}

// ─── Inventory ─────────────────────────────────────────

export const INVENTORY_CATEGORIES: LabeledOption[] = [
  { value: 'infrastructure', label: 'Infrastructure' },
  { value: 'kitchen', label: 'Kitchen' },
  { value: 'power', label: 'Power' },
  { value: 'water', label: 'Water' },
  { value: 'swag', label: 'Swag' },
  { value: 'tools', label: 'Tools' },
  { value: 'safety', label: 'Safety' },
  { value: 'decor', label: 'Decor' },
  { value: 'other', label: 'Other' },
];

export const INVENTORY_LOCATIONS: LabeledOption[] = [
  { value: 'container_b1', label: 'Container B1' },
  { value: 'container_b2', label: 'Container B2' },
  { value: 'container_b3', label: 'Container B3' },
  { value: 'chilly', label: 'Chilly' },
  { value: 'storage_unit', label: 'Storage Unit' },
  { value: 'personal', label: 'Personal' },
  { value: 'onsite', label: 'On-site' },
  { value: 'offsite', label: 'Off-site' },
  { value: 'unknown', label: 'Unknown' },
];

export const INVENTORY_CONDITIONS: LabeledOption[] = [
  { value: 'functional', label: 'Functional' },
  { value: 'needs_repair', label: 'Needs Repair' },
  { value: 'inaccurate', label: 'Inaccurate' },
  { value: 'broken', label: 'Broken' },
];

export function conditionColor(condition: string): string {
  switch (condition) {
    case 'functional': return 'green';
    case 'needs_repair': return 'orange';
    case 'inaccurate': return 'yellow';
    case 'broken': return 'red';
    default: return 'gray';
  }
}

export interface AdminInventoryItem {
  id: string;
  name?: string;
  category?: string;
  location?: string;
  quantityOnHand?: number;
  quantityNeeded?: number;
  conditionStatus?: string;
  packingPriority?: number;
  loadLast?: boolean;
  usageCategory?: string;
  unitCost?: number;
  purchaseUrl?: string;
  needToPurchase?: boolean;
  lastAuditedAt?: string;
  lastAuditedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminInventoryResponse {
  items: AdminInventoryItem[];
  total: number;
  hasMore: boolean;
}

// ─── Tasks ─────────────────────────────────────────────

export const TASK_STATUSES: LabeledOption[] = [
  { value: 'todo', label: 'To Do' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

export const TASK_PRIORITIES: LabeledOption[] = [
  { value: 'urgent', label: 'Urgent' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
];

export function priorityColor(priority: string): string {
  switch (priority) {
    case 'urgent': return 'red';
    case 'high': return 'orange';
    case 'medium': return 'yellow';
    default: return 'gray';
  }
}

export interface AdminTask {
  id: string;
  title?: string;
  description?: string;
  status?: string;
  category?: string;
  team?: string;
  priority?: string;
  phase?: string;
  assigneeId?: string;
  dueDate?: string;
  estimatedHours?: number;
  isSafetyCritical?: boolean;
  minPeopleRequired?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminTasksResponse {
  tasks: AdminTask[];
  total: number;
  hasMore: boolean;
}

// ─── Packing Lists ─────────────────────────────────────

export const PACKING_PRIORITIES: LabeledOption[] = [
  { value: 'must', label: 'Must Have' },
  { value: 'nice', label: 'Nice to Have' },
  { value: 'optional', label: 'Optional' },
  { value: 'na', label: 'N/A' },
];

export const PACKING_STATUSES: LabeledOption[] = [
  { value: 'review', label: 'Review' },
  { value: 'camp_has', label: 'Camp Has' },
  { value: 'have', label: 'Have' },
  { value: 'need', label: 'Need' },
  { value: 'packed', label: 'Packed' },
];

export interface PackingCategory {
  id: string;
  name: string;
  sortOrder: number;
}

export interface PackingItem {
  id: string;
  categoryId: string;
  name: string;
  priority: string;
  cost?: string;
  buyLocation?: string;
  notes?: string;
  sortOrder: number;
  status: string;
  isCustom: boolean;
}

export interface PackingListResponse {
  categories: PackingCategory[];
  items: PackingItem[];
}
```

**Step 4: Run test to verify it passes**

Run: `cd apps/wafflecamp-mobile && npx vitest run __tests__/types/admin.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add types/admin.ts __tests__/types/admin.test.ts
git commit -m "feat: add admin TypeScript types and constants"
```

---

### Task 3: New UI Components — WaffleChip, WaffleProgress, WaffleDialog

These components are needed by Phase 3 screens (StepProgress for wizard, chips for filters/tags, dialog for admin actions).

**Files:**
- Create: `components/ui/waffle-chip.tsx`
- Create: `components/ui/waffle-progress.tsx`
- Create: `components/ui/waffle-dialog.tsx`

**Step 1: Write the failing tests**

Create `__tests__/components/ui/waffle-chip.test.tsx`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { WaffleChip, WaffleStatusBadge, WaffleFilterChip } from '@/components/ui/waffle-chip';

describe('WaffleChip', () => {
  it('renders label', () => {
    const { getByText } = render(<WaffleChip label="Build Week" />);
    expect(getByText('Build Week')).toBeTruthy();
  });
});

describe('WaffleStatusBadge', () => {
  it('renders status text', () => {
    const { getByText } = render(<WaffleStatusBadge status="pending" />);
    expect(getByText('Pending')).toBeTruthy();
  });

  it('renders approved status', () => {
    const { getByText } = render(<WaffleStatusBadge status="approved" />);
    expect(getByText('Approved')).toBeTruthy();
  });
});

describe('WaffleFilterChip', () => {
  it('calls onPress when tapped', () => {
    const onPress = vi.fn();
    const { getByText } = render(
      <WaffleFilterChip label="Pending" selected={false} onPress={onPress} />
    );
    fireEvent.click(getByText('Pending'));
    expect(onPress).toHaveBeenCalledOnce();
  });

  it('renders with selected style', () => {
    const { getByText } = render(
      <WaffleFilterChip label="Pending" selected onPress={() => {}} />
    );
    expect(getByText('Pending')).toBeTruthy();
  });
});
```

Create `__tests__/components/ui/waffle-progress.test.tsx`:

```typescript
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { WaffleProgressBar, WaffleStepProgress } from '@/components/ui/waffle-progress';

describe('WaffleProgressBar', () => {
  it('renders with progress value', () => {
    const { getByTestId } = render(
      <WaffleProgressBar progress={0.5} testID="progress" />
    );
    expect(getByTestId('progress')).toBeTruthy();
  });
});

describe('WaffleStepProgress', () => {
  it('renders step labels', () => {
    const { getByText } = render(
      <WaffleStepProgress steps={['One', 'Two', 'Three']} currentStep={1} />
    );
    expect(getByText('One')).toBeTruthy();
    expect(getByText('Two')).toBeTruthy();
    expect(getByText('Three')).toBeTruthy();
  });

  it('highlights current step', () => {
    const { getByText } = render(
      <WaffleStepProgress steps={['A', 'B']} currentStep={0} />
    );
    expect(getByText('A')).toBeTruthy();
  });
});
```

Create `__tests__/components/ui/waffle-dialog.test.tsx`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { WaffleDialog } from '@/components/ui/waffle-dialog';

describe('WaffleDialog', () => {
  it('renders title and message', () => {
    const { getByText } = render(
      <WaffleDialog
        visible
        title="Confirm Action"
        message="Are you sure?"
        onConfirm={() => {}}
        onCancel={() => {}}
      />
    );
    expect(getByText('Confirm Action')).toBeTruthy();
    expect(getByText('Are you sure?')).toBeTruthy();
  });

  it('calls onConfirm when confirm button tapped', () => {
    const onConfirm = vi.fn();
    const { getByText } = render(
      <WaffleDialog
        visible
        title="Approve"
        message="Approve this applicant?"
        onConfirm={onConfirm}
        onCancel={() => {}}
      />
    );
    fireEvent.click(getByText('Confirm'));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('calls onCancel when cancel button tapped', () => {
    const onCancel = vi.fn();
    const { getByText } = render(
      <WaffleDialog
        visible
        title="Delete"
        message="Delete this?"
        onConfirm={() => {}}
        onCancel={onCancel}
      />
    );
    fireEvent.click(getByText('Cancel'));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('uses custom button labels', () => {
    const { getByText } = render(
      <WaffleDialog
        visible
        title="Reject"
        message="Reject?"
        confirmLabel="Reject"
        cancelLabel="Go Back"
        onConfirm={() => {}}
        onCancel={() => {}}
      />
    );
    expect(getByText('Reject')).toBeTruthy();
    expect(getByText('Go Back')).toBeTruthy();
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `cd apps/wafflecamp-mobile && npx vitest run __tests__/components/ui/waffle-chip.test.tsx __tests__/components/ui/waffle-progress.test.tsx __tests__/components/ui/waffle-dialog.test.tsx`
Expected: FAIL

**Step 3: Write the implementations**

Implement `components/ui/waffle-chip.tsx`, `components/ui/waffle-progress.tsx`, and `components/ui/waffle-dialog.tsx` following the same patterns as the existing WaffleButton and WaffleCard components. Key points:

- **WaffleChip**: Simple View+Text with rounded-full, bg-gray-100. Exports `WaffleChip`, `WaffleStatusBadge` (color-coded by status), `WaffleFilterChip` (Pressable with selected state).
- **WaffleProgress**: `WaffleProgressBar` with outer View + inner View at width %, `WaffleStepProgress` with numbered circles + step labels.
- **WaffleDialog**: Modal with title, message, confirm + cancel buttons. Uses `visible` prop. Custom button labels via `confirmLabel`/`cancelLabel`.

Status badge colors should follow:
- pending → orange, invite_sent → blue, interview_scheduled → blue, interviewed → purple, approved → green, rejected → red, waitlisted → yellow, draft → gray

**Step 4: Run tests to verify they pass**

Run: `cd apps/wafflecamp-mobile && npx vitest run __tests__/components/ui/waffle-chip.test.tsx __tests__/components/ui/waffle-progress.test.tsx __tests__/components/ui/waffle-dialog.test.tsx`
Expected: PASS

**Step 5: Commit**

```bash
git add components/ui/waffle-chip.tsx components/ui/waffle-progress.tsx components/ui/waffle-dialog.tsx __tests__/components/ui/waffle-chip.test.tsx __tests__/components/ui/waffle-progress.test.tsx __tests__/components/ui/waffle-dialog.test.tsx
git commit -m "feat: add WaffleChip, WaffleProgress, WaffleDialog components"
```

---

### Task 4: Applicant Hooks

**Files:**
- Create: `hooks/use-application.ts`

**Step 1: Write the failing test**

Create `__tests__/hooks/use-application.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
}));

import { api } from '@/lib/api';
import { applicationQueryOptions } from '@/hooks/use-application';

describe('applicationQueryOptions', () => {
  it('has correct query key', () => {
    expect(applicationQueryOptions.queryKey).toEqual(['application']);
  });

  it('queryFn calls the application API', async () => {
    const mockData = { id: '1', status: 'draft', year: 2026 };
    vi.mocked(api.get).mockResolvedValueOnce(mockData);
    const result = await applicationQueryOptions.queryFn!({
      queryKey: ['application'], signal: new AbortController().signal, meta: undefined,
    } as any);
    expect(api.get).toHaveBeenCalledWith('/api/member/application');
    expect(result).toEqual(mockData);
  });
});
```

**Step 2: Run test to verify it fails**

Run: `cd apps/wafflecamp-mobile && npx vitest run __tests__/hooks/use-application.test.ts`
Expected: FAIL

**Step 3: Write the implementation**

Create `hooks/use-application.ts` with:
- `applicationQueryOptions` — `GET /api/member/application` → `ApplicationData`
- `useApplication()` — `useQuery(applicationQueryOptions)`
- `useSaveDraft()` — `useMutation` calling `api.put('/api/member/application', draft)` → invalidates `['application']`
- `useSubmitApplication()` — `useMutation` calling `api.post('/api/member/application', data)` → invalidates `['application']`

Follow the exact same pattern as `hooks/use-profile.ts`.

**Step 4: Run test to verify it passes**

Expected: PASS

**Step 5: Commit**

```bash
git add hooks/use-application.ts __tests__/hooks/use-application.test.ts
git commit -m "feat: add applicant hooks (application query + mutations)"
```

---

### Task 5: Admin Hooks

**Files:**
- Create: `hooks/use-admin-applications.ts`
- Create: `hooks/use-admin-inventory.ts`
- Create: `hooks/use-admin-tasks.ts`
- Create: `hooks/use-admin-packing.ts`

**Step 1: Write the failing test**

Create `__tests__/hooks/use-admin-hooks.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
}));

import { api } from '@/lib/api';
import { adminApplicationsQueryOptions } from '@/hooks/use-admin-applications';
import { adminInventoryQueryOptions } from '@/hooks/use-admin-inventory';
import { adminTasksQueryOptions } from '@/hooks/use-admin-tasks';
import { adminPackingQueryOptions } from '@/hooks/use-admin-packing';

describe('adminApplicationsQueryOptions', () => {
  it('has correct query key', () => {
    const options = adminApplicationsQueryOptions();
    expect(options.queryKey[0]).toBe('admin-applications');
  });

  it('passes filters to query key', () => {
    const options = adminApplicationsQueryOptions({ status: 'pending', year: 2026 });
    expect(options.queryKey).toEqual(['admin-applications', { status: 'pending', year: 2026 }]);
  });

  it('queryFn calls the admin API', async () => {
    const mockData = { applications: [], total: 0, hasMore: false };
    vi.mocked(api.get).mockResolvedValueOnce(mockData);
    const options = adminApplicationsQueryOptions({ status: 'pending' });
    const result = await options.queryFn!({
      queryKey: options.queryKey, signal: new AbortController().signal, meta: undefined,
    } as any);
    expect(api.get).toHaveBeenCalledWith(expect.stringContaining('/api/admin/applications'));
    expect(result).toEqual(mockData);
  });
});

describe('adminInventoryQueryOptions', () => {
  it('has correct query key prefix', () => {
    expect(adminInventoryQueryOptions().queryKey[0]).toBe('admin-inventory');
  });
});

describe('adminTasksQueryOptions', () => {
  it('has correct query key prefix', () => {
    expect(adminTasksQueryOptions().queryKey[0]).toBe('admin-tasks');
  });
});

describe('adminPackingQueryOptions', () => {
  it('has correct query key prefix', () => {
    expect(adminPackingQueryOptions.queryKey[0]).toBe('admin-packing');
  });
});
```

**Step 2: Run test to verify it fails**

Expected: FAIL

**Step 3: Write the implementations**

Create all four hook files. Each follows the TanStack Query pattern:

- **`use-admin-applications.ts`**: `adminApplicationsQueryOptions(filters?)` with `GET /api/admin/applications?status=&year=&limit=20&offset=`, `adminApplicationDetailQueryOptions(id)` with `GET /api/admin/applications/${id}`, `useAdminApplicationAction()` mutation with `POST /api/admin/applications/${id}/action`.
- **`use-admin-inventory.ts`**: `adminInventoryQueryOptions(filters?)` with `GET /api/admin/inventory?category=&location=&condition=`.
- **`use-admin-tasks.ts`**: `adminTasksQueryOptions(filters?)` with `GET /api/admin/tasks?status=&category=`, `useUpdateTaskStatus()` mutation.
- **`use-admin-packing.ts`**: `adminPackingQueryOptions` with `GET /api/admin/packing`.

**Step 4: Run test to verify it passes**

Expected: PASS

**Step 5: Commit**

```bash
git add hooks/use-admin-*.ts __tests__/hooks/use-admin-hooks.test.ts
git commit -m "feat: add admin hooks (applications, inventory, tasks, packing)"
```

---

### Task 6: Application Wizard Screen (5-Step)

**Files:**
- Create: `app/(applicant)/application/_layout.tsx`
- Create: `app/(applicant)/application/index.tsx`
- Modify: `app/(applicant)/_layout.tsx` — Add application route

**Step 1: Write the implementation**

The wizard is a single screen with internal step state (not separate routes), because draft saving tracks `draftStep` and the wizard needs to navigate between steps freely.

**`app/(applicant)/application/_layout.tsx`**: Stack layout with `headerShown: false`.

**`app/(applicant)/application/index.tsx`**: The wizard screen with:

```
State: currentStep (0-4), formData (ApplicationDraftRequest)
Layout:
  - WaffleStepProgress at top (steps = APPLICATION_STEPS, currentStep)
  - ScrollView with step content based on currentStep:
    - Step 0 (Info): firstName, lastName, phone fields (from profile, shown for confirmation)
    - Step 1 (Background): howHeard picker, burningManBefore radio
    - Step 2 (Camp): shelterType picker, shelterMates text, ticketStatus picker
    - Step 3 (Participate): buildAvailable toggle, buildArrival date, buildSkills multi-select, strikeAvailable toggle, strikeDeparture date, strikeHelp multi-select
    - Step 4 (Review): Read-only summary of all answers, aboutYourself textarea (min 50 chars), agreesToPrinciples checkbox
  - Bottom bar: "Back" (if step > 0) + "Save & Continue" / "Submit" (step 4)
  - "Save & Continue" calls useSaveDraft() with current formData + draftStep
  - "Submit" calls useSubmitApplication() and navigates to status screen
```

On mount, call `useApplication()` to load existing draft data and set `currentStep` to `draftStep ?? 0`.

**`app/(applicant)/_layout.tsx`**: Update to include `application` route in the Stack.

**Step 2: Run tests**

Run: `cd apps/wafflecamp-mobile && npx vitest run`
Expected: All existing tests still pass

**Step 3: Commit**

```bash
git add app/(applicant)/
git commit -m "feat: implement 5-step application wizard with draft saving"
```

---

### Task 7: Application Status Screen

**Files:**
- Modify: `app/(applicant)/status.tsx` — Replace placeholder with real implementation

**Step 1: Write the implementation**

Replace the Phase 3 placeholder with the real status screen:

```
Uses: useApplication() hook
Layout:
  - Centered card showing current status:
    - Status icon (SF Symbol name for each status)
    - Status title (e.g., "Application Under Review")
    - Status subtitle/description
    - Contextual info based on status:
      - draft: "Continue Application" button → navigates to wizard
      - pending: "What happens next?" info card, submission date
      - invite_sent: "Check your email" message, "respond within 48 hours"
      - interview_scheduled: Interview date/time, preparation tips
      - interviewed: "We'll notify you" message
      - approved: "Welcome to WaffleCamp!" celebration
      - rejected: Rejection reason (if provided), encouragement
      - waitlisted: "Keep contact info up to date" message
```

**Step 2: Run tests**

Run: `cd apps/wafflecamp-mobile && npx vitest run`
Expected: All tests pass

**Step 3: Commit**

```bash
git add app/(applicant)/status.tsx
git commit -m "feat: implement application status screen with all status states"
```

---

### Task 8: Admin Applications List Screen

**Files:**
- Modify: `app/(admin)/(tabs)/applications.tsx` — Replace placeholder
- Create: `app/(admin)/application/[id].tsx` — Detail screen
- Modify: `app/(admin)/_layout.tsx` — Add application detail route

**Step 1: Write the implementation**

**`app/(admin)/(tabs)/applications.tsx`**:
```
Uses: useAdminApplications(filters) hook
State: statusFilter, yearFilter
Layout:
  - Header with "Applications" title + "Member View" toggle button (calls toggleAdminView)
  - Filter row: WaffleFilterChip for each status (pending, invite_sent, interview_scheduled, interviewed, approved, rejected, waitlisted), year picker
  - FlatList of ApplicationRow items:
    - Each row: Avatar, applicant name, email, WaffleStatusBadge, tags (Virgin Burner, Build, Strike, Referrer), submission date
    - onPress → router.push(`/application/${id}`)
  - Loading/empty/error states
  - Pagination: onEndReached loads next page
```

**`app/(admin)/application/[id].tsx`**:
```
Uses: useAdminApplicationDetail(id), useAdminApplicationAction()
Layout:
  - ScrollView with sections:
    1. Applicant header: avatar, name, email, phone
    2. Status card with WaffleStatusBadge
    3. Application info: how heard, experience, shelter, ticket
    4. Participation: build/strike availability, dates, skills
    5. About section: "why join" text
    6. Interview section: notes list, interviewer info (if applicable)
    7. Red flags section (if any)
    8. Action buttons at bottom:
       - Approve (green), Reject (red), Waitlist (yellow)
       - Send Interview Invite, Mark Interviewed, Add Note
       - Each action shows WaffleDialog for confirmation
       - Reject shows text input for reason, Add Note shows text input
```

**`app/(admin)/_layout.tsx`**: Add `application/[id]` route to Stack.

**Step 2: Run tests**

Expected: All tests pass

**Step 3: Commit**

```bash
git add app/(admin)/
git commit -m "feat: implement admin applications list and detail screens"
```

---

### Task 9: Admin Inventory Screen

**Files:**
- Create: `app/(admin)/(tabs)/inventory.tsx`
- Modify: `app/(admin)/(tabs)/_layout.tsx` — Add inventory tab

**Step 1: Write the implementation**

**`app/(admin)/(tabs)/inventory.tsx`**:
```
Uses: useAdminInventory(filters) hook
State: categoryFilter, locationFilter, conditionFilter
Layout:
  - Header with "Inventory" title
  - Filter row: WaffleFilterChip for categories, locations, conditions
  - FlatList of inventory items:
    - Each row: item name, category badge, location, quantity (onHand/needed), condition indicator (colored dot)
    - Optional: needToPurchase flag shown as tag
  - Loading/empty/error states
  - Pagination
```

**`app/(admin)/(tabs)/_layout.tsx`**: Add inventory tab with `archivebox.fill` icon.

**Step 2: Run tests**

Expected: All tests pass

**Step 3: Commit**

```bash
git add app/(admin)/(tabs)/inventory.tsx app/(admin)/(tabs)/_layout.tsx
git commit -m "feat: implement admin inventory screen with filters"
```

---

### Task 10: Admin Tasks Screen

**Files:**
- Create: `app/(admin)/(tabs)/tasks.tsx`
- Modify: `app/(admin)/(tabs)/_layout.tsx` — Add tasks tab

**Step 1: Write the implementation**

**`app/(admin)/(tabs)/tasks.tsx`**:
```
Uses: useAdminTasks(filters), useUpdateTaskStatus() hooks
State: statusFilter, categoryFilter
Layout:
  - Header with "Tasks" title
  - Filter row: WaffleFilterChip for statuses (todo, in_progress, completed, cancelled)
  - FlatList of task items:
    - Each row: title, description preview, priority indicator (colored dot/label), phase badge, due date
    - Safety-critical tasks marked with warning icon
    - Status can be updated via picker or button (todo → in_progress → completed)
  - Loading/empty/error states
```

**`app/(admin)/(tabs)/_layout.tsx`**: Add tasks tab with `checklist` icon.

**Step 2: Run tests**

Expected: All tests pass

**Step 3: Commit**

```bash
git add app/(admin)/(tabs)/tasks.tsx app/(admin)/(tabs)/_layout.tsx
git commit -m "feat: implement admin tasks screen with status updates"
```

---

### Task 11: Admin Packing Lists Screen

**Files:**
- Create: `app/(admin)/(tabs)/packing.tsx`
- Modify: `app/(admin)/(tabs)/_layout.tsx` — Add packing tab

**Step 1: Write the implementation**

**`app/(admin)/(tabs)/packing.tsx`**:
```
Uses: useAdminPacking() hook
Layout:
  - Header with "Packing Lists" title
  - SectionList grouped by PackingCategory (sorted by sortOrder):
    - Section header: category name
    - Each row: item name, priority badge (must=red, nice=orange, optional=blue, na=gray), status indicator (review/camp_has/have/need/packed), cost, notes
  - Loading/empty/error states
```

**`app/(admin)/(tabs)/_layout.tsx`**: Add packing tab with `list.bullet.clipboard` icon.

**Step 2: Run tests**

Expected: All tests pass

**Step 3: Commit**

```bash
git add app/(admin)/(tabs)/packing.tsx app/(admin)/(tabs)/_layout.tsx
git commit -m "feat: implement admin packing lists screen"
```

---

### Task 12: Admin/Member View Toggle Polish

**Files:**
- Modify: `app/(admin)/(tabs)/applications.tsx` — Ensure toggle button is in header
- Verify: `stores/auth-store.ts` — `toggleAdminView` already exists
- Verify: `app/_layout.tsx` — Root layout should redirect based on `activeView`

**Step 1: Verify the toggle works**

The root `_layout.tsx` should already check `activeView` from auth store and render the appropriate route group. Verify:
- When admin user has `activeView === 'admin'` → shows `(admin)` routes
- When admin user has `activeView === 'member'` → shows `(member)` routes
- Toggle button in admin header calls `toggleAdminView()`
- A "Return to Admin" banner should appear in member view when admin is toggled

If the root layout doesn't handle this yet, add the logic. The banner component should be a simple view at the top of the member layout when `role === 'admin' && activeView === 'member'`.

**Step 2: Run tests**

Expected: All tests pass

**Step 3: Commit**

```bash
git add app/
git commit -m "feat: polish admin/member view toggle with return banner"
```

---

### Task 13: Test Suite + Coverage

**Files:**
- Extend all test files to cover new types, hooks, and components
- Update `vitest.config.ts` coverage excludes for new type-only files

**Step 1: Write comprehensive tests**

Add tests for:
1. `types/application.ts` — Already written in Task 1
2. `types/admin.ts` — Already written in Task 2
3. All new UI components — Already written in Task 3
4. All new hooks — queryOptions tests (Task 4-5)
5. Hook wrappers with renderHook + QueryClientProvider for new hooks
6. Mutation onSuccess callbacks (invalidateQueries)

**Step 2: Update coverage config**

Add to `vitest.config.ts` exclude list:
```typescript
'types/application.ts',  // if type-only (but has functions, so keep)
'types/admin.ts',        // if type-only (but has functions, so keep)
```

Actually these files have utility functions (`formatStepLabel`, `conditionColor`, `priorityColor`) so they should stay in coverage.

**Step 3: Run full coverage**

Run: `cd apps/wafflecamp-mobile && npx vitest run --coverage`
Target: 100% statements, branches, functions, lines

**Step 4: Fix any coverage gaps**

Add tests for uncovered branches.

**Step 5: Commit**

```bash
git add __tests__/ vitest.config.ts
git commit -m "test: achieve 100% coverage for Phase 3 types, hooks, and components"
```

---

### Task 14: Final Integration Verification

**Step 1: Verify all routes compile**

Run: `cd apps/wafflecamp-mobile && npx expo export --platform web --dump-sourcemap 2>&1 | head -20`

Or at minimum verify TypeScript compiles:
Run: `cd apps/wafflecamp-mobile && npx tsc --noEmit`

**Step 2: Run full test suite**

Run: `cd apps/wafflecamp-mobile && npx vitest run --coverage`
Expected: All tests pass, 100% coverage

**Step 3: Commit any final fixes**

```bash
git add -A
git commit -m "chore: Phase 3 integration verification and final fixes"
```
