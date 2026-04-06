# PLA-60 Remaining Tasks — Onboarding Wizard Completion

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Complete the member onboarding wizard by implementing the shelter join path with magic-link confirmation, Camp List stub, admin visibility columns, and E2E smoke tests.

**Architecture:** The onboarding wizard is a sequential gate system in `src/app/(app)/(portal)/member/layout.tsx`. Gates 1-5 (password, attendance, docs, profile, shelter wizard) are already built. The shelter wizard's "sharing with another camper" path currently just skips — this plan implements the actual join-request flow with owner confirmation via signed tokens and email. Admin members list gets new columns for attendance/shelter status. A Camp List listing stub is added to tent/RV paths.

**Tech Stack:** Next.js 15, Drizzle ORM, Neon Postgres, Clerk auth, React Email + Resend, Vitest, Playwright, DaisyUI/Tailwind

**Existing code to understand:**
- Shelter wizard: `src/app/(app)/(portal)/member/onboarding/shelter-wizard.tsx`
- Onboarding actions: `src/app/(app)/(portal)/member/onboarding/actions.ts`
- Member layout (gate logic): `src/app/(app)/(portal)/member/layout.tsx`
- Shelter join API: `src/app/api/member/shelter/join/route.ts`
- Member search input: `src/app/(app)/(portal)/member/onboarding/member-search-input.tsx`
- Email client: `src/lib/email/client.ts`
- Email types: `src/lib/contracts/emails.ts`
- Admin members API: `src/app/api/admin/members/route.ts`
- Admin members table: `src/app/(app)/(portal)/admin/members/members-table.tsx`
- Members query hook: `src/app/(app)/(portal)/admin/members/use-members-query.ts`

---

## Task 1: Token Utility — Shelter Invite Tokens (PLA-66)

**Files:**
- Create: `src/lib/tokens/shelter-invite.ts`
- Create: `src/lib/tokens/shelter-invite.test.ts`

**Context:** No token utility exists yet in this codebase. We need HMAC-SHA256 signed tokens for the magic-link shelter confirmation flow. The token encodes `shelterId`, `requesterId`, and `orgId` with a 7-day expiry. The `TOKEN_SECRET` env var is required.

**Step 1: Write the failing tests**

```typescript
// src/lib/tokens/shelter-invite.test.ts
import { describe, expect, it, vi } from "vitest";

vi.stubEnv("TOKEN_SECRET", "test-secret-at-least-32-chars-long!");

// Import after stubbing env
const { createShelterInviteToken, verifyShelterInviteToken } = await import("./shelter-invite");

describe("shelter invite tokens", () => {
  const payload = { shelterId: "shelter-1", requesterId: "user-1", orgId: "org-1" };

  it("creates and verifies a valid token", () => {
    const token = createShelterInviteToken(payload);
    expect(typeof token).toBe("string");
    const result = verifyShelterInviteToken(token);
    expect(result).toEqual(payload);
  });

  it("returns null for tampered token", () => {
    const token = createShelterInviteToken(payload);
    const tampered = `${token.slice(0, -4)}xxxx`;
    expect(verifyShelterInviteToken(tampered)).toBeNull();
  });

  it("returns null for expired token", () => {
    vi.useFakeTimers();
    const token = createShelterInviteToken(payload);
    // Advance 8 days
    vi.advanceTimersByTime(8 * 24 * 60 * 60 * 1000);
    expect(verifyShelterInviteToken(token)).toBeNull();
    vi.useRealTimers();
  });

  it("returns null for garbage input", () => {
    expect(verifyShelterInviteToken("not-a-token")).toBeNull();
    expect(verifyShelterInviteToken("")).toBeNull();
  });
});
```

**Step 2: Run tests to verify they fail**

Run: `pnpm test -- src/lib/tokens/shelter-invite.test.ts`
Expected: FAIL — module not found

**Step 3: Write minimal implementation**

```typescript
// src/lib/tokens/shelter-invite.ts
import { createHmac } from "node:crypto";

export interface ShelterInvitePayload {
  shelterId: string;
  requesterId: string;
  orgId: string;
}

const TOKEN_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function getSecret(): string {
  const secret = process.env.TOKEN_SECRET;
  if (!secret) throw new Error("TOKEN_SECRET environment variable is required");
  return secret;
}

function sign(data: string): string {
  return createHmac("sha256", getSecret()).update(data).digest("hex");
}

export function createShelterInviteToken(payload: ShelterInvitePayload): string {
  const data = JSON.stringify({
    ...payload,
    exp: Date.now() + TOKEN_EXPIRY_MS,
  });
  const encoded = Buffer.from(data).toString("base64url");
  const signature = sign(encoded);
  return `${encoded}.${signature}`;
}

export function verifyShelterInviteToken(token: string): ShelterInvitePayload | null {
  try {
    const [encoded, signature] = token.split(".");
    if (!encoded || !signature) return null;

    const expectedSig = sign(encoded);
    if (signature !== expectedSig) return null;

    const data = JSON.parse(Buffer.from(encoded, "base64url").toString());
    if (data.exp < Date.now()) return null;

    return {
      shelterId: data.shelterId,
      requesterId: data.requesterId,
      orgId: data.orgId,
    };
  } catch {
    return null;
  }
}
```

**Step 4: Run tests to verify they pass**

Run: `pnpm test -- src/lib/tokens/shelter-invite.test.ts`
Expected: 4 PASS

**Step 5: Commit**

```bash
git add src/lib/tokens/shelter-invite.ts src/lib/tokens/shelter-invite.test.ts
git commit -m "feat(PLA-66): add shelter invite token utility (HMAC-SHA256, 7-day expiry)"
```

---

## Task 2: Shelter Join Request Email Template (PLA-66)

**Files:**
- Create: `src/lib/email/templates/shelter-join-request.tsx`
- Modify: `src/lib/contracts/emails.ts` — add `"shelter_join_request"` to `EMAIL_TYPES` and `TRANSACTIONAL_EMAIL_TYPES`

**Context:** Follows the existing email template pattern using `BaseTemplate` and `styles` from `base-template.tsx`. The email tells a shelter owner that someone wants to join their shelter, with a magic confirm link (no login required).

**Step 1: Add the email type to contracts**

In `src/lib/contracts/emails.ts`, add `"shelter_join_request"` to both `EMAIL_TYPES` and `TRANSACTIONAL_EMAIL_TYPES` arrays.

**Step 2: Create the email template**

```tsx
// src/lib/email/templates/shelter-join-request.tsx
import { Link, Section, Text } from "@react-email/components";

import type { EmailBaseContent } from "@/lib/cms/email-content";

import { BaseTemplate, styles } from "./base-template";

interface ShelterJoinRequestProps {
  ownerFirstName: string;
  requesterName: string;
  shelterName: string | null;
  confirmUrl: string;
  baseContent?: EmailBaseContent | null;
}

export function ShelterJoinRequestEmail({
  ownerFirstName,
  requesterName,
  shelterName,
  confirmUrl,
  baseContent,
}: ShelterJoinRequestProps) {
  const shelterLabel = shelterName || "your shelter";

  return (
    <BaseTemplate preview={`${requesterName} wants to join ${shelterLabel}`} baseContent={baseContent}>
      <Text style={styles.heading}>Shelter Join Request</Text>

      <Text style={styles.paragraph}>Hi {ownerFirstName},</Text>

      <Text style={styles.paragraph}>
        <strong>{requesterName}</strong> has requested to join <strong>{shelterLabel}</strong>. You can confirm or
        decline their request using the button below — no login required.
      </Text>

      <Link href={confirmUrl} style={styles.button}>
        Review Request
      </Link>

      <Section style={styles.highlight}>
        <Text style={{ ...styles.paragraph, margin: 0, fontSize: "14px" }}>
          This link expires in 7 days. If you don&apos;t recognize this request, you can safely ignore this email.
        </Text>
      </Section>
    </BaseTemplate>
  );
}
```

**Step 3: Commit**

```bash
git add src/lib/email/templates/shelter-join-request.tsx src/lib/contracts/emails.ts
git commit -m "feat(PLA-66): add shelter join request email template"
```

---

## Task 3: Shelter Join Server Action + Email Dispatch (PLA-66)

**Files:**
- Modify: `src/app/(app)/(portal)/member/onboarding/actions.ts` — add `requestToJoinShelter` action
- Modify: `src/app/(app)/(portal)/member/onboarding/actions.test.ts` — add tests

**Context:** The new action creates a `pending` shelter assignment, generates a token, and sends an email to the shelter owner. After requesting, it marks `shelterWizardDone = true` (pending is enough to close the gate). Uses existing `db`, `shelterAssignments`, `shelters`, `profiles` from schema.

**Step 1: Write the failing tests**

Add to `actions.test.ts`:

```typescript
describe("requestToJoinShelter", () => {
  it("creates pending assignment and sends email", async () => {
    // Mock shelter lookup to return a shelter with owner
    // Mock profiles lookup to return owner and requester
    // Mock db.insert for shelterAssignments
    // Mock sendEmail
    // Mock upsertCampYear
    // Call requestToJoinShelter("shelter-id")
    // Assert: assignment created with status: "pending"
    // Assert: email sent to owner
    // Assert: shelterWizardDone set to true
  });

  it("rejects if shelter not found", async () => {
    // Mock shelter lookup to return undefined
    // Call requestToJoinShelter("nonexistent")
    // Assert: result.success === false
  });

  it("rejects if already assigned", async () => {
    // Mock existing assignment
    // Call requestToJoinShelter("shelter-id")
    // Assert: result.success === false with conflict error
  });
});
```

**Step 2: Write the implementation**

Add to `src/app/(app)/(portal)/member/onboarding/actions.ts`:

```typescript
export async function requestToJoinShelter(shelterId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();
      const currentYear = new Date().getFullYear();

      // Find the shelter and its owner
      const shelter = await db.query.shelters.findFirst({
        where: and(eq(shelters.id, shelterId), eq(shelters.orgId, orgId), eq(shelters.year, currentYear)),
        columns: { id: true, name: true, ownerUserId: true, maxOccupants: true },
      });

      if (!shelter) throw new NotFoundError("Shelter");

      // Check capacity
      const occupants = await db
        .select({ id: shelterAssignments.id })
        .from(shelterAssignments)
        .where(and(eq(shelterAssignments.shelterId, shelterId), eq(shelterAssignments.orgId, orgId)));

      if (occupants.length >= (shelter.maxOccupants ?? 1)) {
        throw new ConflictError("Shelter is at capacity");
      }

      // Check for existing assignment
      const existing = await db.query.shelterAssignments.findFirst({
        where: and(
          eq(shelterAssignments.shelterId, shelterId),
          eq(shelterAssignments.userId, userId),
          eq(shelterAssignments.orgId, orgId),
        ),
        columns: { id: true },
      });

      if (existing) throw new ConflictError("Already assigned to this shelter");

      // Create pending assignment
      await db.insert(shelterAssignments).values({
        shelterId,
        userId,
        isOwner: false,
        status: "pending",
        orgId,
      });

      // Send confirmation email to owner
      const [owner, requester] = await Promise.all([
        db.query.profiles.findFirst({
          where: and(eq(profiles.id, shelter.ownerUserId), eq(profiles.orgId, orgId)),
          columns: { email: true, firstName: true },
        }),
        db.query.profiles.findFirst({
          where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
          columns: { name: true },
        }),
      ]);

      if (owner?.email) {
        const { createShelterInviteToken } = await import("@/lib/tokens/shelter-invite");
        const { sendEmail } = await import("@/lib/email/client");
        const { ShelterJoinRequestEmail } = await import("@/lib/email/templates/shelter-join-request");

        const token = createShelterInviteToken({ shelterId, requesterId: userId, orgId });
        const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://app.playaos.app";
        const confirmUrl = `${baseUrl}/confirm/shelter/${token}`;

        await sendEmail({
          to: owner.email,
          subject: `${requester?.name ?? "A camper"} wants to join your shelter`,
          react: ShelterJoinRequestEmail({
            ownerFirstName: owner.firstName ?? "there",
            requesterName: requester?.name ?? "A camper",
            shelterName: shelter.name,
            confirmUrl,
          }),
          memberId: shelter.ownerUserId,
          emailType: "shelter_join_request",
          orgId,
        }),
      }

      // Mark wizard done — pending is enough to close the gate
      await upsertCampYear(userId, currentYear, orgId, { shelterWizardDone: true });

      invalidate.memberProfile();
      invalidate.memberShelter();
    },
    { action: "requestToJoinShelter" },
  );
}
```

**Step 3: Run tests**

Run: `pnpm test -- src/app/(app)/(portal)/member/onboarding/actions.test.ts`

**Step 4: Commit**

```bash
git add "src/app/(app)/(portal)/member/onboarding/actions.ts" "src/app/(app)/(portal)/member/onboarding/actions.test.ts"
git commit -m "feat(PLA-66): add requestToJoinShelter action with email notification"
```

---

## Task 4: Shelter Search Form Component (PLA-66)

**Files:**
- Create: `src/app/(app)/(portal)/member/onboarding/shelter-search-form.tsx`
- Modify: `src/app/(app)/(portal)/member/onboarding/shelter-wizard.tsx` — wire sharing path to new form

**Context:** When the member selects "I'm sharing with another camper," the wizard now shows a search form. The member searches for shelters by camper name (reuses the existing `/api/member/directory` endpoint for member search, then queries shelters by owner). After selecting a shelter, they click "Request to Join." On success, show "Request sent — the owner will be notified" and call `router.refresh()`.

**Step 1: Create the shelter search API endpoint**

Create `src/app/api/member/shelter/search/route.ts`:

```typescript
import type { NextRequest } from "next/server";

import { and, eq, ilike, or } from "drizzle-orm";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { profiles, shelterAssignments, shelters } from "@/lib/drizzle/schema/schema";

/**
 * GET /api/member/shelter/search?q=query
 * Search shelters by owner name or shelter name for the current year.
 * Returns shelters with available capacity.
 */
export async function GET(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  const q = new URL(request.url).searchParams.get("q")?.trim();
  if (!q || q.length < 2) return apiSuccess({ shelters: [] });

  const currentYear = new Date().getFullYear();
  const orgId = user.orgId;

  const results = await db
    .select({
      id: shelters.id,
      name: shelters.name,
      shelterType: shelters.shelterType,
      maxOccupants: shelters.maxOccupants,
      ownerName: profiles.name,
    })
    .from(shelters)
    .innerJoin(profiles, and(eq(shelters.ownerUserId, profiles.id), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(shelters.orgId, orgId),
        eq(shelters.year, currentYear),
        or(ilike(shelters.name, `%${q}%`), ilike(profiles.name, `%${q}%`)),
      ),
    )
    .limit(10);

  // Filter to shelters with available capacity
  const withCapacity = await Promise.all(
    results.map(async (s) => {
      const assignments = await db
        .select({ id: shelterAssignments.id })
        .from(shelterAssignments)
        .where(and(eq(shelterAssignments.shelterId, s.id), eq(shelterAssignments.orgId, orgId)));
      const available = (s.maxOccupants ?? 1) - assignments.length;
      return available > 0 ? { ...s, spotsAvailable: available } : null;
    }),
  );

  return apiSuccess({ shelters: withCapacity.filter(Boolean) });
}
```

**Step 2: Create the shelter search form component**

```tsx
// src/app/(app)/(portal)/member/onboarding/shelter-search-form.tsx
"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "@clerk/nextjs";

import type { Result } from "@/lib/errors/result";

interface ShelterResult {
  id: string;
  name: string | null;
  shelterType: string;
  ownerName: string | null;
  spotsAvailable: number;
}

interface ShelterSearchFormProps {
  actions: {
    requestToJoinShelter: (shelterId: string) => Promise<Result<void>>;
  };
  onBack: () => void;
}

export function ShelterSearchForm({ actions, onBack }: ShelterSearchFormProps) {
  const { getToken } = useAuth();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ShelterResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(null);

  const search = useCallback(
    async (q: string) => {
      if (q.length < 2) {
        setResults([]);
        return;
      }
      setIsSearching(true);
      try {
        const token = await getToken();
        const res = await fetch(`/api/member/shelter/search?q=${encodeURIComponent(q)}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (res.ok) {
          const data = await res.json();
          setResults(data.shelters ?? []);
        }
      } finally {
        setIsSearching(false);
      }
    },
    [getToken],
  );

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => search(query), 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, search]);

  async function handleJoin(shelterId: string) {
    setIsSubmitting(true);
    setError(null);
    const result = await actions.requestToJoinShelter(shelterId);
    if (result.success) {
      setSuccess(true);
    } else {
      setError(result.error ?? "Something went wrong");
      setIsSubmitting(false);
    }
  }

  if (success) {
    return (
      <div className="w-full max-w-lg space-y-6 text-center">
        <div className="text-5xl">📨</div>
        <h2 className="font-bold text-2xl">Request Sent!</h2>
        <p className="text-base-content/60">
          The shelter owner has been notified and will confirm your spot. You can continue setting up your camp profile
          in the meantime.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-lg space-y-6">
      <div>
        <h2 className="font-bold text-2xl">Find a Shelter to Join</h2>
        <p className="mt-2 text-base-content/60">Search by camper name or shelter name.</p>
      </div>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="shelter-search">
          Search
        </label>
        <input
          id="shelter-search"
          type="text"
          placeholder="Type a name..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="input input-bordered w-full"
          autoFocus
        />
      </fieldset>

      {error && (
        <div className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}

      {isSearching && (
        <div className="flex justify-center py-4">
          <span className="loading loading-spinner" />
        </div>
      )}

      {!isSearching && results.length > 0 && (
        <div className="space-y-2">
          {results.map((s) => (
            <div key={s.id} className="flex items-center justify-between rounded-lg border border-base-300 p-4">
              <div>
                <p className="font-semibold">{s.name || s.shelterType}</p>
                <p className="text-base-content/60 text-sm">
                  Owned by {s.ownerName ?? "Unknown"} · {s.spotsAvailable} spot{s.spotsAvailable !== 1 ? "s" : ""}{" "}
                  available
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={isSubmitting}
                onClick={() => handleJoin(s.id)}
              >
                {isSubmitting ? <span className="loading loading-spinner loading-xs" /> : "Request to Join"}
              </button>
            </div>
          ))}
        </div>
      )}

      {!isSearching && query.length >= 2 && results.length === 0 && (
        <p className="py-4 text-center text-base-content/60 text-sm">No shelters found matching "{query}"</p>
      )}

      <button type="button" className="btn btn-ghost" onClick={onBack}>
        ← Back
      </button>
    </div>
  );
}
```

**Step 3: Wire into shelter wizard**

In `shelter-wizard.tsx`:
1. Add `"sharing"` to the `Step` type: `type Step = "select" | "tent" | "rv" | "sharing";`
2. Import `ShelterSearchForm`
3. In `handleSelect`, change the sharing path from calling `markShelterWizardDone` to `setStep("sharing")`
4. Add a new `if (step === "sharing")` block that renders `<ShelterSearchForm>`
5. Add `requestToJoinShelter` to the `ShelterWizardActions` interface
6. Pass it through from layout

**Step 4: Update the layout to pass the new action**

In `src/app/(app)/(portal)/member/layout.tsx`:
1. Import `requestToJoinShelter` from onboarding actions
2. Add it to the `actions` prop on `<ShelterWizard>`

**Step 5: Commit**

```bash
git add src/app/api/member/shelter/search/route.ts \
  "src/app/(app)/(portal)/member/onboarding/shelter-search-form.tsx" \
  "src/app/(app)/(portal)/member/onboarding/shelter-wizard.tsx" \
  "src/app/(app)/(portal)/member/layout.tsx"
git commit -m "feat(PLA-66): add shelter search + join request UI in wizard sharing path"
```

---

## Task 5: Public Shelter Confirm Page (PLA-66)

**Files:**
- Create: `src/app/(app)/(public)/confirm/shelter/[token]/page.tsx`
- Create: `src/app/(app)/(public)/confirm/shelter/[token]/actions.ts`

**Context:** A public page (no login required) where the shelter owner confirms or declines a join request. The token is verified server-side, and the page shows the requester name + shelter name with confirm/decline buttons.

**Step 1: Create the server actions**

```typescript
// src/app/(app)/(public)/confirm/shelter/[token]/actions.ts
"use server";

import { and, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { memberCampYears, shelterAssignments } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors";
import { verifyShelterInviteToken } from "@/lib/tokens/shelter-invite";

export async function confirmShelterJoinRequest(token: string) {
  return withErrorHandling(
    async () => {
      const payload = verifyShelterInviteToken(token);
      if (!payload) throw new Error("Invalid or expired confirmation link");

      const { shelterId, requesterId, orgId } = payload;

      // Update assignment status to confirmed
      const result = await db
        .update(shelterAssignments)
        .set({ status: "confirmed" })
        .where(
          and(
            eq(shelterAssignments.shelterId, shelterId),
            eq(shelterAssignments.userId, requesterId),
            eq(shelterAssignments.orgId, orgId),
            eq(shelterAssignments.status, "pending"),
          ),
        )
        .returning({ id: shelterAssignments.id });

      if (result.length === 0) {
        throw new Error("Join request not found or already processed");
      }

      // Mark shelter wizard done for the requester
      const currentYear = new Date().getFullYear();
      await db
        .update(memberCampYears)
        .set({ shelterWizardDone: true })
        .where(
          and(
            eq(memberCampYears.userId, requesterId),
            eq(memberCampYears.year, currentYear),
            eq(memberCampYears.orgId, orgId),
          ),
        );
    },
    { action: "confirmShelterJoinRequest" },
  );
}

export async function declineShelterJoinRequest(token: string) {
  return withErrorHandling(
    async () => {
      const payload = verifyShelterInviteToken(token);
      if (!payload) throw new Error("Invalid or expired confirmation link");

      const { shelterId, requesterId, orgId } = payload;

      await db
        .delete(shelterAssignments)
        .where(
          and(
            eq(shelterAssignments.shelterId, shelterId),
            eq(shelterAssignments.userId, requesterId),
            eq(shelterAssignments.orgId, orgId),
            eq(shelterAssignments.status, "pending"),
          ),
        );
    },
    { action: "declineShelterJoinRequest" },
  );
}
```

**Step 2: Create the public confirm page**

```tsx
// src/app/(app)/(public)/confirm/shelter/[token]/page.tsx
import { and, eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles, shelters } from "@/lib/drizzle/schema/schema";
import { verifyShelterInviteToken } from "@/lib/tokens/shelter-invite";

import { ShelterConfirmClient } from "./client";

interface PageProps {
  params: Promise<{ token: string }>;
}

export default async function ShelterConfirmPage({ params }: PageProps) {
  const { token } = await params;
  const payload = verifyShelterInviteToken(token);

  if (!payload) {
    return (
      <div className="mx-auto max-w-md space-y-4 text-center">
        <h1 className="font-bold text-2xl">Invalid or Expired Link</h1>
        <p className="text-base-content/60">This confirmation link is no longer valid. It may have expired or already been used.</p>
      </div>
    );
  }

  const [shelter, requester] = await Promise.all([
    db.query.shelters.findFirst({
      where: and(eq(shelters.id, payload.shelterId), eq(shelters.orgId, payload.orgId)),
      columns: { name: true, shelterType: true },
    }),
    db.query.profiles.findFirst({
      where: and(eq(profiles.id, payload.requesterId), eq(profiles.orgId, payload.orgId)),
      columns: { name: true },
    }),
  ]);

  return (
    <ShelterConfirmClient
      token={token}
      requesterName={requester?.name ?? "A camper"}
      shelterName={shelter?.name ?? shelter?.shelterType ?? "your shelter"}
    />
  );
}
```

**Step 3: Create the client component**

```tsx
// src/app/(app)/(public)/confirm/shelter/[token]/client.tsx
"use client";

import { useState } from "react";

import { confirmShelterJoinRequest, declineShelterJoinRequest } from "./actions";

interface ShelterConfirmClientProps {
  token: string;
  requesterName: string;
  shelterName: string;
}

export function ShelterConfirmClient({ token, requesterName, shelterName }: ShelterConfirmClientProps) {
  const [status, setStatus] = useState<"idle" | "confirming" | "declining" | "confirmed" | "declined">("idle");
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    setStatus("confirming");
    setError(null);
    const result = await confirmShelterJoinRequest(token);
    if (result.success) {
      setStatus("confirmed");
    } else {
      setError(result.error ?? "Something went wrong");
      setStatus("idle");
    }
  }

  async function handleDecline() {
    setStatus("declining");
    setError(null);
    const result = await declineShelterJoinRequest(token);
    if (result.success) {
      setStatus("declined");
    } else {
      setError(result.error ?? "Something went wrong");
      setStatus("idle");
    }
  }

  if (status === "confirmed") {
    return (
      <div className="mx-auto max-w-md space-y-4 text-center">
        <div className="text-5xl">✅</div>
        <h1 className="font-bold text-2xl">Confirmed!</h1>
        <p className="text-base-content/60">
          <strong>{requesterName}</strong> has been added to <strong>{shelterName}</strong>.
        </p>
      </div>
    );
  }

  if (status === "declined") {
    return (
      <div className="mx-auto max-w-md space-y-4 text-center">
        <div className="text-5xl">❌</div>
        <h1 className="font-bold text-2xl">Declined</h1>
        <p className="text-base-content/60">The join request has been declined.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-6 text-center">
      <h1 className="font-bold text-2xl">Shelter Join Request</h1>
      <p className="text-base-content/60">
        <strong>{requesterName}</strong> has requested to join <strong>{shelterName}</strong>.
      </p>

      {error && (
        <div className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}

      <div className="flex justify-center gap-4">
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleConfirm}
          disabled={status !== "idle"}
        >
          {status === "confirming" ? <span className="loading loading-spinner loading-sm" /> : "Confirm"}
        </button>
        <button
          type="button"
          className="btn btn-outline"
          onClick={handleDecline}
          disabled={status !== "idle"}
        >
          {status === "declining" ? <span className="loading loading-spinner loading-sm" /> : "Decline"}
        </button>
      </div>
    </div>
  );
}
```

**Step 4: Commit**

```bash
git add "src/app/(app)/(public)/confirm/shelter/"
git commit -m "feat(PLA-66): add public shelter confirm/decline page with token verification"
```

---

## Task 6: Add TOKEN_SECRET to .env.local.example (PLA-66)

**Files:**
- Modify: `.env.local.example` (or `.env.example` — whichever exists)

**Step 1: Add the env var**

Add this line:
```
# Shelter invite token signing (generate with: openssl rand -hex 32)
TOKEN_SECRET=
```

**Step 2: Commit**

```bash
git add .env.local.example
git commit -m "docs(PLA-66): document TOKEN_SECRET env var"
```

---

## Task 7: Camp List Stub (PLA-67)

**Files:**
- Create: `src/lib/camp-list/client.ts`
- Modify: `src/app/(app)/(portal)/member/onboarding/tent-shelter-form.tsx` — add "list space" checkbox
- Modify: `src/app/(app)/(portal)/member/onboarding/rv-shelter-form.tsx` — add "list space" checkbox + asking price

**Context:** When a shelter owner checks "I have space available," a stub function is called that logs a warning and returns a placeholder URL. The real Camp List API will be wired up separately.

**Step 1: Create the Camp List stub**

```typescript
// src/lib/camp-list/client.ts
import { logInfo } from "@/lib/errors/logger";

export interface CampListListingInput {
  shelterType: string;
  shelterName: string | null;
  capacity: number;
  askingPrice?: number | null;
  notes?: string | null;
}

export interface CampListListingResult {
  listingId: string;
  shareUrl: string;
}

export async function createCampListShelterListing(input: CampListListingInput): Promise<CampListListingResult> {
  logInfo("[Camp List] stub — API not yet connected", { extra: input });
  return {
    listingId: "stub",
    shareUrl: "https://camp-list.example.com/housing/stub",
  };
}
```

**Step 2: Add "list space" checkbox to tent form**

In `tent-shelter-form.tsx`, add:
- A `listSpace` boolean state
- A checkbox: "I have space available for others"
- After successful shelter creation, if `listSpace` is true, call `createCampListShelterListing` and show the share URL

**Step 3: Add "list space" checkbox + asking price to RV form**

In `rv-shelter-form.tsx`, add:
- A `listSpace` boolean state
- A checkbox: "I have space available for others"
- A conditional `askingPrice` number input (only shown when `listSpace` is true)
- After successful RV shelter creation, if `listSpace` is true, call `createCampListShelterListing` with the asking price

**Step 4: Commit**

```bash
git add src/lib/camp-list/client.ts \
  "src/app/(app)/(portal)/member/onboarding/tent-shelter-form.tsx" \
  "src/app/(app)/(portal)/member/onboarding/rv-shelter-form.tsx"
git commit -m "feat(PLA-67): add Camp List stub and 'list space' checkbox to shelter forms"
```

---

## Task 8: Admin Members List — Attendance + Shelter Columns (PLA-68)

**Files:**
- Modify: `src/app/api/admin/members/route.ts` — add `attendanceResponse` and `shelterStatus` to response
- Modify: `src/app/(app)/(portal)/admin/members/use-members-query.ts` — add new fields to `MemberRow`
- Modify: `src/app/(app)/(portal)/admin/members/members-table.tsx` — add two new columns

**Context:** The admin members API already joins `memberCampYears` for the `attending` filter. We extend it to always return `attendanceResponse` and derive `shelterStatus` from `shelterAssignments` + `shelterWizardDone`.

**Step 1: Extend the API response**

In `src/app/api/admin/members/route.ts`:
1. Query `memberCampYears` for all returned member IDs to get `attendanceResponse` and `shelterWizardDone`
2. Query `shelterAssignments` for all returned member IDs to get shelter assignment status
3. Add `attendanceResponse` and `shelterStatus` to the transformed response

`shelterStatus` derivation:
- Has confirmed assignment → `"set_up"`
- Has pending assignment → `"pending"`
- `shelterWizardDone` but no assignment → `"not_set_up"` (chose undecided/sharing)
- No data → `null`

**Step 2: Extend MemberRow type**

In `use-members-query.ts`, add:
```typescript
attendanceResponse: string | null; // "attending" | "not_attending" | "undecided" | null
shelterStatus: string | null; // "set_up" | "pending" | "not_set_up" | null
```

**Step 3: Add table columns**

In `members-table.tsx`, replace the existing `isAttendingThisYear` column with:

```typescript
{
  accessorKey: "attendanceResponse",
  header: "Attending?",
  enableSorting: false,
  cell: ({ row }) => {
    const r = row.original.attendanceResponse;
    if (!r) return <span className="text-base-content/40">—</span>;
    if (r === "attending") return <span className="text-success">✓ Attending</span>;
    if (r === "not_attending") return <span className="text-error">✗ Not attending</span>;
    return <span className="text-warning">? Undecided</span>;
  },
},
{
  accessorKey: "shelterStatus",
  header: "Shelter",
  enableSorting: false,
  cell: ({ row }) => {
    const s = row.original.shelterStatus;
    if (!s) return <span className="text-base-content/40">—</span>;
    if (s === "set_up") return <span className="text-success">✓ Set up</span>;
    if (s === "pending") return <span className="text-warning">Pending join</span>;
    return <span className="text-base-content/60">Not set up</span>;
  },
},
```

**Step 4: Commit**

```bash
git add src/app/api/admin/members/route.ts \
  "src/app/(app)/(portal)/admin/members/use-members-query.ts" \
  "src/app/(app)/(portal)/admin/members/members-table.tsx"
git commit -m "feat(PLA-68): add attendance response and shelter status columns to admin members list"
```

---

## Task 9: E2E Smoke Tests — Onboarding Gates (PLA-69)

**Files:**
- Create: `e2e/smoke/member-onboarding.spec.ts`
- Possibly modify: `e2e/fixtures/auth-fixtures.ts` — add `member_no_onboarding` fixture

**Context:** Smoke tests for the onboarding gate sequence. These verify the gates render and basic interactions work. Use `page.getByRole("main")` scoped selectors per project conventions.

**Step 1: Check existing E2E setup**

Examine `e2e/` directory structure and existing auth fixtures to understand the test patterns. Run: `ls -la e2e/` and `cat e2e/fixtures/auth-fixtures.ts`

**Step 2: Create the smoke test file**

```typescript
// e2e/smoke/member-onboarding.spec.ts
import { expect, test } from "@playwright/test";

test.describe("Member Onboarding Gates", () => {
  test("password gate renders for magic-link user", async ({ page }) => {
    // Login as member_no_onboarding fixture
    // Navigate to /member/dashboard
    // Expect to see password gate content within main
    const main = page.getByRole("main");
    await expect(main.getByText("Set a Password")).toBeVisible();
  });

  test("skipping password gate advances to attendance", async ({ page }) => {
    const main = page.getByRole("main");
    // Click skip button
    await main.getByRole("button", { name: /skip/i }).click();
    // Should now see attendance gate
    await expect(main.getByText("Are you coming")).toBeVisible();
  });

  test("shelter wizard renders after earlier gates complete", async ({ page }) => {
    // Login as member with password/attendance/docs/profile done but no shelter
    const main = page.getByRole("main");
    await expect(main.getByText("Where are you sleeping")).toBeVisible();
  });

  test("choosing undecided on shelter reaches dashboard", async ({ page }) => {
    const main = page.getByRole("main");
    await main.getByRole("button", { name: /haven.t decided/i }).click();
    // Should reach the dashboard
    await expect(main.getByText("Dashboard")).toBeVisible();
  });
});
```

**Step 3: Add test fixtures as needed**

Follow existing patterns in `e2e/fixtures/auth-fixtures.ts`.

**Step 4: Run the tests**

Run: `pnpm test:e2e -- e2e/smoke/member-onboarding.spec.ts`

**Step 5: Commit**

```bash
git add e2e/
git commit -m "test(PLA-69): add E2E smoke tests for member onboarding gates"
```

---

## Execution Order

Tasks 1-6 are PLA-66 (shelter join path) — do them sequentially.
Task 7 is PLA-67 (Camp List stub) — independent, can run after Task 4.
Task 8 is PLA-68 (admin columns) — fully independent.
Task 9 is PLA-69 (E2E tests) — do last, after all features are implemented.

```
Task 1 → Task 2 → Task 3 → Task 4 → Task 5 → Task 6
                                  ↘ Task 7
Task 8 (independent)
Task 9 (after all others)
```
