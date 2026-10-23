# Shelter Gate Improvements Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Fix the non-payer RV flow to create pending requests instead of forcing RV creation, surface pending requests to payers, and make shelter naming fun with AI generation.

**Architecture:** Extend `shelter_assignments` with a nullable `requested_payer_user_id` column for pre-shelter join requests. Non-payers create a pending assignment linked to a payer (not a shelter). When the payer creates their RV, pending requests are surfaced for confirmation. Shelter naming gets relabeled with playful copy and an AI name generator using the existing Vercel AI Gateway.

**Tech Stack:** Next.js server actions, Supabase, Vercel AI SDK (`ai` package with gateway), React Email, DaisyUI

---

### Task 1: Database Migration — Add `requested_payer_user_id` to `shelter_assignments`

**Files:**
- Create: `supabase/migrations/00200_shelter_payer_requests.sql`

**Step 1: Write the migration**

```sql
-- Allow pre-shelter join requests: a member can request to join
-- a payer's future RV before the payer has created it.

-- Make shelter_id nullable (was NOT NULL)
ALTER TABLE shelter_assignments ALTER COLUMN shelter_id DROP NOT NULL;

-- Add requested_payer_user_id for pre-shelter requests
ALTER TABLE shelter_assignments
  ADD COLUMN requested_payer_user_id UUID REFERENCES profiles(id);

-- Either shelter_id or requested_payer_user_id must be set, not both
ALTER TABLE shelter_assignments
  ADD CONSTRAINT shelter_assignments_shelter_or_payer_check
  CHECK (
    (shelter_id IS NOT NULL AND requested_payer_user_id IS NULL)
    OR (shelter_id IS NULL AND requested_payer_user_id IS NOT NULL)
  );

-- Index for querying pending requests by payer
CREATE INDEX idx_shelter_assignments_requested_payer
  ON shelter_assignments (requested_payer_user_id)
  WHERE requested_payer_user_id IS NOT NULL;

-- RLS: authenticated users can insert payer requests for themselves
CREATE POLICY shelter_assignments_payer_request
  ON shelter_assignments FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND requested_payer_user_id IS NOT NULL
    AND status = 'pending'
    AND is_owner = false
  );

-- RLS: payer can read requests targeting them
-- (existing select policy already allows all authenticated reads)

-- RLS: allow delete of own payer requests (for "change mind" flow)
CREATE POLICY shelter_assignments_delete_own_payer_request
  ON shelter_assignments FOR DELETE TO authenticated
  USING (
    auth.uid() = user_id
    AND requested_payer_user_id IS NOT NULL
    AND status = 'pending'
  );
```

**Step 2: Apply migration locally**

Run: `supabase db push --local`
Expected: Migration applies successfully

**Step 3: Regenerate types**

Run: `pnpm db:types && pnpm db:pull`
Expected: Types regenerated. Apply post-pull fixes per CLAUDE.md (search_vector, empty defaults, auth stub, strip usersInAuth from relations).

**Step 4: Update Drizzle schema**

Modify: `src/lib/drizzle/schema/schema.ts` — in the `shelterAssignments` table definition:
- Change `shelterId` from `.notNull()` to nullable (remove `.notNull()`)
- Add `requestedPayerUserId: uuid("requested_payer_user_id")` field
- Add the foreign key for `requested_payer_user_id` referencing `profiles.id`

**Step 5: Commit**

```bash
git add supabase/migrations/00200_shelter_payer_requests.sql src/lib/drizzle/ src/types/
git commit -m "feat(shelter): add requested_payer_user_id for pre-shelter join requests"
```

---

### Task 2: Server Action — `requestPayerShelter`

**Files:**
- Modify: `src/app/(portal)/member/onboarding/actions.ts`
- Test: `src/app/(portal)/member/onboarding/actions.test.ts` (if exists, else create)

**Step 1: Add the `requestPayerShelter` server action**

Add to `src/app/(portal)/member/onboarding/actions.ts` after `requestJoinShelter`:

```typescript
export async function requestPayerShelter(payerUserId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();
      const serviceClient = createServiceClient();
      const currentYear = new Date().getFullYear();

      // Check if payer already has a shelter this year
      const { data: existingShelter } = await supabase
        .from("shelters")
        .select("id")
        .eq("owner_user_id", payerUserId)
        .eq("year", currentYear)
        .maybeSingle();

      if (existingShelter) {
        // Payer already has a shelter — redirect to normal join flow
        return { existingShelterId: existingShelter.id } as const;
      }

      // Create pre-shelter pending assignment
      const { error: assignmentError } = await supabase
        .from("shelter_assignments")
        .insert({
          user_id: user.id,
          requested_payer_user_id: payerUserId,
          is_owner: false,
          status: "pending",
        } as never);
      if (assignmentError) throw assignmentError;

      // Mark wizard done — the member's part is complete
      const { error: wizardError } = await supabase
        .from("member_camp_years")
        .upsert(
          { user_id: user.id, year: currentYear, shelter_wizard_done: true } as never,
          { onConflict: "user_id,year" },
        );
      if (wizardError) throw wizardError;

      invalidate.memberProfile();

      // Send email to payer (best-effort)
      try {
        const { data: requesterProfile } = await serviceClient
          .from("profiles")
          .select("name")
          .eq("id", user.id)
          .single();

        const { data: payerProfile } = await serviceClient
          .from("profiles")
          .select("name, email")
          .eq("id", payerUserId)
          .single();

        if (payerProfile?.email) {
          await sendEmail({
            to: payerProfile.email,
            subject: `${requesterProfile?.name ?? "Someone"} wants to join your RV`,
            react: ShelterPayerRequestEmail({
              payerName: payerProfile.name ?? "Camp Mate",
              requesterName: requesterProfile?.name ?? "A member",
              year: currentYear,
            }),
            emailType: "shelter_payer_request",
            memberId: payerUserId,
          });
        }
      } catch (err) {
        // Email failure doesn't block — the request is still created
        logError(err, {
          action: "requestPayerShelter",
          extra: { step: "email", payerUserId },
        });
      }

      return { existingShelterId: null } as const;
    },
    { action: "requestPayerShelter" },
  );
}
```

**Step 2: Add the `getPendingPayerRequests` server action**

Add to the same file — this is called when a payer opens the RV form:

```typescript
export async function getPendingPayerRequests(): Promise<
  Array<{ assignmentId: string; userId: string; name: string }>
> {
  const user = await requireAuth();
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("shelter_assignments")
    .select("id, user_id, user:profiles!user_id(name)")
    .eq("requested_payer_user_id", user.id)
    .eq("status", "pending");

  if (error) {
    logError(error, { action: "getPendingPayerRequests" });
    return [];
  }

  return (data ?? []).map((row) => ({
    assignmentId: row.id,
    userId: row.user_id,
    name: Array.isArray(row.user)
      ? (row.user[0]?.name ?? "Unknown")
      : ((row.user as { name: string | null } | null)?.name ?? "Unknown"),
  }));
}
```

**Step 3: Add `resolvePendingPayerRequests` server action**

Called after payer creates their RV and confirms/rejects pending members:

```typescript
export async function resolvePendingPayerRequests(
  shelterId: string,
  decisions: Array<{ assignmentId: string; approved: boolean }>,
) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();
      const currentYear = new Date().getFullYear();

      for (const { assignmentId, approved } of decisions) {
        if (approved) {
          // Move assignment to the shelter
          const { error } = await supabase
            .from("shelter_assignments")
            .update({
              shelter_id: shelterId,
              requested_payer_user_id: null,
              status: "confirmed",
            } as never)
            .eq("id", assignmentId)
            .eq("requested_payer_user_id", user.id);
          if (error) throw error;
        } else {
          // Reject — delete the assignment
          const { error } = await supabase
            .from("shelter_assignments")
            .delete()
            .eq("id", assignmentId)
            .eq("requested_payer_user_id", user.id);
          if (error) throw error;
        }
      }

      invalidate.memberProfile();
    },
    { action: "resolvePendingPayerRequests" },
  );
}
```

**Step 4: Update `ShelterWizardActions` interface in `shelter-wizard.tsx`**

Add to the interface:

```typescript
requestPayerShelter: (payerUserId: string) => Promise<Result<{ existingShelterId: string | null }>>;
getPendingPayerRequests: () => Promise<Array<{ assignmentId: string; userId: string; name: string }>>;
resolvePendingPayerRequests: (
  shelterId: string,
  decisions: Array<{ assignmentId: string; approved: boolean }>,
) => Promise<Result<void>>;
```

**Step 5: Commit**

```bash
git add src/app/(portal)/member/onboarding/actions.ts src/app/(portal)/member/onboarding/shelter-wizard.tsx
git commit -m "feat(shelter): add server actions for payer request flow"
```

---

### Task 3: Email Template — `ShelterPayerRequestEmail`

**Files:**
- Create: `src/lib/email/templates/ShelterPayerRequestEmail.tsx`

**Step 1: Create the email template**

Model after `ShelterJoinRequestEmail.tsx` — same structure, different copy:

```tsx
import { Link, Section, Text } from "@react-email/components";

import { BaseTemplate, styles } from "./base-template";

interface Props {
  payerName: string;
  requesterName: string;
  year: number;
}

export function ShelterPayerRequestEmail({ payerName, requesterName, year }: Props) {
  const portalUrl = `${process.env.NEXT_PUBLIC_APP_URL}/member/onboarding`;

  return (
    <BaseTemplate preview={`${requesterName} wants to join your RV for ${year}`}>
      <Text style={styles.heading}>Someone wants to share your RV</Text>

      <Text style={styles.paragraph}>Hi {payerName},</Text>

      <Text style={styles.paragraph}>
        <strong>{requesterName}</strong> has listed you as their RV payer for Waffles &amp; House {year}. Once you set up
        your shelter in the portal, you can confirm or decline their request.
      </Text>

      <Section style={styles.highlight}>
        <Text style={{ ...styles.paragraph, margin: 0 }}>
          <strong>{requesterName}</strong> wants to join your RV
        </Text>
      </Section>

      <Text style={styles.paragraph}>Head to the portal to set up your shelter and review pending requests.</Text>

      <Link href={portalUrl} style={styles.button}>
        Set Up Your Shelter
      </Link>

      <Text style={styles.paragraph}>See you on the playa! 🌵</Text>
    </BaseTemplate>
  );
}
```

**Step 2: Add import to `actions.ts`**

Add to the imports in `src/app/(portal)/member/onboarding/actions.ts`:

```typescript
import { ShelterPayerRequestEmail } from "@/lib/email/templates/ShelterPayerRequestEmail";
```

**Step 3: Commit**

```bash
git add src/lib/email/templates/ShelterPayerRequestEmail.tsx src/app/(portal)/member/onboarding/actions.ts
git commit -m "feat(shelter): add payer request email template"
```

---

### Task 4: UI — Non-Payer RV Flow (Wizard Changes)

**Files:**
- Modify: `src/app/(portal)/member/onboarding/shelter-wizard.tsx`

**Step 1: Modify `handlePayerSelect` in `RvForm`**

Replace the current `handlePayerSelect` (which just advances to the details step) with a function that checks whether the payer has an existing shelter:

```typescript
async function handlePayerSelect(member: MemberSearchResult) {
  setRvDuesPayer(member);
  setRvPayerIsSelf(false);
  payerSearch.setQuery("");
  payerSearch.setResults([]);
  setShowPayerSearch(false);

  // Check if payer already has a shelter — if yes, go to details
  // If no, create a pending request and show success
  setIsSubmitting(true);
  setError(null);

  const result = await actions.requestPayerShelter(member.id);
  if (!result.success) {
    setError(result.error ?? "Something went wrong. Please try again.");
    setIsSubmitting(false);
    return;
  }

  if (result.data.existingShelterId) {
    // Payer already has a shelter — fall back to normal join
    const joinResult = await actions.requestJoinShelter(result.data.existingShelterId);
    if (joinResult.success) {
      setPayerRequestSuccess(member.name);
    } else {
      setError(joinResult.error ?? "Something went wrong. Please try again.");
    }
    setIsSubmitting(false);
    return;
  }

  // Pre-shelter request created successfully
  setPayerRequestSuccess(member.name);
  setIsSubmitting(false);
}
```

**Step 2: Add success state for payer request**

Add state: `const [payerRequestSuccess, setPayerRequestSuccess] = useState<string | null>(null);`

Add success screen rendering before the payer/details step:

```tsx
if (payerRequestSuccess !== null) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="alert alert-success">
          <span>
            Request sent! <strong>{payerRequestSuccess}</strong> will receive an email to set up their RV.
          </span>
        </div>
        <p className="text-base-content/60 text-sm">
          You&apos;ll be added to their shelter once they&apos;ve created it and confirmed your request.
        </p>
        <button
          type="button"
          onClick={() => router.refresh()}
          className="btn btn-primary w-full"
        >
          Done
        </button>
      </div>
    </div>
  );
}
```

**Step 3: Commit**

```bash
git add src/app/(portal)/member/onboarding/shelter-wizard.tsx
git commit -m "feat(shelter): non-payer RV flow creates pending request instead of RV"
```

---

### Task 5: UI — Payer Sees Pending Requests During RV Creation

**Files:**
- Modify: `src/app/(portal)/member/onboarding/shelter-wizard.tsx`

**Step 1: Load pending requests when payer enters RV flow**

In `RvForm`, add state and effect to fetch pending requests:

```typescript
const [pendingRequests, setPendingRequests] = useState<
  Array<{ assignmentId: string; userId: string; name: string }>
>([]);

useEffect(() => {
  actions.getPendingPayerRequests().then(setPendingRequests);
}, [actions]);
```

**Step 2: Show banner in the RV details form**

At the top of the details form (before the form fields), if `pendingRequests.length > 0`:

```tsx
{pendingRequests.length > 0 && (
  <div className="alert alert-info">
    <span>
      <strong>{pendingRequests.length} member{pendingRequests.length !== 1 ? "s" : ""}</strong> want
      {pendingRequests.length === 1 ? "s" : ""} to join your RV:{" "}
      {pendingRequests.map((r) => r.name).join(", ")}
    </span>
  </div>
)}
```

**Step 3: Add confirmation step after RV form submission**

After `createRvShelterAndMarkWizardDone` succeeds and there are pending requests, show a confirmation screen instead of immediately navigating away. Add state: `const [pendingConfirmation, setPendingConfirmation] = useState<{ shelterId: string } | null>(null);`

Modify `handleSubmit` — when `result.success` and `pendingRequests.length > 0`, set `pendingConfirmation` with the shelter ID instead of navigating.

Add confirmation screen component:

```tsx
if (pendingConfirmation) {
  return (
    <PendingRequestsConfirmation
      requests={pendingRequests}
      shelterId={pendingConfirmation.shelterId}
      onComplete={() => {
        if (shareUrl) {
          // show share listing screen
        } else {
          router.refresh();
        }
      }}
      resolvePendingPayerRequests={actions.resolvePendingPayerRequests}
    />
  );
}
```

**Step 4: Build `PendingRequestsConfirmation` component**

Add within the same file:

```tsx
function PendingRequestsConfirmation({
  requests,
  shelterId,
  onComplete,
  resolvePendingPayerRequests,
}: {
  requests: Array<{ assignmentId: string; userId: string; name: string }>;
  shelterId: string;
  onComplete: () => void;
  resolvePendingPayerRequests: ShelterWizardActions["resolvePendingPayerRequests"];
}) {
  const [decisions, setDecisions] = useState<Record<string, boolean>>(
    Object.fromEntries(requests.map((r) => [r.assignmentId, true])),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit() {
    setIsSubmitting(true);
    setError(null);

    const result = await resolvePendingPayerRequests(
      shelterId,
      requests.map((r) => ({ assignmentId: r.assignmentId, approved: decisions[r.assignmentId] ?? false })),
    );

    if (result.success) {
      onComplete();
    } else {
      setError(result.error ?? "Something went wrong.");
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="w-full max-w-md space-y-6">
        <div>
          <h1 className="font-bold text-2xl">Pending Shelter Requests</h1>
          <p className="mt-2 text-base-content/60">
            These members want to join your RV. Confirm or decline each one.
          </p>
        </div>

        {error && (
          <div className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-3">
          {requests.map((r) => (
            <div key={r.assignmentId} className="flex items-center justify-between rounded-box bg-base-200 p-3">
              <span className="font-medium">{r.name}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDecisions((prev) => ({ ...prev, [r.assignmentId]: true }))}
                  className={`btn btn-sm ${decisions[r.assignmentId] ? "btn-success" : "btn-ghost"}`}
                  disabled={isSubmitting}
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setDecisions((prev) => ({ ...prev, [r.assignmentId]: false }))}
                  className={`btn btn-sm ${!decisions[r.assignmentId] ? "btn-error" : "btn-ghost"}`}
                  disabled={isSubmitting}
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={handleSubmit}
          disabled={isSubmitting}
          className="btn btn-primary w-full"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Saving…
            </>
          ) : (
            "Confirm & Continue"
          )}
        </button>
      </div>
    </div>
  );
}
```

**Step 5: Update `createRvShelterAndMarkWizardDone` to return shelter ID**

Modify `src/app/(portal)/member/onboarding/actions.ts` — change the return type from `{ shareUrl }` to `{ shareUrl, shelterId: shelter.id }`.

Update the `RvShelterData` return type in `ShelterWizardActions` interface accordingly:
```typescript
createRvShelterAndMarkWizardDone: (data: RvShelterData) => Promise<Result<{ shareUrl: string | null; shelterId: string }>>;
```

**Step 6: Commit**

```bash
git add src/app/(portal)/member/onboarding/shelter-wizard.tsx src/app/(portal)/member/onboarding/actions.ts
git commit -m "feat(shelter): surface pending requests during payer's RV creation"
```

---

### Task 6: UI — Shelter Naming Relabel

**Files:**
- Modify: `src/app/(portal)/member/onboarding/shelter-wizard.tsx`

**Step 1: Create placeholder map**

Add near the top of the file (after imports):

```typescript
const SHELTER_NAME_PLACEHOLDERS: Record<string, string> = {
  tent: "e.g., Dust Haven, The Shade Shack",
  shiftpod: "e.g., The Pod Squad, Shimmer Dome",
  van: "e.g., Vanadu, The Dust Cruiser",
  car: "e.g., Playa Chariot, The Dust Buggy",
  rv: "e.g., The Rolling Palace, Desert Yacht",
  trailer: "e.g., The Rolling Palace, Desert Yacht",
  other: "e.g., The Burner Bunker",
};
```

**Step 2: Update `TentForm` shelter name field**

Change the label and placeholder:

```tsx
<label className="fieldset-legend" htmlFor="shelter-name">
  Name your home
</label>
<p className="mb-1 text-base-content/60 text-xs">Give your Burning Man home a nickname</p>
<input
  id="shelter-name"
  type="text"
  className="input input-bordered w-full"
  placeholder={SHELTER_NAME_PLACEHOLDERS[form.shelter_type] ?? "e.g., Camp Comfy"}
  ...
/>
```

**Step 3: Update `RvForm` shelter name field**

Same pattern for the RV name field:

```tsx
<label className="fieldset-legend" htmlFor="rv-name">
  Name your home
</label>
<p className="mb-1 text-base-content/60 text-xs">Give your Burning Man home a nickname</p>
<input
  id="rv-name"
  type="text"
  className="input input-bordered w-full"
  placeholder={SHELTER_NAME_PLACEHOLDERS.rv}
  ...
/>
```

**Step 4: Commit**

```bash
git add src/app/(portal)/member/onboarding/shelter-wizard.tsx
git commit -m "feat(shelter): relabel shelter name field with fun Burning Man copy"
```

---

### Task 7: API Route — AI Shelter Name Generator

**Files:**
- Create: `src/app/api/member/shelter/generate-name/route.ts`

**Step 1: Create the API route**

```typescript
import { type NextRequest, NextResponse } from "next/server";

import { gateway, generateText } from "ai";
import { z } from "zod";

import { apiError } from "@/lib/errors/api";

const model = gateway("anthropic/claude-haiku-4-5-20251001");

const schema = z.object({
  shelterType: z.string(),
  firstName: z.string(),
});

export async function POST(request: NextRequest) {
  const body = await request.json();
  const parsed = schema.safeParse(body);

  if (!parsed.success) {
    return apiError("Invalid request body", 400);
  }

  const { shelterType, firstName } = parsed.data;

  const { text } = await generateText({
    model,
    prompt: `Generate exactly one fun, short Burning Man-themed nickname for a ${shelterType} shelter belonging to ${firstName}. Just the name, nothing else. Keep it playful, 2-4 words. Examples: "Dust Haven", "The Rolling Palace", "Shimmer Dome", "Playa Chariot".`,
    maxTokens: 30,
  });

  return NextResponse.json({ name: text.trim().replace(/^["']|["']$/g, "") });
}
```

**Step 2: Commit**

```bash
git add src/app/api/member/shelter/generate-name/route.ts
git commit -m "feat(shelter): add AI shelter name generator API route"
```

---

### Task 8: UI — "Surprise Me" Button

**Files:**
- Modify: `src/app/(portal)/member/onboarding/shelter-wizard.tsx`

**Step 1: Add `Sparkles` icon import**

Update the lucide-react import:

```typescript
import { HelpCircle, Home, Loader2, Sparkles, Truck, Users, X } from "lucide-react";
```

**Step 2: Create `ShelterNameInput` component**

Add a reusable component that wraps the name input with the "Surprise me" button:

```tsx
function ShelterNameInput({
  id,
  value,
  onChange,
  shelterType,
  firstName,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (name: string) => void;
  shelterType: string;
  firstName: string;
  disabled?: boolean;
}) {
  const [isGenerating, setIsGenerating] = useState(false);

  async function handleGenerate() {
    setIsGenerating(true);
    try {
      const res = await fetch("/api/member/shelter/generate-name", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shelterType, firstName }),
      });
      if (res.ok) {
        const { name } = await res.json();
        onChange(name);
      }
    } finally {
      setIsGenerating(false);
    }
  }

  return (
    <fieldset className="fieldset">
      <label className="fieldset-legend" htmlFor={id}>
        Name your home
      </label>
      <p className="mb-1 text-base-content/60 text-xs">Give your Burning Man home a nickname</p>
      <div className="flex gap-2">
        <input
          id={id}
          type="text"
          className={`input input-bordered flex-1 ${isGenerating ? "animate-pulse" : ""}`}
          placeholder={SHELTER_NAME_PLACEHOLDERS[shelterType] ?? "e.g., Camp Comfy"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled || isGenerating}
          required
        />
        <button
          type="button"
          onClick={handleGenerate}
          disabled={disabled || isGenerating}
          className="btn btn-ghost btn-sm self-end"
          title="Generate a fun name"
        >
          {isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          <span className="hidden sm:inline">Surprise me</span>
        </button>
      </div>
    </fieldset>
  );
}
```

**Step 3: Get the user's first name**

The `ShelterNameInput` needs the user's first name. Add it to `ShelterWizardActions` or pass it as a prop to `ShelterWizard`:

Option: Add `firstName` prop to `ShelterWizard`:
```typescript
export function ShelterWizard({ actions, firstName }: { actions: ShelterWizardActions; firstName: string }) {
```

Pass it from the parent page that renders the wizard (it already has the profile data).

**Step 4: Replace name inputs in `TentForm` and `RvForm`**

Replace the existing name `<fieldset>` blocks with:

```tsx
<ShelterNameInput
  id="shelter-name"
  value={form.name}
  onChange={(name) => setForm((prev) => ({ ...prev, name }))}
  shelterType={form.shelter_type}
  firstName={firstName}
  disabled={isSubmitting}
/>
```

And for RV:

```tsx
<ShelterNameInput
  id="rv-name"
  value={name}
  onChange={setName}
  shelterType="rv"
  firstName={firstName}
  disabled={isSubmitting}
/>
```

Both `TentForm` and `RvForm` will need `firstName` threaded through as a prop.

**Step 5: Commit**

```bash
git add src/app/(portal)/member/onboarding/shelter-wizard.tsx
git commit -m "feat(shelter): add AI-powered 'Surprise me' shelter name generator button"
```

---

### Task 9: Wire Actions in Parent Page

**Files:**
- Modify: The page component that renders `<ShelterWizard />` (likely in `src/app/(portal)/member/onboarding/page.tsx` or the gate component that wraps it)

**Step 1: Find the parent page**

Search for where `<ShelterWizard` is rendered. Wire the three new actions:

```typescript
<ShelterWizard
  firstName={profile.first_name ?? "Camper"}
  actions={{
    // ... existing actions ...
    requestPayerShelter,
    getPendingPayerRequests,
    resolvePendingPayerRequests,
  }}
/>
```

**Step 2: Commit**

```bash
git add src/app/(portal)/member/onboarding/
git commit -m "feat(shelter): wire new shelter actions in onboarding page"
```

---

### Task 10: Build & Lint Check

**Step 1: Run Biome**

Run: `npx biome check --write`
Expected: No errors (auto-fixes applied)

**Step 2: Run build**

Run: `pnpm run build`
Expected: Build succeeds with no type errors

**Step 3: Fix any issues and commit**

```bash
git add -A
git commit -m "chore: fix lint and type errors from shelter gate changes"
```

---

### Task 11: Manual Testing Checklist

Test these flows locally (`pnpm dev`):

1. **Non-payer RV flow:**
   - Go to onboarding shelter wizard → RV → "Someone else is paying"
   - Search and select a member who does NOT have a shelter
   - Verify: success screen shows, wizard marked done, email sent (check Mailpit)

2. **Non-payer when payer HAS a shelter:**
   - Same flow but select a member who already has a shelter
   - Verify: falls into the existing join request flow

3. **Payer creates RV with pending requests:**
   - Log in as the payer from step 1
   - Go to shelter wizard → RV → "I'm paying"
   - Verify: banner shows pending requests
   - Fill out RV details → submit
   - Verify: confirmation step shows with confirm/decline per person

4. **Shelter naming:**
   - In any shelter form, verify "Name your home" label
   - Click "Surprise me" → verify AI-generated name appears
   - Click again → verify different name
   - Manually type a name → verify it works normally

5. **Edge cases:**
   - Two members designate same payer → both show in banner
   - Non-payer goes back to wizard → pending request exists
