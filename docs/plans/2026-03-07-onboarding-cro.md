# Onboarding CRO Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Improve camp onboarding by adding a step indicator + invite leadership step to the wizard, and a getting-started checklist to the portal admin dashboard.

**Architecture:** Three independent features: (1) step indicator component for the wizard, (2) replace confirm step with invite-leadership step, (3) onboarding checklist on portal admin dashboard. The checklist reads existing tables to determine completion — no new DB tables needed. The `organizations` table gets an `onboardingDismissed` boolean column.

**Tech Stack:** Next.js App Router, Clerk Backend API (org invitations), Drizzle ORM, DaisyUI + Tailwind, Vitest

---

## Task 1: Add Step Indicator to Onboarding Wizard

**Files:**
- Create: `src/app/(platform)/orgs/new/step-indicator.tsx`
- Create: `src/app/(platform)/orgs/new/step-indicator.test.tsx`
- Modify: `src/app/(platform)/orgs/new/page.tsx`

**Step 1: Write the test for StepIndicator**

```tsx
// src/app/(platform)/orgs/new/step-indicator.test.tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StepIndicator } from "./step-indicator";

const STEPS = ["Choose Type", "Name Your Camp", "Invite Team"];

describe("StepIndicator", () => {
  it("renders all step labels", () => {
    render(<StepIndicator steps={STEPS} currentStep={1} />);
    for (const label of STEPS) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it("marks the current step as active", () => {
    render(<StepIndicator steps={STEPS} currentStep={2} />);
    const step2 = screen.getByText("Name Your Camp").closest("[data-step]");
    expect(step2).toHaveAttribute("data-active", "true");
  });

  it("marks previous steps as completed", () => {
    render(<StepIndicator steps={STEPS} currentStep={2} />);
    const step1 = screen.getByText("Choose Type").closest("[data-step]");
    expect(step1).toHaveAttribute("data-completed", "true");
  });

  it("marks future steps as inactive", () => {
    render(<StepIndicator steps={STEPS} currentStep={1} />);
    const step3 = screen.getByText("Invite Team").closest("[data-step]");
    expect(step3).toHaveAttribute("data-active", "false");
    expect(step3).toHaveAttribute("data-completed", "false");
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/app/(platform)/orgs/new/step-indicator.test.tsx`
Expected: FAIL — module not found

**Step 3: Write the StepIndicator component**

```tsx
// src/app/(platform)/orgs/new/step-indicator.tsx
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

interface StepIndicatorProps {
  steps: readonly string[];
  currentStep: number; // 1-indexed
}

export function StepIndicator({ steps, currentStep }: StepIndicatorProps) {
  return (
    <div className="mb-8 flex items-center justify-center gap-2">
      {steps.map((label, i) => {
        const stepNum = i + 1;
        const isActive = stepNum === currentStep;
        const isCompleted = stepNum < currentStep;

        return (
          <div
            key={label}
            data-step={stepNum}
            data-active={String(isActive)}
            data-completed={String(isCompleted)}
            className="flex items-center gap-2"
          >
            <div
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold",
                isActive && "bg-primary text-primary-content",
                isCompleted && "bg-success text-success-content",
                !isActive && !isCompleted && "bg-base-300 text-base-content/40",
              )}
            >
              {isCompleted ? <Check className="h-4 w-4" /> : stepNum}
            </div>
            <span
              className={cn(
                "hidden text-sm sm:inline",
                isActive && "font-semibold text-base-content",
                isCompleted && "text-base-content/70",
                !isActive && !isCompleted && "text-base-content/40",
              )}
            >
              {label}
            </span>
            {i < steps.length - 1 && <div className="mx-2 hidden h-px w-8 bg-base-300 sm:block" />}
          </div>
        );
      })}
    </div>
  );
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/app/(platform)/orgs/new/step-indicator.test.tsx`
Expected: PASS (4 tests)

**Step 5: Integrate into page.tsx**

Add `import { StepIndicator } from "./step-indicator";` at the top of `page.tsx`.

Add step labels constant:
```tsx
const STEP_LABELS = ["Choose Type", "Name Your Camp", "Invite Team"] as const;
```

Add `<StepIndicator steps={STEP_LABELS} currentStep={step} />` as the first child inside each step's wrapper `<div>`, before the `<h1>`.

**Step 6: Run lint and tests**

Run: `npx biome check src/app/(platform)/orgs/new/ && pnpm test -- src/app/(platform)/orgs/new/`
Expected: PASS

**Step 7: Commit**

```
feat(onboarding): add step indicator to camp creation wizard
```

---

## Task 2: Replace Confirm Step with Invite Leadership Step

**Files:**
- Modify: `src/app/(platform)/orgs/new/page.tsx`
- Modify: `src/app/(platform)/orgs/new/actions.ts`

**Step 1: Update createOrg action to accept team invites**

In `src/app/(platform)/orgs/new/actions.ts`, update the schema to accept optional invites and send Clerk org invitations after creation:

```ts
// Add to schema:
const inviteSchema = z.object({
  email: z.string().email(),
  role: z.enum(["admin", "super_admin"]),
});

// Add optional invites parameter to createOrg:
export async function createOrg(
  formData: FormData,
): Promise<{ success: true; slug: string } | { success: false; error: unknown }> {
  // ... existing auth + validation ...

  // Parse invites from formData (JSON-encoded array)
  const invitesRaw = formData.get("invites");
  const invites: { email: string; role: string }[] = [];
  if (invitesRaw && typeof invitesRaw === "string") {
    try {
      const parsed = JSON.parse(invitesRaw);
      if (Array.isArray(parsed)) {
        for (const invite of parsed) {
          const result = inviteSchema.safeParse(invite);
          if (result.success) invites.push(result.data);
        }
      }
    } catch {
      // Ignore malformed invites — camp still gets created
    }
  }

  // ... existing Clerk org + DB insert + seedOrgAbilities ...

  // Send Clerk org invitations (best-effort, don't fail camp creation)
  for (const invite of invites) {
    try {
      await clerk.organizations.createOrganizationInvitation({
        organizationId: clerkOrg.id,
        emailAddress: invite.email,
        role: invite.role === "super_admin" ? "org:admin" : "org:member",
      });
    } catch {
      // Invitation failures are non-fatal
    }
  }

  return { success: true, slug };
}
```

Note: Clerk org roles map differently from app roles. Use `org:admin` for super_admin and `org:member` for admin. The app role is set when the invited user accepts and their profile is created.

**Step 2: Replace step 3 in page.tsx**

Remove the existing step 3 (confirm) and replace with invite leadership UI:

```tsx
// Add state for invites (near other useState calls):
const [invites, setInvites] = useState<{ email: string; role: "admin" | "super_admin" }[]>([]);
const [inviteEmail, setInviteEmail] = useState("");
const [inviteRole, setInviteRole] = useState<"admin" | "super_admin">("admin");

// Add handler:
const addInvite = () => {
  if (!inviteEmail || invites.some((i) => i.email === inviteEmail)) return;
  setInvites([...invites, { email: inviteEmail, role: inviteRole }]);
  setInviteEmail("");
};

const removeInvite = (email: string) => {
  setInvites(invites.filter((i) => i.email !== email));
};
```

Update `handleSubmit` to include invites in FormData:
```tsx
if (invites.length > 0) {
  fd.set("invites", JSON.stringify(invites));
}
```

Step 3 UI (replaces existing step 3):
```tsx
// Step 3: Invite leadership
return (
  <div className="mx-auto max-w-lg">
    <StepIndicator steps={STEP_LABELS} currentStep={3} />
    <h1 className="mb-2 font-bold text-3xl">Invite your leadership team</h1>
    <p className="mb-6 text-base-content/60">
      Add co-leads and admins. They'll receive an email invitation to join{" "}
      <strong>{name}</strong>. You can always add more later.
    </p>

    {/* Add invite form */}
    <div className="mb-4 flex gap-2">
      <input
        type="email"
        className="input input-bordered flex-1"
        placeholder="lead@example.com"
        value={inviteEmail}
        onChange={(e) => setInviteEmail(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addInvite())}
      />
      <select
        className="select select-bordered"
        value={inviteRole}
        onChange={(e) => setInviteRole(e.target.value as "admin" | "super_admin")}
      >
        <option value="admin">Admin</option>
        <option value="super_admin">Super Admin</option>
      </select>
      <button
        type="button"
        className="btn btn-outline cursor-pointer"
        onClick={addInvite}
        disabled={!inviteEmail}
      >
        Add
      </button>
    </div>

    {/* Invite list */}
    {invites.length > 0 && (
      <div className="mb-6 space-y-2">
        {invites.map((invite) => (
          <div key={invite.email} className="flex items-center justify-between rounded-lg bg-base-200 px-3 py-2">
            <div>
              <span className="text-sm">{invite.email}</span>
              <span className="badge badge-ghost badge-sm ml-2">{invite.role === "super_admin" ? "Super Admin" : "Admin"}</span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-xs cursor-pointer"
              onClick={() => removeInvite(invite.email)}
            >
              Remove
            </button>
          </div>
        ))}
      </div>
    )}

    {/* Summary */}
    <div className="card mb-6 bg-base-200 p-4">
      <p className="text-sm"><strong>Camp:</strong> {name}</p>
      <p className="text-sm"><strong>Portal:</strong> {slug}.{BASE_DOMAIN}</p>
      <p className="text-sm"><strong>Type:</strong> {PRESETS.find((p) => p.id === preset)?.label}</p>
      {invites.length > 0 && <p className="text-sm"><strong>Invites:</strong> {invites.length} people</p>}
    </div>

    {error && <p className="mb-4 text-error">{error}</p>}
    <div className="flex gap-2">
      <button type="button" className="btn btn-ghost cursor-pointer" onClick={() => setStep(2)}>
        ← Back
      </button>
      <button type="button" className="btn btn-primary cursor-pointer" disabled={loading} onClick={handleSubmit}>
        {loading ? <span className="loading loading-spinner" /> : "Create my camp →"}
      </button>
      {invites.length === 0 && (
        <button type="button" className="btn btn-ghost cursor-pointer text-base-content/60" disabled={loading} onClick={handleSubmit}>
          Skip for now
        </button>
      )}
    </div>
  </div>
);
```

**Step 3: Run lint and tests**

Run: `npx biome check src/app/(platform)/orgs/new/ && pnpm test -- src/app/(platform)/orgs/new/`
Expected: PASS

**Step 4: Commit**

```
feat(onboarding): replace confirm step with invite leadership team
```

---

## Task 3: Add onboardingDismissed Column to Organizations

**Files:**
- Modify: `src/lib/drizzle/schema/schema.ts`

**Step 1: Add column to organizations table**

In `src/lib/drizzle/schema/schema.ts`, add to the `organizations` table columns:

```ts
onboardingDismissed: boolean("onboarding_dismissed").default(false),
```

Place it after `ownerClerkUserId`.

**Step 2: Push schema change**

Run: `pnpm drizzle-kit push`
Expected: Adds `onboarding_dismissed` column to `organizations` table

**Step 3: Commit**

```
feat(schema): add onboardingDismissed column to organizations
```

---

## Task 4: Create Onboarding Progress Utility

**Files:**
- Create: `src/lib/onboarding/progress.ts`
- Create: `src/lib/onboarding/progress.test.ts`

**Step 1: Write the test**

```ts
// src/lib/onboarding/progress.test.ts
import { describe, expect, it, vi } from "vitest";

import { getOnboardingItems } from "./progress";

// Mock drizzle
const mockDb = {
  select: vi.fn().mockReturnThis(),
  from: vi.fn().mockReturnThis(),
  where: vi.fn().mockResolvedValue([]),
};

vi.mock("@/lib/drizzle", () => ({ db: mockDb }));

describe("getOnboardingItems", () => {
  it("returns items filtered by preset for theme_camp", () => {
    const items = getOnboardingItems("theme_camp");
    const ids = items.map((i) => i.id);
    expect(ids).toContain("invite_team");
    expect(ids).toContain("setup_fees");
    expect(ids).toContain("connect_givebutter");
    expect(ids).toContain("create_shifts");
    expect(ids).toContain("add_document");
    expect(ids).toContain("open_applications");
    expect(ids).toContain("connect_google");
  });

  it("excludes shift items for membership preset", () => {
    const items = getOnboardingItems("membership");
    const ids = items.map((i) => i.id);
    expect(ids).not.toContain("create_shifts");
    expect(ids).toContain("setup_fees");
  });

  it("excludes fee items for operations preset", () => {
    const items = getOnboardingItems("operations");
    const ids = items.map((i) => i.id);
    expect(ids).not.toContain("setup_fees");
    expect(ids).not.toContain("connect_givebutter");
    expect(ids).toContain("create_shifts");
  });

  it("excludes document and shift items for lite preset", () => {
    const items = getOnboardingItems("lite");
    const ids = items.map((i) => i.id);
    expect(ids).not.toContain("create_shifts");
    expect(ids).not.toContain("add_document");
    expect(ids).toContain("setup_fees");
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/lib/onboarding/progress.test.ts`
Expected: FAIL — module not found

**Step 3: Write the implementation**

```ts
// src/lib/onboarding/progress.ts
import { and, eq, sql } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import {
  documents,
  feeTiers,
  givebutterWidgets,
  organizations,
  profiles,
  shiftTypes,
} from "@/lib/drizzle/schema/schema";

export interface OnboardingItem {
  id: string;
  label: string;
  description: string;
  href: string;
  completed: boolean;
}

interface OnboardingItemDef {
  id: string;
  label: string;
  description: string;
  href: string;
  /** Presets where this item is excluded */
  excludePresets: string[];
}

const ONBOARDING_ITEMS: OnboardingItemDef[] = [
  {
    id: "invite_team",
    label: "Invite your leadership team",
    description: "Add at least one other admin to help manage camp",
    href: "/admin/members",
    excludePresets: [],
  },
  {
    id: "setup_fees",
    label: "Set up fee tiers & dues",
    description: "Configure pricing for your members",
    href: "/admin/settings/fees",
    excludePresets: ["operations"],
  },
  {
    id: "connect_givebutter",
    label: "Connect Givebutter",
    description: "Add your Givebutter widget IDs to collect payments",
    href: "/admin/settings/givebutter-widgets",
    excludePresets: ["operations"],
  },
  {
    id: "create_shifts",
    label: "Create shift types",
    description: "Define the kinds of shifts your camp needs",
    href: "/admin/shifts",
    excludePresets: ["membership", "lite"],
  },
  {
    id: "add_document",
    label: "Add a required document",
    description: "Set up waivers or agreements members must sign",
    href: "/admin/documents",
    excludePresets: ["operations", "lite"],
  },
  {
    id: "open_applications",
    label: "Open applications",
    description: "Start accepting new member applications",
    href: "/admin/applications",
    excludePresets: ["membership", "operations", "lite"],
  },
  {
    id: "connect_google",
    label: "Connect Google Calendar",
    description: "Link Google Calendar for vibe check scheduling",
    href: "/admin/settings/integrations",
    excludePresets: [],
  },
];

/** Returns the checklist item definitions filtered by preset. Does NOT check completion. */
export function getOnboardingItems(preset: string): Omit<OnboardingItem, "completed">[] {
  return ONBOARDING_ITEMS.filter((item) => !item.excludePresets.includes(preset)).map(
    ({ excludePresets: _, ...item }) => item,
  );
}

/** Returns the full onboarding progress for an org, including completion status. */
export async function getOnboardingProgress(
  orgId: string,
): Promise<{ items: OnboardingItem[]; allComplete: boolean; dismissed: boolean }> {
  const year = new Date().getFullYear();

  // Fetch org for preset and dismissed flag
  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, orgId),
    columns: { preset: true, onboardingDismissed: true },
  });

  if (!org) return { items: [], allComplete: true, dismissed: true };
  if (org.onboardingDismissed) return { items: [], allComplete: false, dismissed: true };

  const preset = org.preset ?? "other";
  const itemDefs = getOnboardingItems(preset);

  // Run completion checks in parallel
  const [adminCount, feeCount, givebutterCount, shiftTypeCount, docCount] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)` })
      .from(profiles)
      .where(and(eq(profiles.orgId, orgId), sql`role IN ('admin', 'super_admin')`))
      .then((rows) => Number(rows[0]?.count ?? 0)),
    db
      .select({ count: sql<number>`count(*)` })
      .from(feeTiers)
      .where(eq(feeTiers.orgId, orgId))
      .then((rows) => Number(rows[0]?.count ?? 0)),
    db
      .select({ count: sql<number>`count(*)` })
      .from(givebutterWidgets)
      .where(and(eq(givebutterWidgets.orgId, orgId), eq(givebutterWidgets.year, year)))
      .then((rows) => Number(rows[0]?.count ?? 0)),
    db
      .select({ count: sql<number>`count(*)` })
      .from(shiftTypes)
      .where(eq(shiftTypes.orgId, orgId))
      .then((rows) => Number(rows[0]?.count ?? 0)),
    db
      .select({ count: sql<number>`count(*)` })
      .from(documents)
      .where(and(eq(documents.orgId, orgId), eq(documents.isActive, true)))
      .then((rows) => Number(rows[0]?.count ?? 0)),
  ]);

  const completionMap: Record<string, boolean> = {
    invite_team: adminCount >= 2,
    setup_fees: feeCount > 0,
    connect_givebutter: givebutterCount > 0,
    create_shifts: shiftTypeCount > 0,
    add_document: docCount > 0,
    open_applications: false, // TODO: check application settings when implemented
    connect_google: false, // TODO: check Google integration when org-level tracking exists
  };

  const items: OnboardingItem[] = itemDefs.map((def) => ({
    ...def,
    completed: completionMap[def.id] ?? false,
  }));

  const allComplete = items.every((item) => item.completed);

  return { items, allComplete, dismissed: false };
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/lib/onboarding/progress.test.ts`
Expected: PASS (4 tests)

**Step 5: Commit**

```
feat(onboarding): add onboarding progress utility
```

---

## Task 5: Build Onboarding Checklist Component

**Files:**
- Create: `src/components/admin/onboarding-checklist.tsx`
- Create: `src/components/admin/onboarding-checklist.test.tsx`

**Step 1: Write the test**

```tsx
// src/components/admin/onboarding-checklist.test.tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { OnboardingItem } from "@/lib/onboarding/progress";

import { OnboardingChecklist } from "./onboarding-checklist";

const mockItems: OnboardingItem[] = [
  { id: "invite_team", label: "Invite your leadership team", description: "Add admins", href: "/admin/members", completed: true },
  { id: "setup_fees", label: "Set up fee tiers", description: "Configure pricing", href: "/admin/settings/fees", completed: false },
  { id: "create_shifts", label: "Create shift types", description: "Define shifts", href: "/admin/shifts", completed: false },
];

describe("OnboardingChecklist", () => {
  it("renders progress bar with correct count", () => {
    render(<OnboardingChecklist items={mockItems} actions={{ dismiss: vi.fn() }} />);
    expect(screen.getByText("1 of 3 complete")).toBeInTheDocument();
  });

  it("renders all checklist items", () => {
    render(<OnboardingChecklist items={mockItems} actions={{ dismiss: vi.fn() }} />);
    expect(screen.getByText("Invite your leadership team")).toBeInTheDocument();
    expect(screen.getByText("Set up fee tiers")).toBeInTheDocument();
    expect(screen.getByText("Create shift types")).toBeInTheDocument();
  });

  it("shows completed items with checkmark styling", () => {
    render(<OnboardingChecklist items={mockItems} actions={{ dismiss: vi.fn() }} />);
    const completedItem = screen.getByText("Invite your leadership team").closest("a");
    expect(completedItem).toHaveAttribute("data-completed", "true");
  });

  it("renders dismiss button", () => {
    render(<OnboardingChecklist items={mockItems} actions={{ dismiss: vi.fn() }} />);
    expect(screen.getByText("I'll set up later")).toBeInTheDocument();
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test -- src/components/admin/onboarding-checklist.test.tsx`
Expected: FAIL — module not found

**Step 3: Write the component**

```tsx
// src/components/admin/onboarding-checklist.tsx
"use client";

import Link from "next/link";

import { Check, Circle } from "lucide-react";

import type { OnboardingItem } from "@/lib/onboarding/progress";

interface OnboardingChecklistActions {
  dismiss: () => Promise<void>;
}

interface OnboardingChecklistProps {
  items: OnboardingItem[];
  actions: OnboardingChecklistActions;
}

export function OnboardingChecklist({ items, actions }: OnboardingChecklistProps) {
  const completedCount = items.filter((i) => i.completed).length;
  const totalCount = items.length;
  const progress = totalCount > 0 ? (completedCount / totalCount) * 100 : 0;

  return (
    <div className="card border border-primary/20 bg-base-100 shadow-sm">
      <div className="card-body">
        <div className="flex items-center justify-between">
          <h2 className="card-title text-lg">Getting Started</h2>
          <span className="text-base-content/60 text-sm">{completedCount} of {totalCount} complete</span>
        </div>

        {/* Progress bar */}
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-base-300">
          <div
            className="h-full rounded-full bg-primary transition-all duration-500"
            style={{ width: `${progress}%` }}
          />
        </div>

        {/* Items */}
        <div className="mt-4 space-y-1">
          {items.map((item) => (
            <Link
              key={item.id}
              href={item.href}
              data-completed={String(item.completed)}
              className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-base-200"
            >
              {item.completed ? (
                <Check className="h-5 w-5 shrink-0 text-success" />
              ) : (
                <Circle className="h-5 w-5 shrink-0 text-base-content/30" />
              )}
              <div className="flex-1">
                <p className={item.completed ? "text-base-content/50 text-sm line-through" : "text-sm font-medium"}>
                  {item.label}
                </p>
                {!item.completed && <p className="text-base-content/50 text-xs">{item.description}</p>}
              </div>
            </Link>
          ))}
        </div>

        {/* Dismiss */}
        <div className="mt-2 text-center">
          <form action={actions.dismiss}>
            <button type="submit" className="btn btn-ghost btn-sm cursor-pointer text-base-content/40">
              I'll set up later
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test -- src/components/admin/onboarding-checklist.test.tsx`
Expected: PASS (4 tests)

**Step 5: Commit**

```
feat(onboarding): add onboarding checklist component
```

---

## Task 6: Integrate Checklist into Admin Dashboard

**Files:**
- Create: `src/app/(portal)/admin/dashboard/onboarding-actions.ts`
- Modify: `src/app/(portal)/admin/dashboard/page.tsx`

**Step 1: Create dismiss action**

```ts
// src/app/(portal)/admin/dashboard/onboarding-actions.ts
"use server";

import { eq } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { organizations } from "@/lib/drizzle/schema/schema";

export async function dismissOnboarding(): Promise<void> {
  const { orgId } = await requireOrgContext();
  await db
    .update(organizations)
    .set({ onboardingDismissed: true })
    .where(eq(organizations.id, orgId));
}
```

**Step 2: Integrate into admin dashboard page**

At the top of `src/app/(portal)/admin/dashboard/page.tsx`, add imports:

```ts
import { OnboardingChecklist } from "@/components/admin/onboarding-checklist";
import { getOnboardingProgress } from "@/lib/onboarding/progress";
import { dismissOnboarding } from "./onboarding-actions";
```

After the `const { orgId } = await requireOrgContext();` line, add:

```ts
const onboarding = await getOnboardingProgress(orgId);
```

In the JSX, add the checklist right after the `<h1>` and before `<AdminStats>`:

```tsx
{!onboarding.dismissed && !onboarding.allComplete && (
  <OnboardingChecklist
    items={onboarding.items}
    actions={{ dismiss: dismissOnboarding }}
  />
)}

{onboarding.allComplete && !onboarding.dismissed && (
  <div className="alert alert-success">
    <Check className="h-5 w-5" />
    <span>You're all set! Your camp is fully configured.</span>
  </div>
)}
```

Add `Check` to the lucide-react import if not already present.

**Step 3: Run lint and build**

Run: `npx biome check src/app/(portal)/admin/dashboard/ src/components/admin/onboarding-checklist.tsx src/lib/onboarding/ && pnpm run build`
Expected: PASS

**Step 4: Commit**

```
feat(onboarding): integrate checklist into admin dashboard
```

---

## Task 7: Final Verification

**Step 1: Run all tests**

Run: `pnpm test`
Expected: All tests pass

**Step 2: Run full lint**

Run: `npx biome check src/app/(platform)/orgs/new/ src/lib/onboarding/ src/components/admin/onboarding-checklist.tsx src/app/(portal)/admin/dashboard/`
Expected: No errors

**Step 3: Run build**

Run: `pnpm run build`
Expected: Build succeeds

**Step 4: Commit any final fixes, then push**

---

## Summary of Changes

| File | Change |
|------|--------|
| `src/app/(platform)/orgs/new/step-indicator.tsx` | New: step indicator component |
| `src/app/(platform)/orgs/new/step-indicator.test.tsx` | New: tests for step indicator |
| `src/app/(platform)/orgs/new/page.tsx` | Modified: add step indicator, replace confirm with invite leadership |
| `src/app/(platform)/orgs/new/actions.ts` | Modified: accept and process team invites |
| `src/lib/drizzle/schema/schema.ts` | Modified: add `onboardingDismissed` column |
| `src/lib/onboarding/progress.ts` | New: onboarding progress utility |
| `src/lib/onboarding/progress.test.ts` | New: tests for onboarding progress |
| `src/components/admin/onboarding-checklist.tsx` | New: checklist component |
| `src/components/admin/onboarding-checklist.test.tsx` | New: tests for checklist |
| `src/app/(portal)/admin/dashboard/onboarding-actions.ts` | New: dismiss action |
| `src/app/(portal)/admin/dashboard/page.tsx` | Modified: show checklist |
