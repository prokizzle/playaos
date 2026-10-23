# Member Onboarding Wizard Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Extend the existing member portal onboarding gate sequence with a password setup step (first) and a shelter wizard step (last), including an RV dues-payer model, magic-link shelter confirmations, and a Camp List listing stub.

**Architecture:** The existing `src/app/(portal)/member/layout.tsx` already gates portal access sequentially (attendance → docs → profile). This plan adds `password` as the new first gate and `shelter` as the new last gate, rendered the same way — as full-screen gate components replacing `children` until each step is answered. No new routes or wizard layouts are required. The shelter wizard is a single client component with internal step state.

**Tech Stack:** Next.js 14 App Router, Supabase (server + client), React (server components + client gates), Vitest, Playwright, DaisyUI, Tailwind, Biome

---

## Reading Before You Start

- **Member layout (gate host):** `src/app/(portal)/member/layout.tsx` — understand the existing gate sequence; this plan adds gates at the top and bottom of that sequence.
- **Existing onboarding components:** `src/app/(portal)/member/onboarding/` — `attendance-gate.tsx`, `document-signing-gate.tsx`, `profile-gate.tsx`, `actions.ts`. Follow the same patterns.
- **Shelter actions:** `src/app/(portal)/member/shelter/actions.ts` — reuse `createShelter`, `joinShelter` inside the wizard.
- **Gates lib:** `src/lib/gates/` — the RV fees gate query is in `bulk.ts:102`; you will update it in Task 1.
- **Contracts:** `src/lib/contracts/shelters.ts` — `isRvType()` helper, `assertRvFieldsIfRequired()`.
- **CLAUDE.md patterns:** server actions use `withErrorHandling()` + `Result<T>` + `requireAuth()`; cache invalidation via `invalidate.*` from `@/lib/cache`; never call `revalidatePath` directly.

---

## Task 1: DB Migration — Password Done Flag, Shelter Wizard Done Flag, RV Dues Payer

**Files:**
- Create: `supabase/migrations/00199_onboarding_wizard.sql`
- Run after: `pnpm db:types` then `pnpm db:pull` (apply post-pull fixes from CLAUDE.md)

**Step 1: Write the migration**

```sql
-- 1. Track whether the member has completed the password gate
--    (true = either set a password or explicitly skipped)
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS onboarding_password_done boolean NOT NULL DEFAULT false;

-- 2. Track whether the member has completed the shelter wizard
--    (true = any path chosen, including undecided)
ALTER TABLE member_camp_years
  ADD COLUMN IF NOT EXISTS shelter_wizard_done boolean NOT NULL DEFAULT false;

-- 3. Allow an RV/trailer shelter to designate a specific dues payer
--    who may differ from the shelter owner (creator).
--    NULL means the shelter owner is the dues payer (default behaviour).
ALTER TABLE shelters
  ADD COLUMN IF NOT EXISTS rv_dues_payer_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;
```

**Step 2: Apply the migration locally**

```bash
supabase db reset --local
# or, to apply without resetting:
supabase migration up --local
```

Expected: no errors.

**Step 3: Regen types**

```bash
pnpm db:types
pnpm db:pull
```

Apply post-pull fixes from CLAUDE.md (replace `unknown("search_vector")`, fix `.default(')`, keep auth stub).

**Step 4: Update the RV fees gate query**

Open `src/lib/gates/bulk.ts`. The current query checks `is_owner = true` AND `shelter_type IN ('rv', 'trailer')` to decide whether a member owes RV fees. Update it to also match when `rv_dues_payer_user_id = user_id`:

Find the block around line 102 that looks like:
```sql
AND s.shelter_type IN ('rv', 'trailer')
```

The full condition should become:
```sql
AND s.shelter_type IN ('rv', 'trailer')
AND (
  sa.is_owner = true
  OR s.rv_dues_payer_user_id = p.id
)
```

This ensures that a non-owner who is designated as RV dues payer is also gated for RV fees.

**Step 5: Run unit tests**

```bash
pnpm test -- gates
```

Expected: existing gate tests pass (you may need to update any test fixtures that create RV shelters).

**Step 6: Commit**

```bash
git add supabase/migrations/00199_onboarding_wizard.sql src/lib/drizzle/ src/lib/db/ src/lib/gates/bulk.ts
git commit -m "feat(db): add onboarding_password_done, shelter_wizard_done, rv_dues_payer_user_id"
```

---

## Task 2: Password Gate Component + Action + Layout Wire-up

**Files:**
- Create: `src/app/(portal)/member/onboarding/password-gate.tsx`
- Modify: `src/app/(portal)/member/onboarding/actions.ts`
- Modify: `src/app/(portal)/member/layout.tsx`

### Step 1: Add server actions

In `src/app/(portal)/member/onboarding/actions.ts`, add two new exports after the existing ones:

```typescript
/** Set a password for the authenticated user and mark the password gate done. */
export async function setPasswordAndMarkDone(password: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;

      const { error: profileError } = await supabase
        .from("profiles")
        .update({ onboarding_password_done: true } as never)
        .eq("id", user.id);
      if (profileError) throw profileError;

      invalidate.memberProfile();
    },
    { action: "setPasswordAndMarkDone" },
  );
}

/** Skip the password gate without setting a password. Marks the gate done. */
export async function skipPasswordGate() {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase
        .from("profiles")
        .update({ onboarding_password_done: true } as never)
        .eq("id", user.id);
      if (error) throw error;

      invalidate.memberProfile();
    },
    { action: "skipPasswordGate" },
  );
}
```

### Step 2: Write the failing test

In `src/app/(portal)/member/onboarding/actions.test.ts`, add:

```typescript
describe("setPasswordAndMarkDone", () => {
  it("calls updateUser with the password and marks onboarding_password_done", async () => {
    // mock requireAuth, supabase.auth.updateUser, supabase.from().update()
    // assert updateUser called with { password: "newpass123" }
    // assert profiles.update called with { onboarding_password_done: true }
  });
});

describe("skipPasswordGate", () => {
  it("marks onboarding_password_done without calling updateUser", async () => {
    // assert updateUser NOT called
    // assert profiles.update called with { onboarding_password_done: true }
  });
});
```

**Step 3: Run the test to confirm it fails**

```bash
pnpm test -- onboarding/actions
```

Expected: FAIL (new tests not yet passing).

**Step 4: Create the password gate component**

Create `src/app/(portal)/member/onboarding/password-gate.tsx`:

```tsx
"use client";

import { type FormEvent, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import type { Result } from "@/lib/errors/result";

export interface PasswordGateActions {
  setPasswordAndMarkDone: (password: string) => Promise<Result<void>>;
  skipPasswordGate: () => Promise<Result<void>>;
}

export function PasswordGate({ actions }: { actions: PasswordGateActions }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setError(null);
    setIsSubmitting(true);
    const result = await actions.setPasswordAndMarkDone(password);
    if (result.success) {
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong.");
      setIsSubmitting(false);
    }
  }

  async function handleSkip() {
    setIsSubmitting(true);
    const result = await actions.skipPasswordGate();
    if (result.success) {
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong.");
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <div className="mb-4 flex justify-center">
            <KeyRound className="h-16 w-16 text-primary" />
          </div>
          <h1 className="font-bold text-2xl">Set a Password</h1>
          <p className="mt-2 text-base-content/60">
            You signed in with a magic link. Set a password so you can sign in anytime — no link needed.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="password">New Password</label>
            <input
              id="password"
              type="password"
              required
              minLength={8}
              className="input input-bordered w-full"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </fieldset>

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="confirm">Confirm Password</label>
            <input
              id="confirm"
              type="password"
              required
              minLength={8}
              className="input input-bordered w-full"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </fieldset>

          {error && <div className="alert alert-error text-sm"><span>{error}</span></div>}

          <button type="submit" disabled={isSubmitting} className="btn btn-primary w-full">
            {isSubmitting ? <span className="loading loading-spinner" /> : "Set Password & Continue"}
          </button>
        </form>

        <div className="text-center">
          <button
            type="button"
            onClick={handleSkip}
            disabled={isSubmitting}
            className="btn btn-ghost btn-sm text-base-content/40"
          >
            Skip for now — I'll use magic links
          </button>
        </div>
      </div>
    </div>
  );
}
```

**Step 5: Wire the password gate into the member layout**

In `src/app/(portal)/member/layout.tsx`:

1. Add `onboarding_password_done` to the profiles select string.
2. Import `PasswordGate` and the two new actions.
3. Add the gate check. Insert **before** `needsAttendanceConfirmation`:

```typescript
import { setPasswordAndMarkDone, skipPasswordGate, ... } from "./onboarding/actions";
import { PasswordGate } from "./onboarding/password-gate";

// After fetching profileData:
const needsPasswordSetup =
  profile?.role !== "applicant" &&
  !(profile as { onboarding_password_done?: boolean } | null)?.onboarding_password_done;

// In the gate chain (add as first condition):
if (needsPasswordSetup) {
  mainContent = <PasswordGate actions={{ setPasswordAndMarkDone, skipPasswordGate }} />;
} else if (needsAttendanceConfirmation) {
  // ... existing
```

**Step 6: Run tests**

```bash
pnpm test -- onboarding/actions
```

Expected: PASS.

**Step 7: Commit**

```bash
git add src/app/\(portal\)/member/onboarding/ src/app/\(portal\)/member/layout.tsx
git commit -m "feat(onboarding): add password setup gate as first step"
```

---

## Task 3: Shelter Wizard — Gate Check + Skeleton Component

**Files:**
- Create: `src/app/(portal)/member/onboarding/shelter-wizard.tsx`
- Modify: `src/app/(portal)/member/layout.tsx`

This task wires the shelter gate into the layout and renders a skeleton wizard that just shows the four path options. Paths are implemented in Tasks 4–6.

**Step 1: Add shelter wizard done flag to layout data fetch**

In `src/app/(portal)/member/layout.tsx`, extend the `member_camp_years` select to include `shelter_wizard_done`. Also add a query for the member's confirmed shelter assignment for the current year:

```typescript
const [{ data: profileData }, { data: campYearData }, { data: shelterAssignment }] = await Promise.all([
  supabase.from("profiles").select("..., onboarding_password_done").eq("id", user.id).single(),
  supabase
    .from("member_camp_years")
    .select("transport_mode, attendance_response, shelter_wizard_done")
    .eq("user_id", user.id)
    .eq("year", currentYear)
    .maybeSingle(),
  supabase
    .from("shelter_assignments")
    .select("id")
    .eq("user_id", user.id)
    .eq("status", "confirmed")
    .maybeSingle(),
]);

const hasShelterAssignment = !!shelterAssignment;
const needsShelterWizard =
  !needsAttendanceConfirmation &&
  !hasUnsignedDocs &&
  !hasIncompleteProfile &&
  profile?.role !== "applicant" &&
  !(campYear as { shelter_wizard_done?: boolean } | null)?.shelter_wizard_done &&
  !hasShelterAssignment;
```

Add `ShelterWizard` to the gate chain at the end:

```typescript
} else if (needsShelterWizard) {
  mainContent = <ShelterWizard actions={shelterWizardActions} />;
} else {
  mainContent = children;
}
```

**Step 2: Create the shelter wizard skeleton**

Create `src/app/(portal)/member/onboarding/shelter-wizard.tsx`:

```tsx
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Home, Truck, Users, HelpCircle } from "lucide-react";
import type { Result } from "@/lib/errors/result";

type ShelterPath = "tent" | "rv" | "join" | "undecided";

export interface ShelterWizardActions {
  markShelterWizardDone: () => Promise<Result<void>>;
  // createShelter and joinShelter are added in Tasks 4–5
}

export function ShelterWizard({ actions }: { actions: ShelterWizardActions }) {
  const router = useRouter();
  const [path, setPath] = useState<ShelterPath | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleUndecided() {
    setIsSubmitting(true);
    const result = await actions.markShelterWizardDone();
    if (result.success) {
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong.");
      setIsSubmitting(false);
    }
  }

  // Path selection screen
  if (!path) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-8">
        <div className="w-full max-w-lg space-y-6">
          <div className="text-center">
            <h1 className="font-bold text-2xl">Your Shelter</h1>
            <p className="mt-2 text-base-content/60">
              Tell us about your sleeping situation at camp.
            </p>
          </div>

          <div className="grid gap-3">
            <button
              type="button"
              className="btn btn-outline btn-lg justify-start gap-4 text-left"
              onClick={() => setPath("tent")}
            >
              <Home className="h-6 w-6 shrink-0 text-primary" />
              <div>
                <div className="font-semibold">I'm bringing my own tent or shelter</div>
                <div className="text-base-content/50 text-sm font-normal">Tent, shiftpod, van, or similar</div>
              </div>
            </button>

            <button
              type="button"
              className="btn btn-outline btn-lg justify-start gap-4 text-left"
              onClick={() => setPath("rv")}
            >
              <Truck className="h-6 w-6 shrink-0 text-warning" />
              <div>
                <div className="font-semibold">I'm bringing an RV or trailer</div>
                <div className="text-base-content/50 text-sm font-normal">Motorhome, fifth-wheel, travel trailer, etc.</div>
              </div>
            </button>

            <button
              type="button"
              className="btn btn-outline btn-lg justify-start gap-4 text-left"
              onClick={() => setPath("join")}
            >
              <Users className="h-6 w-6 shrink-0 text-success" />
              <div>
                <div className="font-semibold">I'm sharing with another camper</div>
                <div className="text-base-content/50 text-sm font-normal">Find and request to join their shelter</div>
              </div>
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-lg justify-start gap-4 text-left"
              onClick={handleUndecided}
              disabled={isSubmitting}
            >
              <HelpCircle className="h-6 w-6 shrink-0 text-base-content/40" />
              <div>
                <div className="font-semibold text-base-content/60">I haven't decided yet</div>
                <div className="text-base-content/40 text-sm font-normal">You can set this up later from your profile</div>
              </div>
            </button>
          </div>

          {error && <div className="alert alert-error text-sm"><span>{error}</span></div>}
        </div>
      </div>
    );
  }

  // Path sub-forms are rendered here in Tasks 4–6
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <p className="text-base-content/40">Selected: {path} — implementation coming in next tasks</p>
      <button type="button" className="btn btn-ghost" onClick={() => setPath(null)}>Back</button>
    </div>
  );
}
```

**Step 3: Add `markShelterWizardDone` action**

In `src/app/(portal)/member/onboarding/actions.ts`:

```typescript
export async function markShelterWizardDone() {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();
      const currentYear = new Date().getFullYear();

      const { error } = await supabase
        .from("member_camp_years")
        .upsert(
          { user_id: user.id, year: currentYear, shelter_wizard_done: true } as never,
          { onConflict: "user_id,year" },
        );
      if (error) throw error;

      invalidate.memberProfile();
    },
    { action: "markShelterWizardDone" },
  );
}
```

**Step 4: Run tests**

```bash
pnpm test -- onboarding
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/app/\(portal\)/member/onboarding/ src/app/\(portal\)/member/layout.tsx
git commit -m "feat(onboarding): add shelter wizard gate skeleton with path selection"
```

---

## Task 4: Shelter Wizard — Tent / Personal Shelter Path

**Files:**
- Modify: `src/app/(portal)/member/onboarding/shelter-wizard.tsx`
- Modify: `src/app/(portal)/member/onboarding/actions.ts`

The tent path collects: shelter name, type (tent, shiftpod, van, other), max occupants, and optionally adds camp members. It calls the existing `createShelter` action from `src/app/(portal)/member/shelter/actions.ts`.

**Step 1: Read the existing shelter actions**

Read `src/app/(portal)/member/shelter/actions.ts` to understand the `createShelter` signature and what fields it requires. The wizard will call it directly — no duplication.

**Step 2: Add a `createShelterAndMarkWizardDone` action**

In `src/app/(portal)/member/onboarding/actions.ts`:

```typescript
import { createShelter } from "../shelter/actions";

export async function createShelterAndMarkWizardDone(shelterData: Parameters<typeof createShelter>[0]) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();
      const currentYear = new Date().getFullYear();

      const result = await createShelter(shelterData);
      if (!result.success) throw new Error(result.error ?? "Failed to create shelter");

      const { error } = await supabase
        .from("member_camp_years")
        .upsert(
          { user_id: user.id, year: currentYear, shelter_wizard_done: true } as never,
          { onConflict: "user_id,year" },
        );
      if (error) throw error;

      invalidate.memberProfile();
    },
    { action: "createShelterAndMarkWizardDone" },
  );
}
```

**Step 3: Implement the tent path sub-form in `shelter-wizard.tsx`**

In the `ShelterWizard` component, replace the placeholder `path === "tent"` branch with a real form. Key fields:

- Shelter name (text input, required)
- Shelter type (select: tent, shiftpod, van, car, other — NOT rv/trailer, those are the RV path)
- Max occupants (number, min 1)
- "I have space available for others" checkbox (Camp List stub — Task 8)
- Submit button calls `actions.createShelterAndMarkWizardDone`
- Back button returns to path selection (`setPath(null)`)

Wire `createShelterAndMarkWizardDone` through `ShelterWizardActions` interface and the layout.

**Step 4: Run tests**

```bash
pnpm test -- onboarding shelter
```

**Step 5: Commit**

```bash
git add src/app/\(portal\)/member/onboarding/
git commit -m "feat(onboarding): implement tent/personal shelter path in wizard"
```

---

## Task 5: Shelter Wizard — RV / Trailer Path

**Files:**
- Modify: `src/app/(portal)/member/onboarding/shelter-wizard.tsx`
- Modify: `src/app/(portal)/member/onboarding/actions.ts`

The RV path has two screens:
1. **Who is paying RV dues?** — Me / Someone else
2. **RV details** — name, length, amperage, add mates

### RV Dues Payer Logic

When "Someone else is paying":
- Search field to find a camp member by name
- Their `user_id` becomes `rv_dues_payer_user_id` on the created shelter
- The current user is still the shelter creator (`owner_user_id`)
- The payer is automatically added as a confirmed shelter assignment (no confirmation needed — they have authority)

When "I'm paying":
- `rv_dues_payer_user_id = current user id` (or null, which defaults to owner)

**Step 1: Add `createRvShelterAndMarkWizardDone` action**

```typescript
interface RvShelterData {
  name: string;
  rv_length_ft: number;
  rv_amperage: 30 | 50;
  max_occupants: number;
  rv_dues_payer_user_id: string | null; // null = current user is payer
  mate_user_ids: string[];
}

export async function createRvShelterAndMarkWizardDone(data: RvShelterData) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();
      const currentYear = new Date().getFullYear();

      // 1. Create shelter (reuse existing createShelter action for rv type)
      const shelterResult = await createShelter({
        name: data.name,
        shelter_type: "rv",
        rv_length_ft: data.rv_length_ft,
        rv_amperage: data.rv_amperage,
        max_occupants: data.max_occupants,
      });
      if (!shelterResult.success) throw new Error(shelterResult.error ?? "Failed to create shelter");
      const shelterId = shelterResult.data?.id;
      if (!shelterId) throw new Error("No shelter ID returned");

      // 2. Set rv_dues_payer_user_id if different from current user
      if (data.rv_dues_payer_user_id && data.rv_dues_payer_user_id !== user.id) {
        const { error } = await supabase
          .from("shelters")
          .update({ rv_dues_payer_user_id: data.rv_dues_payer_user_id })
          .eq("id", shelterId);
        if (error) throw error;

        // Add payer as confirmed mate (they have authority, no confirmation needed)
        const { error: assignError } = await supabase.from("shelter_assignments").insert({
          shelter_id: shelterId,
          user_id: data.rv_dues_payer_user_id,
          is_owner: false,
          status: "confirmed",
        });
        if (assignError) throw assignError;
      }

      // 3. Add additional mates (confirmed, no approval needed — owner is adding them)
      for (const mateId of data.mate_user_ids) {
        if (mateId === data.rv_dues_payer_user_id) continue; // already added
        await supabase.from("shelter_assignments").insert({
          shelter_id: shelterId,
          user_id: mateId,
          is_owner: false,
          status: "confirmed",
        });
        // Mark shelter_wizard_done for each added mate
        await supabase
          .from("member_camp_years")
          .upsert(
            { user_id: mateId, year: currentYear, shelter_wizard_done: true } as never,
            { onConflict: "user_id,year" },
          );
      }

      // 4. Mark wizard done for current user
      const { error: campYearError } = await supabase
        .from("member_camp_years")
        .upsert(
          { user_id: user.id, year: currentYear, shelter_wizard_done: true } as never,
          { onConflict: "user_id,year" },
        );
      if (campYearError) throw campYearError;

      invalidate.memberProfile();
    },
    { action: "createRvShelterAndMarkWizardDone" },
  );
}
```

**Step 2: Implement the RV sub-form in `shelter-wizard.tsx`**

Two-screen flow within the `path === "rv"` branch:

**Screen 1 — Dues payer:**
```
"Who is paying the RV placement fees?"

[I am] [Someone else]

Explanation: "RV fees are paid by one person. You settle up with your crew outside the app."
```

If "Someone else": show a member search input (use `supabase.from("profiles").select("id, name").ilike("name", ...)` client-side for the autocomplete).

**Screen 2 — RV details:**
```
Shelter name (text)
RV length in feet (number)
Power: 30A / 50A (radio)
Max occupants (number)
Add RV mates (member search, multi-select — ungates them immediately)
```

Submit → `actions.createRvShelterAndMarkWizardDone`.

**Step 3: Run tests**

```bash
pnpm test -- onboarding
```

**Step 4: Commit**

```bash
git add src/app/\(portal\)/member/onboarding/
git commit -m "feat(onboarding): implement RV/trailer path with dues payer selection"
```

---

## Task 6: Shelter Wizard — Join Existing Path + Magic Confirm Email

**Files:**
- Modify: `src/app/(portal)/member/onboarding/shelter-wizard.tsx`
- Modify: `src/app/(portal)/member/onboarding/actions.ts`
- Create: `src/lib/tokens/shelter-invite.ts`
- Create: `src/app/(public)/confirm/shelter/[token]/page.tsx`
- Create: email template for shelter join request notification

### Signed Token Utility

**Step 1: Create `src/lib/tokens/shelter-invite.ts`**

```typescript
import { createHmac, timingSafeEqual } from "crypto";

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface ShelterInvitePayload {
  shelterId: string;
  requesterId: string;
  expiresAt: number;
}

function getSecret(): string {
  const secret = process.env.TOKEN_SECRET;
  if (!secret) throw new Error("TOKEN_SECRET environment variable is not set");
  return secret;
}

export function signShelterInviteToken(shelterId: string, requesterId: string): string {
  const payload: ShelterInvitePayload = {
    shelterId,
    requesterId,
    expiresAt: Date.now() + TOKEN_TTL_MS,
  };
  const b64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", getSecret()).update(b64).digest("base64url");
  return `${b64}.${sig}`;
}

export function verifyShelterInviteToken(token: string): ShelterInvitePayload | null {
  const dot = token.lastIndexOf(".");
  if (dot === -1) return null;
  const b64 = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expectedSig = createHmac("sha256", getSecret()).update(b64).digest("base64url");
  try {
    if (!timingSafeEqual(Buffer.from(sig, "base64url"), Buffer.from(expectedSig, "base64url"))) return null;
  } catch {
    return null;
  }
  const payload = JSON.parse(Buffer.from(b64, "base64url").toString()) as ShelterInvitePayload;
  if (payload.expiresAt < Date.now()) return null;
  return payload;
}
```

**Step 2: Write token tests**

Create `src/lib/tokens/shelter-invite.test.ts`:

```typescript
describe("shelter invite token", () => {
  beforeEach(() => { process.env.TOKEN_SECRET = "test-secret-value"; });

  it("round-trips a valid token", () => {
    const token = signShelterInviteToken("shelter-1", "user-1");
    const payload = verifyShelterInviteToken(token);
    expect(payload?.shelterId).toBe("shelter-1");
    expect(payload?.requesterId).toBe("user-1");
  });

  it("returns null for a tampered token", () => {
    const token = signShelterInviteToken("shelter-1", "user-1");
    const tampered = token.slice(0, -4) + "xxxx";
    expect(verifyShelterInviteToken(tampered)).toBeNull();
  });

  it("returns null for an expired token", () => {
    vi.useFakeTimers();
    const token = signShelterInviteToken("shelter-1", "user-1");
    vi.advanceTimersByTime(8 * 24 * 60 * 60 * 1000); // 8 days
    expect(verifyShelterInviteToken(token)).toBeNull();
    vi.useRealTimers();
  });
});
```

**Step 3: Run token tests**

```bash
pnpm test -- shelter-invite
```

Expected: PASS.

**Step 4: Add `requestJoinShelter` action**

In `src/app/(portal)/member/onboarding/actions.ts`:

```typescript
import { signShelterInviteToken } from "@/lib/tokens/shelter-invite";
import { sendEmail } from "@/lib/email/client";

export async function requestJoinShelter(shelterId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      // Create pending assignment
      const { error } = await supabase.from("shelter_assignments").insert({
        shelter_id: shelterId,
        user_id: user.id,
        is_owner: false,
        status: "pending",
      });
      if (error) throw error;

      // Fetch requester name and shelter owner details
      const [{ data: requesterProfile }, { data: shelter }] = await Promise.all([
        supabase.from("profiles").select("name").eq("id", user.id).single(),
        supabase
          .from("shelters")
          .select("name, owner_user_id, profiles!owner_user_id(name, email)")
          .eq("id", shelterId)
          .single(),
      ]);

      const owner = (shelter as { profiles?: { name: string; email: string } } | null)?.profiles;
      if (!owner?.email) return; // no owner email, skip notification

      // Generate magic confirm token
      const token = signShelterInviteToken(shelterId, user.id);
      const confirmUrl = `${process.env.NEXT_PUBLIC_APP_URL}/confirm/shelter/${token}`;

      await sendEmail({
        to: owner.email,
        subject: `${requesterProfile?.name ?? "Someone"} wants to join your shelter`,
        emailType: "shelter_join_request",
        memberId: owner.email, // used for logging
        react: <ShelterJoinRequestEmail
          ownerName={owner.name}
          requesterName={requesterProfile?.name ?? "A camp member"}
          shelterName={(shelter as { name: string } | null)?.name ?? "your shelter"}
          confirmUrl={confirmUrl}
        />,
      });
    },
    { action: "requestJoinShelter" },
  );
}
```

Note: `ShelterJoinRequestEmail` is a React Email template to create in `src/lib/email/templates/`. Model it after existing templates in that directory. It should display the requester's name, shelter name, and a prominent "Confirm" button linking to `confirmUrl`.

**Step 5: Create the public confirmation page**

Create `src/app/(public)/confirm/shelter/[token]/page.tsx`:

```tsx
import { notFound } from "next/navigation";
import { createServiceClient } from "@/lib/supabase/server";
import { verifyShelterInviteToken } from "@/lib/tokens/shelter-invite";

interface Props { params: Promise<{ token: string }> }

export default async function ShelterConfirmPage({ params }: Props) {
  const { token } = await params;
  const payload = verifyShelterInviteToken(token);
  if (!payload) notFound();

  const supabase = createServiceClient();

  // Fetch requester and shelter info for display
  const [{ data: requester }, { data: shelter }] = await Promise.all([
    supabase.from("profiles").select("name").eq("id", payload.requesterId).single(),
    supabase.from("shelters").select("name").eq("id", payload.shelterId).single(),
  ]);

  // Show confirm / decline UI (client form POSTing to an action)
  return (
    <div className="flex min-h-screen items-center justify-center p-8">
      <div className="w-full max-w-sm space-y-6 text-center">
        <h1 className="font-bold text-2xl">Shelter Request</h1>
        <p className="text-base-content/60">
          <strong>{requester?.name ?? "Someone"}</strong> wants to join{" "}
          <strong>{shelter?.name ?? "your shelter"}</strong>.
        </p>
        <ShelterConfirmButtons token={token} />
      </div>
    </div>
  );
}
```

Create a client component `ShelterConfirmButtons` in the same directory that calls a server action `confirmShelterRequest(token)` / `declineShelterRequest(token)`. Those actions:
- Verify the token again
- `confirm`: update `shelter_assignments` set `status = 'confirmed'`, mark `shelter_wizard_done = true` for the requester
- `decline`: delete the `shelter_assignments` row

**Step 6: Implement the join sub-form in `shelter-wizard.tsx`**

The `path === "join"` branch shows:
- A text input to search camp members' shelters by name
- Results list showing shelter name, type, owner name, current occupancy
- "Request to Join" button → calls `actions.requestJoinShelter(shelterId)`
- On success: show "Request sent! The shelter owner will receive an email to confirm." with a "Done" button that calls `actions.markShelterWizardDone()` — this marks the wizard done even though the shelter assignment is still pending.

**Step 7: Run tests**

```bash
pnpm test -- shelter tokens
```

**Step 8: Commit**

```bash
git add src/app/\(portal\)/member/onboarding/ src/lib/tokens/ "src/app/(public)/confirm/"
git commit -m "feat(onboarding): implement join path, magic confirm link, and shelter invite token"
```

---

## Task 7: Camp List Integration Stub

**Files:**
- Create: `src/lib/camp-list/client.ts`
- Modify: `src/app/(portal)/member/onboarding/shelter-wizard.tsx`
- Modify: `src/app/(portal)/member/onboarding/actions.ts`

This task adds the "I have space available" checkbox to both tent and RV paths, backed by a stub that will be wired to the real Camp List API when it's ready.

**Step 1: Create `src/lib/camp-list/client.ts`**

```typescript
export interface ShelterListingData {
  shelterType: string;
  shelterName: string;
  maxOccupants: number;
  askingPrice?: number | null; // null = free / sharing
  notes?: string;
}

export interface ShelterListingResult {
  listingId: string;
  shareUrl: string;
}

/**
 * Create a housing listing on Camp List for the given shelter.
 *
 * TODO: Replace stub with real Camp List API call once the API is available.
 * The API endpoint, auth, and request/response shape need to be documented
 * by the Camp List team.
 */
export async function createCampListShelterListing(
  _data: ShelterListingData,
): Promise<ShelterListingResult> {
  // Stub: log and return a placeholder URL
  console.warn("[Camp List] createCampListShelterListing is a stub — API not yet connected");
  return {
    listingId: "stub-listing-id",
    shareUrl: `${process.env.NEXT_PUBLIC_CAMP_LIST_URL ?? "https://camp-list.example.com"}/housing/stub`,
  };
}
```

**Step 2: Add `createShelterWithListing` variant to onboarding actions**

Extend `createShelterAndMarkWizardDone` and `createRvShelterAndMarkWizardDone` to accept an optional `listSpace: boolean` and `askingPrice?: number` parameter. When `listSpace` is true, call `createCampListShelterListing` after shelter creation and return the `shareUrl` in the result data.

**Step 3: Show the "space available" checkbox in both paths**

In the tent and RV forms, add below the main form fields:

```tsx
<label className="flex cursor-pointer items-center gap-3 rounded-lg border border-base-300 p-4">
  <input
    type="checkbox"
    className="checkbox"
    checked={listSpace}
    onChange={(e) => setListSpace(e.target.checked)}
  />
  <div>
    <div className="font-medium">I have space available for others</div>
    <div className="text-base-content/50 text-sm">Creates a Camp List housing listing you can share</div>
  </div>
</label>

{listSpace && isRv && (
  <fieldset className="fieldset">
    <label className="fieldset-legend" htmlFor="asking_price">
      Asking price (optional — leave blank if sharing freely)
    </label>
    <input
      id="asking_price"
      type="number"
      min={0}
      className="input input-bordered w-full"
      placeholder="e.g. 150"
      value={askingPrice ?? ""}
      onChange={(e) => setAskingPrice(e.target.value ? Number(e.target.value) : null)}
    />
  </fieldset>
)}
```

**Step 4: Show the Camp List link on the final summary screen**

After completing any shelter path with `listSpace = true`, store the returned `shareUrl` in component state and show a "Share Your Listing" section before `router.refresh()`.

Since `router.refresh()` navigates away, show the link before triggering the refresh:

```tsx
// After successful shelter creation with listSpace:
if (campListUrl) {
  setShareUrl(campListUrl);
  // Don't refresh yet — show the link first
  return; // render the share screen below
}
```

Add a share screen state to `ShelterWizard` that shows the URL and a "Continue to Dashboard" button that calls `router.refresh()`.

**Step 5: Commit**

```bash
git add src/lib/camp-list/ src/app/\(portal\)/member/onboarding/
git commit -m "feat(onboarding): add Camp List listing stub to tent and RV shelter paths"
```

---

## Task 8: Admin Members List — Attendance + Shelter Status Columns

**Files:**
- Modify: `src/app/(portal)/admin/members/page.tsx` (or the members table component)

Admins need visibility into who has answered the attendance and shelter wizard steps.

**Step 1: Find the members table component**

Run:
```bash
find src/app/\(portal\)/admin/members -name "*.tsx" | head -10
```

Identify which component renders the members table/list.

**Step 2: Add `attendance_response` and `shelter_wizard_done` to the data fetch**

Extend the query to include `attendance_response` from `member_camp_years` and `shelter_wizard_done`. Since this is a join across tables, use the existing pattern in that file (Supabase or Drizzle depending on what's there).

**Step 3: Add two new columns to the table**

| Attending? | Shelter |
|---|---|
| ✓ Attending | ✓ Set up |
| ✗ Not attending | Pending join request |
| ? Undecided | Not set up |
| — (no answer) | — |

Use badge or simple text. Keep it compact — these are status indicators, not actions.

**Step 4: Run tests**

```bash
pnpm test -- admin/members
```

**Step 5: Commit**

```bash
git add src/app/\(portal\)/admin/members/
git commit -m "feat(admin): show attendance response and shelter status in members list"
```

---

## Task 9: E2E Smoke Tests

**Files:**
- Create: `e2e/smoke/member-onboarding.spec.ts`
- Modify: `e2e/smoke/member-portal.spec.ts` (if it exists — verify dashboard still loads after onboarding is complete)

**Step 1: Write the smoke test**

```typescript
/**
 * Member Onboarding Gate Smoke Tests
 *
 * Verifies each gate renders and that the wizard resolves to the dashboard.
 * Uses an authenticated test member account that has NOT completed onboarding.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Member Onboarding Gates @member", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("member_no_onboarding"); // new fixture if needed
  });

  test("password gate renders for magic-link-only member", async ({ page }) => {
    await page.goto("/member/dashboard");
    await expect(page.getByRole("heading", { name: "Set a Password" })).toBeVisible();
  });

  test("skipping password gate advances to next step", async ({ page }) => {
    await page.goto("/member/dashboard");
    await page.getByRole("button", { name: /skip/i }).click();
    // Should now show attendance gate or next incomplete step
    await expect(page.getByRole("main")).toBeVisible();
  });

  test("shelter wizard renders after profile and docs are done", async ({ page }) => {
    // Use a member who has completed password/attendance/profile/docs but not shelter
    await page.goto("/member/dashboard");
    await expect(page.getByRole("heading", { name: "Your Shelter" })).toBeVisible();
  });

  test("choosing undecided on shelter resolves to dashboard", async ({ page }) => {
    await page.goto("/member/dashboard");
    await page.getByRole("button", { name: /haven't decided/i }).click();
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });
});
```

Note: the `member_no_onboarding` fixture requires a test account in the local DB with `onboarding_password_done = false`. Check `e2e/fixtures/auth-fixtures.ts` for how existing test members are seeded and add accordingly.

**Step 2: Run E2E tests**

```bash
pnpm test:e2e -- member-onboarding
```

Expected: PASS (or adjust fixtures as needed).

**Step 3: Commit**

```bash
git add e2e/smoke/member-onboarding.spec.ts
git commit -m "test(e2e): add onboarding gate smoke tests"
```

---

## Final Check

After all tasks are done:

```bash
pnpm test
npx biome check
pnpm run build
```

All should pass clean. Then open a PR targeting `main`.

---

## Notes for Implementer

**`TOKEN_SECRET` env var:** Add to `.env.local` for local development and to Vercel/Supabase env for production. Use any long random string (e.g. `openssl rand -hex 32`).

**Email template for shelter join request:** Create at `src/lib/email/templates/shelter-join-request.tsx`. Model it after any existing template in that directory — they use React Email components. The key elements: requester name, shelter name, confirm button linking to the `confirmUrl` passed in.

**`createShelter` return type:** Check whether the existing `createShelter` action returns the new shelter's ID in `result.data`. If it doesn't, you'll need to modify it to return `{ id: string }` — the RV path action needs the shelter ID to set `rv_dues_payer_user_id`.

**Existing shelter join flow:** The existing `/member/shelter` page already has a join request flow. The wizard's join path is a simplified version of the same thing. Do not remove or break the existing shelter page — it remains the post-onboarding way to change your shelter.
