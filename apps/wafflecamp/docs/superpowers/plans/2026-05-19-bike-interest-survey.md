# Bike Interest Survey Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Surface camper bike-rental interest on `/admin/bikes` and drive completion among RSVP'd members via a hard-gate modal-on-login plus a shareable `/member/bike-interest` survey page. Reuse existing `member_camp_years.wants_bike_rental` and `bike_type_preference` columns — no schema changes.

**Architecture:** Three new UI surfaces (member survey page, modal-on-login gate, admin section card) plus one new server action (admin nudge). All state lives in existing `member_camp_years` columns; new code reuses the existing `upsertCampYear` query helper, `withErrorHandling`/`Result<T>` action wrapper, and `invalidate.*` cache helpers.

**Tech Stack:** Next.js App Router, Supabase (Postgres + auth), TanStack Form, Zod, DaisyUI + Tailwind, Vitest, Playwright, Resend (email), Expo Push (mobile).

**Reference spec:** `docs/superpowers/specs/2026-05-18-bike-interest-design.md`

---

## File Map

**Create (new files):**
- `src/lib/queries/bike-interest.ts` — admin-side read helpers
- `src/lib/queries/bike-interest.test.ts`
- `src/app/(portal)/member/bike-interest/actions.ts` — `submitBikeInterest`
- `src/app/(portal)/member/bike-interest/actions.test.ts`
- `src/app/(portal)/member/bike-interest/bike-interest-form.tsx` — shared form (used by page + modal)
- `src/app/(portal)/member/bike-interest/bike-interest-form.test.tsx`
- `src/app/(portal)/member/bike-interest/page.tsx` — survey page
- `src/app/(portal)/member/bike-interest/page.test.tsx`
- `src/components/bike-interest-modal/bike-interest-modal.tsx` — client dialog
- `src/components/bike-interest-modal/bike-interest-modal.test.tsx`
- `src/components/bike-interest-modal/gate.tsx` — server wrapper that decides whether to render
- `src/components/bike-interest-modal/gate.test.tsx`
- `src/app/(portal)/admin/bikes/bike-interest-section.tsx` — admin display card
- `src/app/(portal)/admin/bikes/bike-interest-section.test.tsx`
- `src/app/(portal)/admin/bikes/all-responses/page.tsx` — admin full table
- `e2e/bike-interest-modal.spec.ts`
- `e2e/bike-interest-survey-page.spec.ts`
- `e2e/admin-bike-interest-nudge.spec.ts`

**Modify:**
- `src/lib/cache/invalidate.ts` — add `bikeInterest()`
- `src/app/(portal)/member/layout.tsx` — render `<BikeInterestModalGate />`
- `src/app/(portal)/admin/bikes/page.tsx` — query + render `<BikeInterestSection>`
- `src/app/(portal)/admin/bikes/actions.ts` — add `nudgeUnansweredBikeInterest`
- `src/app/(portal)/admin/bikes/actions.test.ts` — add nudge tests
- `supabase/seed.sql` (or appropriate seed file) — add seeded bike-interest rows for E2E

---

## Task 1: Add `invalidate.bikeInterest` cache helper

**Files:**
- Modify: `src/lib/cache/invalidate.ts`

- [ ] **Step 1: Add the helper**

Insert this after the existing `memberBikes` line in `src/lib/cache/invalidate.ts`:

```ts
  bikeInterest: () => {
    revalidatePath("/member/bike-interest");
    revalidatePath("/member");
    revalidatePath("/admin/bikes");
    revalidatePath("/admin/bikes/all-responses");
  },
```

- [ ] **Step 2: Type-check passes**

Run: `pnpm tsc --noEmit --pretty false`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add src/lib/cache/invalidate.ts
git commit -m "feat(cache): add bikeInterest invalidate helper"
```

---

## Task 2: Bike-interest query helpers

**Files:**
- Create: `src/lib/queries/bike-interest.ts`
- Test: `src/lib/queries/bike-interest.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/lib/queries/bike-interest.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getCurrentYearBikeInterest, listBikeInterestForYear } from "./bike-interest";

const mockMaybeSingle = vi.fn();
const mockSelect = vi.fn();

const supabaseStub = {
  from: vi.fn(() => ({
    select: mockSelect,
  })),
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getCurrentYearBikeInterest", () => {
  it("returns row when present", async () => {
    mockSelect.mockReturnValue({
      eq: () => ({
        eq: () => ({ maybeSingle: mockMaybeSingle }),
      }),
    });
    mockMaybeSingle.mockResolvedValue({
      data: { wants_bike_rental: true, bike_type_preference: "ebike" },
      error: null,
    });

    const result = await getCurrentYearBikeInterest(supabaseStub as never, "user-1", 2026);
    expect(result).toEqual({ wants_bike_rental: true, bike_type_preference: "ebike" });
  });

  it("returns null when row missing", async () => {
    mockSelect.mockReturnValue({
      eq: () => ({
        eq: () => ({ maybeSingle: mockMaybeSingle }),
      }),
    });
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });

    const result = await getCurrentYearBikeInterest(supabaseStub as never, "user-1", 2026);
    expect(result).toBeNull();
  });

  it("throws on db error", async () => {
    mockSelect.mockReturnValue({
      eq: () => ({
        eq: () => ({ maybeSingle: mockMaybeSingle }),
      }),
    });
    mockMaybeSingle.mockResolvedValue({ data: null, error: { message: "boom" } });

    await expect(getCurrentYearBikeInterest(supabaseStub as never, "user-1", 2026)).rejects.toThrow("boom");
  });
});

describe("listBikeInterestForYear", () => {
  it("returns joined rows sorted by arrival_date NULLS LAST, name", async () => {
    const rows = [
      { user_id: "a", wants_bike_rental: true, bike_type_preference: "ebike", arrival_date: "2026-08-24", profiles: { name: "Alex", email: "a@x" } },
      { user_id: "b", wants_bike_rental: null, bike_type_preference: null, arrival_date: null, profiles: { name: "Bea", email: "b@x" } },
    ];
    const eq = vi.fn().mockResolvedValue({ data: rows, error: null });
    mockSelect.mockReturnValue({ eq });

    const result = await listBikeInterestForYear(supabaseStub as never, 2026);
    expect(result).toEqual(rows);
    expect(eq).toHaveBeenCalledWith("year", 2026);
  });
});
```

- [ ] **Step 2: Run tests — they should fail**

Run: `pnpm test -- src/lib/queries/bike-interest.test.ts --run`
Expected: FAIL — `Cannot find module './bike-interest'`.

- [ ] **Step 3: Implement**

Create `src/lib/queries/bike-interest.ts`:

```ts
import type { SupabaseClient } from "@supabase/supabase-js";

export interface BikeInterestRow {
  user_id: string;
  wants_bike_rental: boolean | null;
  bike_type_preference: string | null;
  arrival_date: string | null;
  attendance_response: string | null;
  profiles: { name: string | null; email: string | null } | null;
}

/** Fetch a single member's current-year bike-interest fields. Returns null if no row exists. */
export async function getCurrentYearBikeInterest(
  supabase: SupabaseClient,
  userId: string,
  year: number,
): Promise<{ wants_bike_rental: boolean | null; bike_type_preference: string | null } | null> {
  const { data, error } = await supabase
    .from("member_camp_years")
    .select("wants_bike_rental, bike_type_preference")
    .eq("user_id", userId)
    .eq("year", year)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data ?? null;
}

/** List all member_camp_years rows for a given year with profile join, for admin display. */
export async function listBikeInterestForYear(
  supabase: SupabaseClient,
  year: number,
): Promise<BikeInterestRow[]> {
  const { data, error } = await supabase
    .from("member_camp_years")
    .select(`
      user_id,
      wants_bike_rental,
      bike_type_preference,
      arrival_date,
      attendance_response,
      profiles!member_camp_years_user_id_fkey(name, email)
    `)
    .eq("year", year);

  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as BikeInterestRow[];
}
```

- [ ] **Step 4: Run tests — they should pass**

Run: `pnpm test -- src/lib/queries/bike-interest.test.ts --run`
Expected: 4 passed.

- [ ] **Step 5: Lint + type-check**

Run: `npx biome check --write src/lib/queries/bike-interest.ts src/lib/queries/bike-interest.test.ts && pnpm tsc --noEmit --pretty false`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/lib/queries/bike-interest.ts src/lib/queries/bike-interest.test.ts
git commit -m "feat(queries): add bike-interest read helpers"
```

---

## Task 3: `submitBikeInterest` server action

**Files:**
- Create: `src/app/(portal)/member/bike-interest/actions.ts`
- Test: `src/app/(portal)/member/bike-interest/actions.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `src/app/(portal)/member/bike-interest/actions.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

const mockGetUser = vi.fn();
const mockUpsert = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser },
      from: vi.fn(() => ({ upsert: mockUpsert })),
    }),
  ),
}));

import { submitBikeInterest } from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mockUpsert.mockResolvedValue({ error: null });
});

describe("submitBikeInterest", () => {
  it("upserts wants=true with ebike preference", async () => {
    const result = await submitBikeInterest({ wants_bike_rental: true, bike_type_preference: "ebike" });
    expect(result.ok).toBe(true);
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-1",
        wants_bike_rental: true,
        bike_type_preference: "ebike",
      }),
      expect.objectContaining({ onConflict: "user_id,year" }),
    );
  });

  it("upserts wants=false and clears type preference", async () => {
    const result = await submitBikeInterest({ wants_bike_rental: false });
    expect(result.ok).toBe(true);
    const callArg = mockUpsert.mock.calls[0][0];
    expect(callArg.wants_bike_rental).toBe(false);
    expect(callArg.bike_type_preference).toBeNull();
  });

  it("rejects wants=true without type preference", async () => {
    const result = await submitBikeInterest({ wants_bike_rental: true });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("VALIDATION");
    }
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("rejects wants=false with type preference", async () => {
    const result = await submitBikeInterest({ wants_bike_rental: false, bike_type_preference: "ebike" });
    expect(result.ok).toBe(false);
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("returns AUTH error when not signed in", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    const result = await submitBikeInterest({ wants_bike_rental: true, bike_type_preference: "pedal" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("AUTH");
    }
  });

  it("returns DATABASE error on upsert failure", async () => {
    mockUpsert.mockResolvedValue({ error: { message: "boom" } });
    const result = await submitBikeInterest({ wants_bike_rental: true, bike_type_preference: "pedal" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("DATABASE");
    }
  });
});
```

- [ ] **Step 2: Run tests — they should fail**

Run: `pnpm test -- src/app/\(portal\)/member/bike-interest/actions.test.ts --run`
Expected: FAIL — `Cannot find module './actions'`.

- [ ] **Step 3: Implement the action**

Create `src/app/(portal)/member/bike-interest/actions.ts`:

```ts
"use server";

import { z } from "zod";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { upsertCampYear } from "@/lib/queries/camp-years";
import { createClient } from "@/lib/supabase/server";

const bikeInterestSchema = z
  .object({
    wants_bike_rental: z.boolean(),
    bike_type_preference: z.enum(["ebike", "pedal"]).optional(),
  })
  .refine((d) => !(d.wants_bike_rental === true && !d.bike_type_preference), {
    message: "Pick ebike or pedal when you want a bike rental",
    path: ["bike_type_preference"],
  })
  .refine((d) => !(d.wants_bike_rental === false && d.bike_type_preference), {
    message: "Bike type preference must be empty when wants_bike_rental is false",
    path: ["bike_type_preference"],
  });

export type BikeInterestInput = z.infer<typeof bikeInterestSchema>;

export async function submitBikeInterest(input: BikeInterestInput): Promise<Result<{ year: number }>> {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const parsed = bikeInterestSchema.parse(input);

      const supabase = await createClient();
      const year = new Date().getFullYear();

      const { error } = await upsertCampYear(supabase, user.id, year, {
        wants_bike_rental: parsed.wants_bike_rental,
        bike_type_preference: parsed.wants_bike_rental ? parsed.bike_type_preference : null,
      });
      if (error) throw new Error(error.message);

      invalidate.bikeInterest();
      return { year };
    },
    { action: "submitBikeInterest" },
  );
}
```

- [ ] **Step 4: Run tests — they should pass**

Run: `pnpm test -- src/app/\(portal\)/member/bike-interest/actions.test.ts --run`
Expected: 6 passed.

- [ ] **Step 5: Lint + type-check**

Run: `npx biome check --write src/app/\(portal\)/member/bike-interest/ && pnpm tsc --noEmit --pretty false`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/app/\(portal\)/member/bike-interest/actions.ts src/app/\(portal\)/member/bike-interest/actions.test.ts
git commit -m "feat(member): submitBikeInterest server action with Zod validation"
```

---

## Task 4: `BikeInterestForm` shared component

**Files:**
- Create: `src/app/(portal)/member/bike-interest/bike-interest-form.tsx`
- Test: `src/app/(portal)/member/bike-interest/bike-interest-form.test.tsx`

- [ ] **Step 1: Write the failing tests**

Create `src/app/(portal)/member/bike-interest/bike-interest-form.test.tsx`:

```tsx
import { describe, expect, it, vi } from "vitest";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { BikeInterestForm } from "./bike-interest-form";

describe("BikeInterestForm", () => {
  it("renders Yes/No radios with neither selected initially", () => {
    render(<BikeInterestForm initial={null} actions={{ submitBikeInterest: vi.fn() }} />);
    expect(screen.getByLabelText(/yes, i.d like one/i)).not.toBeChecked();
    expect(screen.getByLabelText(/no thanks/i)).not.toBeChecked();
    expect(screen.queryByLabelText(/ebike/i)).not.toBeInTheDocument();
  });

  it("reveals type radio when Yes is selected", () => {
    render(<BikeInterestForm initial={null} actions={{ submitBikeInterest: vi.fn() }} />);
    fireEvent.click(screen.getByLabelText(/yes, i.d like one/i));
    expect(screen.getByLabelText(/ebike/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/pedal/i)).toBeInTheDocument();
  });

  it("hides and clears type when No is selected after Yes+ebike", () => {
    render(<BikeInterestForm initial={null} actions={{ submitBikeInterest: vi.fn() }} />);
    fireEvent.click(screen.getByLabelText(/yes, i.d like one/i));
    fireEvent.click(screen.getByLabelText(/ebike/i));
    fireEvent.click(screen.getByLabelText(/no thanks/i));
    expect(screen.queryByLabelText(/ebike/i)).not.toBeInTheDocument();
  });

  it("pre-fills from initial values", () => {
    render(
      <BikeInterestForm
        initial={{ wants_bike_rental: true, bike_type_preference: "pedal" }}
        actions={{ submitBikeInterest: vi.fn() }}
      />,
    );
    expect(screen.getByLabelText(/yes, i.d like one/i)).toBeChecked();
    expect(screen.getByLabelText(/pedal/i)).toBeChecked();
  });

  it("calls submitBikeInterest with right payload on submit (Yes+ebike)", async () => {
    const submitBikeInterest = vi.fn().mockResolvedValue({ ok: true, data: { year: 2026 } });
    render(<BikeInterestForm initial={null} actions={{ submitBikeInterest }} />);
    fireEvent.click(screen.getByLabelText(/yes, i.d like one/i));
    fireEvent.click(screen.getByLabelText(/ebike/i));
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => {
      expect(submitBikeInterest).toHaveBeenCalledWith({
        wants_bike_rental: true,
        bike_type_preference: "ebike",
      });
    });
  });

  it("disables submit until a Yes/No choice is made", () => {
    render(<BikeInterestForm initial={null} actions={{ submitBikeInterest: vi.fn() }} />);
    expect(screen.getByRole("button", { name: /save/i })).toBeDisabled();
  });

  it("disables submit when Yes is chosen but no type pref", () => {
    render(<BikeInterestForm initial={null} actions={{ submitBikeInterest: vi.fn() }} />);
    fireEvent.click(screen.getByLabelText(/yes, i.d like one/i));
    expect(screen.getByRole("button", { name: /save/i })).toBeDisabled();
  });
});
```

- [ ] **Step 2: Run tests — they should fail**

Run: `pnpm test -- src/app/\(portal\)/member/bike-interest/bike-interest-form.test.tsx --run`
Expected: FAIL — `Cannot find module './bike-interest-form'`.

- [ ] **Step 3: Implement the component**

Create `src/app/(portal)/member/bike-interest/bike-interest-form.tsx`:

```tsx
"use client";

import { useState } from "react";

import type { Result } from "@/lib/errors/result";

import type { BikeInterestInput } from "./actions";

export interface BikeInterestFormActions {
  submitBikeInterest: (input: BikeInterestInput) => Promise<Result<{ year: number }>>;
}

interface BikeInterestFormProps {
  initial: { wants_bike_rental: boolean | null; bike_type_preference: string | null } | null;
  actions: BikeInterestFormActions;
  onSuccess?: () => void;
}

type Wants = "yes" | "no" | null;
type BikeType = "ebike" | "pedal" | null;

const toWants = (v: boolean | null | undefined): Wants =>
  v === true ? "yes" : v === false ? "no" : null;

export function BikeInterestForm({ initial, actions, onSuccess }: BikeInterestFormProps) {
  const [wants, setWants] = useState<Wants>(toWants(initial?.wants_bike_rental));
  const [type, setType] = useState<BikeType>(
    initial?.bike_type_preference === "ebike" || initial?.bike_type_preference === "pedal"
      ? initial.bike_type_preference
      : null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid = wants === "no" || (wants === "yes" && type !== null);

  const handleWantsChange = (next: Wants) => {
    setWants(next);
    if (next === "no") setType(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSubmitting(true);
    setError(null);
    const payload: BikeInterestInput =
      wants === "yes"
        ? { wants_bike_rental: true, bike_type_preference: type as "ebike" | "pedal" }
        : { wants_bike_rental: false };
    const result = await actions.submitBikeInterest(payload);
    setSubmitting(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    onSuccess?.();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <fieldset className="fieldset">
        <legend className="fieldset-legend">Will you want a camp bike at the burn?</legend>
        <label className="label cursor-pointer gap-3 justify-start">
          <input
            type="radio"
            name="wants"
            className="radio"
            checked={wants === "yes"}
            onChange={() => handleWantsChange("yes")}
            aria-label="Yes, I'd like one"
          />
          <span>Yes, I'd like one</span>
        </label>
        <label className="label cursor-pointer gap-3 justify-start">
          <input
            type="radio"
            name="wants"
            className="radio"
            checked={wants === "no"}
            onChange={() => handleWantsChange("no")}
            aria-label="No thanks"
          />
          <span>No thanks</span>
        </label>
      </fieldset>

      {wants === "yes" && (
        <fieldset className="fieldset">
          <legend className="fieldset-legend">Which type?</legend>
          <label className="label cursor-pointer gap-3 justify-start">
            <input
              type="radio"
              name="bike_type"
              className="radio"
              checked={type === "ebike"}
              onChange={() => setType("ebike")}
              aria-label="ebike"
            />
            <span>eBike</span>
          </label>
          <label className="label cursor-pointer gap-3 justify-start">
            <input
              type="radio"
              name="bike_type"
              className="radio"
              checked={type === "pedal"}
              onChange={() => setType("pedal")}
              aria-label="pedal"
            />
            <span>Pedal</span>
          </label>
        </fieldset>
      )}

      {error && <p className="text-error text-sm">{error}</p>}

      <button type="submit" className="btn btn-primary" disabled={!valid || submitting}>
        {submitting ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
```

- [ ] **Step 4: Run tests — they should pass**

Run: `pnpm test -- src/app/\(portal\)/member/bike-interest/bike-interest-form.test.tsx --run`
Expected: 7 passed.

- [ ] **Step 5: Lint + type-check**

Run: `npx biome check --write src/app/\(portal\)/member/bike-interest/ && pnpm tsc --noEmit --pretty false`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/app/\(portal\)/member/bike-interest/bike-interest-form.tsx src/app/\(portal\)/member/bike-interest/bike-interest-form.test.tsx
git commit -m "feat(member): BikeInterestForm shared component"
```

---

## Task 5: `/member/bike-interest` survey page

**Files:**
- Create: `src/app/(portal)/member/bike-interest/page.tsx`
- Test: `src/app/(portal)/member/bike-interest/page.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `src/app/(portal)/member/bike-interest/page.test.tsx`:

```tsx
import { describe, expect, it, vi } from "vitest";

import { render, screen } from "@testing-library/react";

const mockGetUser = vi.fn();
const mockMaybeSingle = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser },
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: mockMaybeSingle })),
          })),
        })),
      })),
    }),
  ),
}));

vi.mock("./actions", () => ({ submitBikeInterest: vi.fn() }));

import MemberBikeInterestPage from "./page";

describe("MemberBikeInterestPage", () => {
  it("redirects unauthenticated users via thrown auth error", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(MemberBikeInterestPage()).rejects.toThrow();
  });

  it("renders form with no initial values when no row exists", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });

    const ui = await MemberBikeInterestPage();
    render(ui);
    expect(screen.getByText(/bike interest/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/yes, i.d like one/i)).not.toBeChecked();
    expect(screen.getByLabelText(/no thanks/i)).not.toBeChecked();
  });

  it("pre-fills form when row exists with answer", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({
      data: { wants_bike_rental: true, bike_type_preference: "ebike" },
      error: null,
    });

    const ui = await MemberBikeInterestPage();
    render(ui);
    expect(screen.getByLabelText(/yes, i.d like one/i)).toBeChecked();
    expect(screen.getByLabelText(/ebike/i)).toBeChecked();
  });
});
```

- [ ] **Step 2: Run tests — they should fail**

Run: `pnpm test -- src/app/\(portal\)/member/bike-interest/page.test.tsx --run`
Expected: FAIL — `Cannot find module './page'`.

- [ ] **Step 3: Implement the page**

Create `src/app/(portal)/member/bike-interest/page.tsx`:

```tsx
import { redirect } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { getCurrentYearBikeInterest } from "@/lib/queries/bike-interest";
import { createClient } from "@/lib/supabase/server";

import { submitBikeInterest } from "./actions";
import { BikeInterestForm, type BikeInterestFormActions } from "./bike-interest-form";

export default async function MemberBikeInterestPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirect=/member/bike-interest");

  const year = new Date().getFullYear();
  const initial = await getCurrentYearBikeInterest(supabase, user.id, year);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bike Interest"
        subtitle="Let us know if you'll want a camp bike at the burn. You can change your answer anytime."
      />
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <BikeInterestForm
            initial={initial}
            actions={{ submitBikeInterest } satisfies BikeInterestFormActions}
          />
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run tests — they should pass**

Run: `pnpm test -- src/app/\(portal\)/member/bike-interest/page.test.tsx --run`
Expected: 3 passed.

- [ ] **Step 5: Lint + type-check**

Run: `npx biome check --write src/app/\(portal\)/member/bike-interest/ && pnpm tsc --noEmit --pretty false`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/app/\(portal\)/member/bike-interest/page.tsx src/app/\(portal\)/member/bike-interest/page.test.tsx
git commit -m "feat(member): /member/bike-interest survey page"
```

---

## Task 6: `BikeInterestModal` client component

**Files:**
- Create: `src/components/bike-interest-modal/bike-interest-modal.tsx`
- Test: `src/components/bike-interest-modal/bike-interest-modal.test.tsx`

- [ ] **Step 1: Write the failing tests**

Create `src/components/bike-interest-modal/bike-interest-modal.test.tsx`:

```tsx
import { describe, expect, it, vi } from "vitest";

import { fireEvent, render, screen } from "@testing-library/react";

import { BikeInterestModal } from "./bike-interest-modal";

describe("BikeInterestModal", () => {
  it("renders the form when isOpen=true", () => {
    render(
      <BikeInterestModal
        isOpen
        initial={null}
        actions={{ submitBikeInterest: vi.fn() }}
      />,
    );
    expect(screen.getByText(/will you want a camp bike/i)).toBeInTheDocument();
  });

  it("renders nothing when isOpen=false", () => {
    const { container } = render(
      <BikeInterestModal
        isOpen={false}
        initial={null}
        actions={{ submitBikeInterest: vi.fn() }}
      />,
    );
    expect(container.querySelector("dialog")).not.toBeInTheDocument();
  });

  it("'Not now' closes locally without calling the action", () => {
    const submit = vi.fn();
    render(<BikeInterestModal isOpen initial={null} actions={{ submitBikeInterest: submit }} />);
    fireEvent.click(screen.getByRole("button", { name: /not now/i }));
    expect(submit).not.toHaveBeenCalled();
    // dialog is closed locally — the form copy should no longer be visible
    expect(screen.queryByText(/will you want a camp bike/i)).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run tests — they should fail**

Run: `pnpm test -- src/components/bike-interest-modal/bike-interest-modal.test.tsx --run`
Expected: FAIL — `Cannot find module './bike-interest-modal'`.

- [ ] **Step 3: Implement the component**

Create `src/components/bike-interest-modal/bike-interest-modal.tsx`:

```tsx
"use client";

import { useState } from "react";

import {
  BikeInterestForm,
  type BikeInterestFormActions,
} from "@/app/(portal)/member/bike-interest/bike-interest-form";

interface BikeInterestModalProps {
  isOpen: boolean;
  initial: { wants_bike_rental: boolean | null; bike_type_preference: string | null } | null;
  actions: BikeInterestFormActions;
}

export function BikeInterestModal({ isOpen, initial, actions }: BikeInterestModalProps) {
  const [dismissedLocally, setDismissedLocally] = useState(false);

  if (!isOpen || dismissedLocally) return null;

  return (
    <dialog className="modal modal-open" aria-modal="true">
      <div className="modal-box">
        <h3 className="font-semibold text-lg mb-3">Quick question about bikes</h3>
        <p className="text-sm text-base-content/70 mb-4">
          We're planning the bike fleet for this year. Will you want a camp bike when you arrive?
        </p>
        <BikeInterestForm
          initial={initial}
          actions={actions}
          onSuccess={() => setDismissedLocally(true)}
        />
        <div className="modal-action">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setDismissedLocally(true)}
          >
            Not now
          </button>
        </div>
      </div>
    </dialog>
  );
}
```

- [ ] **Step 4: Run tests — they should pass**

Run: `pnpm test -- src/components/bike-interest-modal/bike-interest-modal.test.tsx --run`
Expected: 3 passed.

- [ ] **Step 5: Lint + type-check**

Run: `npx biome check --write src/components/bike-interest-modal/ && pnpm tsc --noEmit --pretty false`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/components/bike-interest-modal/bike-interest-modal.tsx src/components/bike-interest-modal/bike-interest-modal.test.tsx
git commit -m "feat(modal): BikeInterestModal client component"
```

---

## Task 7: `BikeInterestModalGate` server wrapper

**Files:**
- Create: `src/components/bike-interest-modal/gate.tsx`
- Test: `src/components/bike-interest-modal/gate.test.tsx`

- [ ] **Step 1: Write the failing tests**

Create `src/components/bike-interest-modal/gate.test.tsx`:

```tsx
import { describe, expect, it, vi } from "vitest";

import { render } from "@testing-library/react";

const mockGetUser = vi.fn();
const mockMaybeSingle = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser },
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: mockMaybeSingle })),
          })),
        })),
      })),
    }),
  ),
}));

vi.mock("@/app/(portal)/member/bike-interest/actions", () => ({ submitBikeInterest: vi.fn() }));

vi.mock("./bike-interest-modal", () => ({
  BikeInterestModal: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div data-testid="modal-open" /> : null,
}));

import { BikeInterestModalGate } from "./gate";

describe("BikeInterestModalGate", () => {
  it("renders nothing when no user is signed in", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    const ui = await BikeInterestModalGate();
    const { queryByTestId } = render(ui);
    expect(queryByTestId("modal-open")).toBeNull();
  });

  it("renders nothing when no member_camp_years row exists for current year", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });
    const ui = await BikeInterestModalGate();
    const { queryByTestId } = render(ui);
    expect(queryByTestId("modal-open")).toBeNull();
  });

  it("renders the modal when row exists and wants_bike_rental is null", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({
      data: { wants_bike_rental: null, bike_type_preference: null },
      error: null,
    });
    const ui = await BikeInterestModalGate();
    const { getByTestId } = render(ui);
    expect(getByTestId("modal-open")).toBeInTheDocument();
  });

  it("does NOT render the modal when wants_bike_rental is already true", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({
      data: { wants_bike_rental: true, bike_type_preference: "ebike" },
      error: null,
    });
    const ui = await BikeInterestModalGate();
    const { queryByTestId } = render(ui);
    expect(queryByTestId("modal-open")).toBeNull();
  });

  it("does NOT render the modal when wants_bike_rental is false", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({
      data: { wants_bike_rental: false, bike_type_preference: null },
      error: null,
    });
    const ui = await BikeInterestModalGate();
    const { queryByTestId } = render(ui);
    expect(queryByTestId("modal-open")).toBeNull();
  });

  it("renders nothing if the query throws (graceful degradation)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({ data: null, error: { message: "boom" } });
    const ui = await BikeInterestModalGate();
    const { queryByTestId } = render(ui);
    expect(queryByTestId("modal-open")).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests — they should fail**

Run: `pnpm test -- src/components/bike-interest-modal/gate.test.tsx --run`
Expected: FAIL — `Cannot find module './gate'`.

- [ ] **Step 3: Implement the gate**

Create `src/components/bike-interest-modal/gate.tsx`:

```tsx
import { submitBikeInterest } from "@/app/(portal)/member/bike-interest/actions";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

import { BikeInterestModal } from "./bike-interest-modal";

export async function BikeInterestModalGate() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const year = new Date().getFullYear();

  try {
    const { data, error } = await supabase
      .from("member_camp_years")
      .select("wants_bike_rental, bike_type_preference")
      .eq("user_id", user.id)
      .eq("year", year)
      .maybeSingle();

    if (error) {
      logError(new Error(error.message), { action: "BikeInterestModalGate.lookup" });
      return null;
    }
    if (!data) return null;
    if (data.wants_bike_rental !== null && data.wants_bike_rental !== undefined) return null;

    return <BikeInterestModal isOpen initial={data} actions={{ submitBikeInterest }} />;
  } catch (err) {
    logError(err, { action: "BikeInterestModalGate.unexpected" });
    return null;
  }
}
```

- [ ] **Step 4: Run tests — they should pass**

Run: `pnpm test -- src/components/bike-interest-modal/gate.test.tsx --run`
Expected: 6 passed.

- [ ] **Step 5: Lint + type-check**

Run: `npx biome check --write src/components/bike-interest-modal/ && pnpm tsc --noEmit --pretty false`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/components/bike-interest-modal/gate.tsx src/components/bike-interest-modal/gate.test.tsx
git commit -m "feat(modal): server-side gate that decides whether to render the modal"
```

---

## Task 8: Wire the gate into the member portal layout

**Files:**
- Modify: `src/app/(portal)/member/layout.tsx`

- [ ] **Step 1: Inspect the existing layout file**

Run: `head -40 src/app/\(portal\)/member/layout.tsx`
Identify where children are rendered.

- [ ] **Step 2: Add the gate render**

In `src/app/(portal)/member/layout.tsx`, add at the top of the file:

```tsx
import { BikeInterestModalGate } from "@/components/bike-interest-modal/gate";
```

And in the JSX, inside the returned layout, render the gate once alongside `{children}`. Pattern:

```tsx
<>
  {children}
  <BikeInterestModalGate />
</>
```

Place it as a sibling to `{children}` inside the existing outer wrapper. The modal-open class self-positions; don't wrap in extra divs.

- [ ] **Step 3: Type-check**

Run: `pnpm tsc --noEmit --pretty false`
Expected: no errors.

- [ ] **Step 4: Manual smoke (dev server)**

Run: `pnpm dev` in a terminal.
Sign in as a seeded test member whose `member_camp_years.wants_bike_rental` for the current year is `NULL`.
Land on `/member`. Modal should appear.

Stop the dev server when done.

- [ ] **Step 5: Commit**

```bash
git add src/app/\(portal\)/member/layout.tsx
git commit -m "feat(member): render BikeInterestModalGate in portal layout"
```

---

## Task 9: `BikeInterestSection` admin component

**Files:**
- Create: `src/app/(portal)/admin/bikes/bike-interest-section.tsx`
- Test: `src/app/(portal)/admin/bikes/bike-interest-section.test.tsx`

- [ ] **Step 1: Write the failing tests**

Create `src/app/(portal)/admin/bikes/bike-interest-section.test.tsx`:

```tsx
import { describe, expect, it, vi } from "vitest";

import { render, screen } from "@testing-library/react";

import type { BikeInterestRow } from "@/lib/queries/bike-interest";

import { BikeInterestSection } from "./bike-interest-section";

const makeRow = (overrides: Partial<BikeInterestRow>): BikeInterestRow => ({
  user_id: "u",
  wants_bike_rental: null,
  bike_type_preference: null,
  arrival_date: null,
  attendance_response: null,
  profiles: { name: "Anon", email: "a@x" },
  ...overrides,
});

describe("BikeInterestSection", () => {
  it("renders zero state when no rows", () => {
    render(
      <BikeInterestSection
        year={2026}
        rows={[]}
        actions={{ nudgeUnansweredBikeInterest: vi.fn() }}
      />,
    );
    expect(screen.getByText(/0 interested/i)).toBeInTheDocument();
  });

  it("counts ebike, pedal, unanswered correctly", () => {
    const rows = [
      makeRow({ wants_bike_rental: true, bike_type_preference: "ebike", profiles: { name: "Alex", email: "a@x" } }),
      makeRow({ wants_bike_rental: true, bike_type_preference: "ebike", profiles: { name: "Jordan", email: "j@x" } }),
      makeRow({ wants_bike_rental: true, bike_type_preference: "pedal", profiles: { name: "Pat", email: "p@x" } }),
      makeRow({ wants_bike_rental: false, profiles: { name: "Sam", email: "s@x" } }),
      makeRow({ wants_bike_rental: null, profiles: { name: "Casey", email: "c@x" } }),
      makeRow({ wants_bike_rental: null, profiles: { name: "Riley", email: "r@x" } }),
    ];
    render(<BikeInterestSection year={2026} rows={rows} actions={{ nudgeUnansweredBikeInterest: vi.fn() }} />);
    expect(screen.getByText(/3 interested/i)).toBeInTheDocument();
    expect(screen.getByText(/2 ebike/i)).toBeInTheDocument();
    expect(screen.getByText(/1 pedal/i)).toBeInTheDocument();
    expect(screen.getByText(/2 unanswered/i)).toBeInTheDocument();
  });

  it("sorts top-5 by arrival_date NULLS LAST, then name asc", () => {
    const rows = [
      makeRow({ wants_bike_rental: true, bike_type_preference: "ebike", arrival_date: "2026-08-26", profiles: { name: "Zed", email: "z@x" } }),
      makeRow({ wants_bike_rental: true, bike_type_preference: "ebike", arrival_date: null, profiles: { name: "Andy", email: "a@x" } }),
      makeRow({ wants_bike_rental: true, bike_type_preference: "pedal", arrival_date: "2026-08-24", profiles: { name: "Beth", email: "b@x" } }),
    ];
    render(<BikeInterestSection year={2026} rows={rows} actions={{ nudgeUnansweredBikeInterest: vi.fn() }} />);
    const names = screen.getAllByTestId("bike-interest-name").map((el) => el.textContent);
    expect(names).toEqual(["Beth", "Zed", "Andy"]);
  });

  it("shows nudge button with count when there are unanswered", () => {
    const rows = [
      makeRow({ wants_bike_rental: null, profiles: { name: "Casey", email: "c@x" } }),
      makeRow({ wants_bike_rental: null, profiles: { name: "Riley", email: "r@x" } }),
    ];
    render(<BikeInterestSection year={2026} rows={rows} actions={{ nudgeUnansweredBikeInterest: vi.fn() }} />);
    expect(screen.getByRole("button", { name: /nudge unanswered \(2\)/i })).toBeInTheDocument();
  });

  it("hides nudge button when there are no unanswered", () => {
    const rows = [makeRow({ wants_bike_rental: true, bike_type_preference: "ebike" })];
    render(<BikeInterestSection year={2026} rows={rows} actions={{ nudgeUnansweredBikeInterest: vi.fn() }} />);
    expect(screen.queryByRole("button", { name: /nudge unanswered/i })).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run tests — they should fail**

Run: `pnpm test -- src/app/\(portal\)/admin/bikes/bike-interest-section.test.tsx --run`
Expected: FAIL — `Cannot find module './bike-interest-section'`.

- [ ] **Step 3: Implement the component**

Create `src/app/(portal)/admin/bikes/bike-interest-section.tsx`:

```tsx
"use client";

import { useState } from "react";
import Link from "next/link";

import type { Result } from "@/lib/errors/result";
import type { BikeInterestRow } from "@/lib/queries/bike-interest";

export interface BikeInterestSectionActions {
  nudgeUnansweredBikeInterest: () => Promise<Result<{ sent: number; failed: number }>>;
}

interface BikeInterestSectionProps {
  year: number;
  rows: BikeInterestRow[];
  actions: BikeInterestSectionActions;
}

const sortInterested = (a: BikeInterestRow, b: BikeInterestRow): number => {
  const aHas = a.arrival_date !== null;
  const bHas = b.arrival_date !== null;
  if (aHas && !bHas) return -1;
  if (!aHas && bHas) return 1;
  if (aHas && bHas && a.arrival_date !== b.arrival_date) {
    return (a.arrival_date ?? "") < (b.arrival_date ?? "") ? -1 : 1;
  }
  return (a.profiles?.name ?? "").localeCompare(b.profiles?.name ?? "");
};

export function BikeInterestSection({ year, rows, actions }: BikeInterestSectionProps) {
  const [nudgeStatus, setNudgeStatus] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [nudgeMessage, setNudgeMessage] = useState<string | null>(null);

  const interested = rows.filter((r) => r.wants_bike_rental === true);
  const ebike = interested.filter((r) => r.bike_type_preference === "ebike").length;
  const pedal = interested.filter((r) => r.bike_type_preference === "pedal").length;
  const unanswered = rows.filter((r) => r.wants_bike_rental === null).length;
  const topFive = [...interested].sort(sortInterested).slice(0, 5);

  const handleNudge = async () => {
    if (!confirm(`Send a reminder to ${unanswered} unanswered members?`)) return;
    setNudgeStatus("sending");
    setNudgeMessage(null);
    const result = await actions.nudgeUnansweredBikeInterest();
    if (!result.ok) {
      setNudgeStatus("error");
      setNudgeMessage(result.message);
      return;
    }
    setNudgeStatus("done");
    setNudgeMessage(`Sent ${result.data.sent}${result.data.failed > 0 ? `, ${result.data.failed} failed` : ""}`);
  };

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <h2 className="font-semibold text-lg">Bike Interest — {year}</h2>
        <p className="text-base-content/60 text-sm">
          {interested.length} of {rows.length} RSVPs interested · {unanswered} haven't answered
        </p>
      </div>
      <div className="card-body">
        <div className="flex flex-wrap gap-6">
          <Stat n={interested.length} label="interested" />
          <Stat n={ebike} label="ebike" />
          <Stat n={pedal} label="pedal" />
          <Stat n={unanswered} label="unanswered" />
        </div>

        {topFive.length > 0 && (
          <ul className="mt-4 divide-y divide-base-300">
            {topFive.map((r) => (
              <li key={r.user_id} className="flex items-center justify-between py-2">
                <span data-testid="bike-interest-name" className="text-sm">
                  {r.profiles?.name ?? "—"}
                </span>
                <span className="badge badge-sm">{r.bike_type_preference}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Link className="link link-primary text-sm" href="/admin/bikes/all-responses">
            See all responses →
          </Link>
          {unanswered > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-outline ml-auto"
              onClick={handleNudge}
              disabled={nudgeStatus === "sending"}
            >
              {nudgeStatus === "sending" ? "Sending…" : `Nudge unanswered (${unanswered})`}
            </button>
          )}
        </div>
        {nudgeMessage && (
          <p className={`mt-2 text-sm ${nudgeStatus === "error" ? "text-error" : "text-success"}`}>{nudgeMessage}</p>
        )}
      </div>
    </div>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="flex flex-col">
      <span className="font-bold text-2xl leading-none">{n}</span>
      <span className="text-base-content/60 text-xs uppercase tracking-wider">
        {n} {label}
      </span>
    </div>
  );
}
```

- [ ] **Step 4: Run tests — they should pass**

Run: `pnpm test -- src/app/\(portal\)/admin/bikes/bike-interest-section.test.tsx --run`
Expected: 5 passed.

- [ ] **Step 5: Lint + type-check**

Run: `npx biome check --write src/app/\(portal\)/admin/bikes/ && pnpm tsc --noEmit --pretty false`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/app/\(portal\)/admin/bikes/bike-interest-section.tsx src/app/\(portal\)/admin/bikes/bike-interest-section.test.tsx
git commit -m "feat(admin/bikes): BikeInterestSection display component"
```

---

## Task 10: `nudgeUnansweredBikeInterest` server action

**Files:**
- Modify: `src/app/(portal)/admin/bikes/actions.ts`
- Modify: `src/app/(portal)/admin/bikes/actions.test.ts`

> **Scope note (deviation from spec):** The spec mentioned the nudge action should send **email + Expo push**. This task implements email only. Push is deferred because (a) no profiles currently have `expo_push_token` populated, so push has zero recipients today, and (b) calling the `send-expo-notification` edge function from a server action adds non-trivial complexity (HTTP fetch with service-role bearer) for no immediate user value. When mobile-app token registration ships, add a follow-up task that fans out to `send-expo-notification` after the email loop. The action signature already returns `{ sent, failed }` which can stay the same.

- [ ] **Step 1: Add the failing tests**

Append to `src/app/(portal)/admin/bikes/actions.test.ts` (add the existing mock setup if testing this in isolation, but reuse the file's existing mocks):

```ts
import { nudgeUnansweredBikeInterest } from "./actions";

// Mock email queue + push function
vi.mock("@/lib/email/resend-client", () => ({
  enqueueResend: vi.fn().mockResolvedValue({ id: "msg-1" }),
}));
const mockSendPush = vi.fn().mockResolvedValue({ ok: true });
vi.mock("@/lib/notifications/expo", () => ({
  sendExpoNotification: (...args: unknown[]) => mockSendPush(...args),
}));

describe("nudgeUnansweredBikeInterest", () => {
  it("requires admin role", async () => {
    // arrange a non-admin user via the existing mocks
    mockGetUser.mockResolvedValue({ data: { user: { id: "u-member" } }, error: null });
    mockProfileSelect.mockResolvedValue({ data: { role: "member" }, error: null });

    const result = await nudgeUnansweredBikeInterest();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("AUTH");
  });

  it("sends a Resend email per unanswered member and returns counts", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u-admin" } }, error: null });
    mockProfileSelect.mockResolvedValue({ data: { role: "admin" }, error: null });
    mockCampYearsList.mockResolvedValue({
      data: [
        { user_id: "u1", profiles: { name: "A", email: "a@x" } },
        { user_id: "u2", profiles: { name: "B", email: "b@x" } },
      ],
      error: null,
    });

    const result = await nudgeUnansweredBikeInterest();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.sent).toBe(2);
      expect(result.data.failed).toBe(0);
    }
  });

  it("counts failed sends without throwing", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u-admin" } }, error: null });
    mockProfileSelect.mockResolvedValue({ data: { role: "admin" }, error: null });
    mockCampYearsList.mockResolvedValue({
      data: [
        { user_id: "u1", profiles: { name: "A", email: "a@x" } },
        { user_id: "u2", profiles: { name: "B", email: "b@x" } },
      ],
      error: null,
    });
    const { enqueueResend } = await import("@/lib/email/resend-client");
    (enqueueResend as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: "msg-1" });
    (enqueueResend as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("rate limited"));

    const result = await nudgeUnansweredBikeInterest();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.sent).toBe(1);
      expect(result.data.failed).toBe(1);
    }
  });
});
```

Note: if the existing test file uses different mock variable names (e.g. `mockSelectSingle` vs `mockProfileSelect`), reuse the existing names. The intent of each test stays the same.

- [ ] **Step 2: Run tests — they should fail**

Run: `pnpm test -- src/app/\(portal\)/admin/bikes/actions.test.ts --run`
Expected: FAIL — `nudgeUnansweredBikeInterest is not exported`.

- [ ] **Step 3: Implement the action**

Append to `src/app/(portal)/admin/bikes/actions.ts` (keeping imports at the top of the file, sorted with existing imports):

```ts
import { enqueueResend } from "@/lib/email/resend-client";
import { logError } from "@/lib/errors/logger";

const NUDGE_FROM = "Waffles & House <camp@wafflecamp.com>";

const buildNudgeBody = (name: string | null): { subject: string; html: string } => ({
  subject: "Will you want a camp bike?",
  html: `<p>Hey ${name ?? "there"},</p>
<p>We're planning the bike fleet for this year. Could you take 10 seconds to tell us whether you'll want a camp bike at the burn?</p>
<p><a href="https://wafflecamp.com/member/bike-interest">Tell us about bikes →</a></p>
<p>Thanks!<br/>— Waffles & House</p>`,
});

export async function nudgeUnansweredBikeInterest(): Promise<Result<{ sent: number; failed: number }>> {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .single();
      if (profileError || !profile) throw new ActionError("Failed to verify role", "AUTH");
      if (profile.role !== "admin" && profile.role !== "super_admin") {
        throw new ActionError("Admin access required", "AUTH");
      }

      const year = new Date().getFullYear();
      const { data: rows, error: listError } = await supabase
        .from("member_camp_years")
        .select(`
          user_id,
          profiles!member_camp_years_user_id_fkey(name, email)
        `)
        .eq("year", year)
        .is("wants_bike_rental", null);
      if (listError) throw new Error(listError.message);

      let sent = 0;
      let failed = 0;
      for (const row of (rows ?? []) as Array<{ user_id: string; profiles: { name: string | null; email: string | null } | null }>) {
        const email = row.profiles?.email;
        if (!email) {
          failed++;
          continue;
        }
        const { subject, html } = buildNudgeBody(row.profiles?.name ?? null);
        try {
          await enqueueResend({ from: NUDGE_FROM, to: email, subject, html });
          sent++;
        } catch (err) {
          failed++;
          logError(err, { action: "nudgeUnansweredBikeInterest.send", userId: row.user_id });
        }
      }

      invalidate.bikeInterest();
      return { sent, failed };
    },
    { action: "nudgeUnansweredBikeInterest" },
  );
}
```

If `ActionError`, `Result`, `requireAuth`, `withErrorHandling`, `invalidate`, or `createClient` aren't already imported, add them at the top of the file (mirror the imports already used by existing actions in this file).

- [ ] **Step 4: Run tests — they should pass**

Run: `pnpm test -- src/app/\(portal\)/admin/bikes/actions.test.ts --run`
Expected: existing tests still pass + 3 new tests pass.

- [ ] **Step 5: Lint + type-check**

Run: `npx biome check --write src/app/\(portal\)/admin/bikes/ && pnpm tsc --noEmit --pretty false`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/app/\(portal\)/admin/bikes/actions.ts src/app/\(portal\)/admin/bikes/actions.test.ts
git commit -m "feat(admin/bikes): nudgeUnansweredBikeInterest server action"
```

---

## Task 11: Render BikeInterestSection on /admin/bikes

**Files:**
- Modify: `src/app/(portal)/admin/bikes/page.tsx`

- [ ] **Step 1: Add the fetch + render**

Modify `src/app/(portal)/admin/bikes/page.tsx`:

1. Add imports at top:
```tsx
import { listBikeInterestForYear } from "@/lib/queries/bike-interest";

import { nudgeUnansweredBikeInterest } from "./actions";
import { BikeInterestSection, type BikeInterestSectionActions } from "./bike-interest-section";
```

2. Inside the `AdminBikesPage` function, after the existing data fetches but before the return, add:
```tsx
const interestRows = await listBikeInterestForYear(supabase, year);
```

3. Insert this card into the JSX after the "Stats" grid and before the "Add Bike" card:
```tsx
<BikeInterestSection
  year={year}
  rows={interestRows}
  actions={{ nudgeUnansweredBikeInterest } satisfies BikeInterestSectionActions}
/>
```

- [ ] **Step 2: Type-check**

Run: `pnpm tsc --noEmit --pretty false`
Expected: no errors.

- [ ] **Step 3: Manual smoke (dev server)**

Run: `pnpm dev`, sign in as admin, visit `/admin/bikes`. New "Bike Interest" card renders. Stop dev server.

- [ ] **Step 4: Commit**

```bash
git add src/app/\(portal\)/admin/bikes/page.tsx
git commit -m "feat(admin/bikes): render BikeInterestSection on the fleet page"
```

---

## Task 12: `/admin/bikes/all-responses` full table page

**Files:**
- Create: `src/app/(portal)/admin/bikes/all-responses/page.tsx`

- [ ] **Step 1: Implement the page**

Create `src/app/(portal)/admin/bikes/all-responses/page.tsx`:

```tsx
import Link from "next/link";

import { PageHeader } from "@/components/page-header";
import { hasAdminPortalAccess } from "@/lib/auth/roles";
import { listBikeInterestForYear } from "@/lib/queries/bike-interest";
import { createClient, createServiceClient } from "@/lib/supabase/server";

export default async function AdminBikeInterestAllResponsesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return <div>Please sign in.</div>;
  }

  const service = createServiceClient();
  const { data: profile } = await service.from("profiles").select("role").eq("id", user.id).single();
  if (!profile || !hasAdminPortalAccess(profile.role)) {
    return <div>Admin access required.</div>;
  }

  const year = new Date().getFullYear();
  const rows = await listBikeInterestForYear(service, year);

  const labelFor = (r: typeof rows[number]): string => {
    if (r.wants_bike_rental === true) return r.bike_type_preference ?? "yes";
    if (r.wants_bike_rental === false) return "no";
    return "—";
  };

  const sorted = [...rows].sort((a, b) => (a.profiles?.name ?? "").localeCompare(b.profiles?.name ?? ""));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Bike Interest — All Responses (${year})`}
        subtitle={`${rows.length} total RSVPs`}
        actions={
          <Link className="btn btn-sm btn-ghost" href="/admin/bikes">
            ← Back to fleet
          </Link>
        }
      />
      <div className="card bg-base-100 shadow">
        <div className="overflow-x-auto">
          <table className="table-sm table">
            <thead>
              <tr>
                <th>Member</th>
                <th className="hidden sm:table-cell">Email</th>
                <th>Answer</th>
                <th className="hidden md:table-cell">Arrives</th>
                <th className="hidden md:table-cell">Attendance</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => (
                <tr key={r.user_id}>
                  <td>{r.profiles?.name ?? "—"}</td>
                  <td className="hidden sm:table-cell">{r.profiles?.email ?? "—"}</td>
                  <td>{labelFor(r)}</td>
                  <td className="hidden md:table-cell">{r.arrival_date ?? "—"}</td>
                  <td className="hidden md:table-cell">{r.attendance_response ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Type-check**

Run: `pnpm tsc --noEmit --pretty false`
Expected: no errors.

- [ ] **Step 3: Manual smoke**

Sign in as admin, visit `/admin/bikes/all-responses`. Table renders with all RSVP'd members.

- [ ] **Step 4: Commit**

```bash
git add src/app/\(portal\)/admin/bikes/all-responses/page.tsx
git commit -m "feat(admin/bikes): all-responses page with full bike-interest table"
```

---

## Task 13: Seed data for E2E tests

**Files:**
- Modify: `supabase/seed.sql`

- [ ] **Step 1: Inspect existing seed**

Run: `grep -nE 'member_camp_years|wants_bike_rental' supabase/seed.sql | head`
If seed rows for member_camp_years already exist for the current year, identify two test users without `wants_bike_rental` set and one with `wants_bike_rental = true`.

- [ ] **Step 2: Add bike-interest fixtures**

Append a clearly-marked block at the bottom of `supabase/seed.sql`:

```sql
-- Bike interest E2E fixtures (2026)
-- Ensures we always have one unanswered, one yes+ebike, one yes+pedal, one explicit no
-- for the existing seeded test members. Adjust UUIDs to match real seed members.
INSERT INTO member_camp_years (user_id, year, wants_bike_rental, bike_type_preference)
VALUES
  ('00000000-0000-0000-0000-000000000010', 2026, NULL, NULL),         -- unanswered (modal target)
  ('00000000-0000-0000-0000-000000000011', 2026, TRUE, 'ebike'),
  ('00000000-0000-0000-0000-000000000012', 2026, TRUE, 'pedal'),
  ('00000000-0000-0000-0000-000000000013', 2026, FALSE, NULL)
ON CONFLICT (user_id, year)
DO UPDATE SET
  wants_bike_rental = EXCLUDED.wants_bike_rental,
  bike_type_preference = EXCLUDED.bike_type_preference;
```

If those UUIDs don't match the project's seeded test member UUIDs, replace them with the real ones — check `supabase/seed.sql` or the README for seeded test-member emails and their `auth.users.id`.

- [ ] **Step 3: Apply locally**

Run: `supabase db reset --local`
Expected: reset succeeds, all migrations + seeds apply.

- [ ] **Step 4: Verify rows**

Run: `psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -c "SELECT user_id, year, wants_bike_rental, bike_type_preference FROM member_camp_years WHERE year = 2026;"`
Expected: at least 4 rows including the unanswered/ebike/pedal/no permutations.

- [ ] **Step 5: Commit**

```bash
git add supabase/seed.sql
git commit -m "test(seed): bike-interest fixtures for E2E"
```

---

## Task 14: E2E — modal-on-login flow

**Files:**
- Create: `e2e/bike-interest-modal.spec.ts`

The project uses Playwright with the `test` fixture extended in `e2e/fixtures/auth-fixtures.ts`. Sign-in is REST-based (password grant) rather than magic-link. Seeded user UUIDs follow `e2e00000-0000-0000-{worker}-00000000000{slot}`, defined per `USER_SLOTS` in the fixture. The fixture exposes typed helpers — check the fixture file for the exact named export (typically `signInAs(page, "member-complete")` or similar) and use it.

- [ ] **Step 1: Confirm the fixture API**

Run: `grep -n 'export' e2e/fixtures/auth-fixtures.ts`
Use the actual exported helper name in step 2 instead of `signInAs` if the fixture uses a different name.

- [ ] **Step 2: Write the spec**

Create `e2e/bike-interest-modal.spec.ts`:

```ts
import { expect, test } from "./fixtures/auth-fixtures";

test.describe.configure({ mode: "serial" });

test("modal appears on /member when bike interest is unanswered, then dismisses on save", async ({ page, signInAs }) => {
  // Seed `member-incomplete` for this worker as having wants_bike_rental=NULL for current year
  // (see Task 13's seed addition; the per-worker UUID is computed from USER_SLOTS).
  await signInAs("member-incomplete");

  await page.goto("/member");
  await expect(page.getByRole("dialog")).toContainText(/will you want a camp bike/i);

  await page.getByRole("radio", { name: /yes, i.d like one/i }).check();
  await page.getByRole("radio", { name: /ebike/i }).check();
  await page.getByRole("button", { name: /^save$/i }).click();

  await expect(page.getByRole("dialog")).not.toBeVisible();

  // Reload — modal does NOT return (wants_bike_rental is no longer NULL)
  await page.reload();
  await expect(page.getByRole("dialog")).not.toBeVisible();
});
```

If the fixture's exported helper is named differently (e.g. `loginAs`, `authenticate`), substitute the correct name. Worker-scoped seed UUIDs ensure parallel workers don't collide.

- [ ] **Step 3: Run the test**

Ensure `supabase start` is running and Task 13's seed has been applied. Then:
Run: `pnpm test:e2e -- bike-interest-modal.spec.ts`
Expected: PASS. Magic-link flows require `workers: 1`; this spec uses password auth so it can run in parallel.

- [ ] **Step 4: Commit**

```bash
git add e2e/bike-interest-modal.spec.ts
git commit -m "test(e2e): bike-interest modal flow"
```

---

## Task 15: E2E — survey page flow

**Files:**
- Create: `e2e/bike-interest-survey-page.spec.ts`

- [ ] **Step 1: Write the spec**

Create `e2e/bike-interest-survey-page.spec.ts`:

```ts
import { expect, test } from "./fixtures/auth-fixtures";

test("member can change their answer via /member/bike-interest", async ({ page, signInAs }) => {
  // Seed `member-complete` for this worker as wants=true + ebike (Task 13)
  await signInAs("member-complete");

  await page.goto("/member/bike-interest");
  await expect(page.getByRole("radio", { name: /yes, i.d like one/i })).toBeChecked();
  await expect(page.getByRole("radio", { name: /ebike/i })).toBeChecked();

  await page.getByRole("radio", { name: /no thanks/i }).check();
  await page.getByRole("button", { name: /^save$/i }).click();

  // Wait for the save to complete (no "Saving…" label)
  await expect(page.getByText(/saving/i)).not.toBeVisible({ timeout: 5000 });

  // Reload to verify persistence
  await page.reload();
  await expect(page.getByRole("radio", { name: /no thanks/i })).toBeChecked();
});
```

- [ ] **Step 2: Run the test**

Run: `pnpm test:e2e -- bike-interest-survey-page.spec.ts`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add e2e/bike-interest-survey-page.spec.ts
git commit -m "test(e2e): bike-interest survey page flow"
```

---

## Task 16: E2E — admin nudge flow

**Files:**
- Create: `e2e/admin-bike-interest-nudge.spec.ts`

- [ ] **Step 1: Find the project's Mailpit helper (or inline a fetch)**

Run: `grep -rn 'mailpit\|54324' e2e | head`
If a helper exists (e.g. `e2e/helpers/mailpit.ts`), use it. Otherwise inline a `fetch` call to `http://127.0.0.1:54324/api/v1/messages` as the test does below.

- [ ] **Step 2: Write the spec**

Create `e2e/admin-bike-interest-nudge.spec.ts`:

```ts
import { expect, test } from "./fixtures/auth-fixtures";

const MAILPIT_BASE = process.env.MAILPIT_URL || "http://127.0.0.1:54324";

async function clearMailpit() {
  await fetch(`${MAILPIT_BASE}/api/v1/messages`, { method: "DELETE" });
}

async function latestMessageTo(email: string): Promise<{ subject: string } | null> {
  const res = await fetch(`${MAILPIT_BASE}/api/v1/search?query=to:${encodeURIComponent(email)}`);
  if (!res.ok) return null;
  const body = (await res.json()) as { messages?: Array<{ Subject: string }> };
  const m = body.messages?.[0];
  return m ? { subject: m.Subject } : null;
}

test("admin can nudge unanswered members; emails arrive in Mailpit", async ({ page, signInAs, testUsers }) => {
  await signInAs("admin");
  await clearMailpit();

  await page.goto("/admin/bikes");
  await expect(page.getByText(/bike interest/i)).toBeVisible();

  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: /nudge unanswered/i }).click();
  await expect(page.getByText(/sent \d+/i)).toBeVisible({ timeout: 10_000 });

  // The `member-incomplete` test user is the seeded unanswered member (Task 13).
  // `testUsers` is exposed by the fixture and exposes per-worker email values.
  const target = testUsers["member-incomplete"].email;
  const msg = await latestMessageTo(target);
  expect(msg).not.toBeNull();
  expect(msg?.subject).toMatch(/will you want a camp bike/i);
});
```

If the fixture uses a different name for the test-users map (e.g. `users` or a function call), substitute accordingly. The reference is `e2e/fixtures/auth-fixtures.ts`.

- [ ] **Step 3: Run the test**

Run: `pnpm test:e2e -- admin-bike-interest-nudge.spec.ts`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add e2e/admin-bike-interest-nudge.spec.ts
git commit -m "test(e2e): admin bike-interest nudge flow"
```

---

## Task 17: Final verification + push

**Files:** none (verification only)

- [ ] **Step 1: Full unit + integration suite**

Run: `pnpm test --run`
Expected: all tests pass.

- [ ] **Step 2: Full type-check**

Run: `pnpm tsc --noEmit --pretty false`
Expected: no errors.

- [ ] **Step 3: Full lint**

Run: `npx biome check`
Expected: clean.

- [ ] **Step 4: Full E2E**

Make sure `supabase start` is running. Run: `pnpm test:e2e`
Expected: all specs pass.

- [ ] **Step 5: Push branch**

```bash
git push -u origin feat/bike-interest-survey
```

- [ ] **Step 6: CodeRabbit pre-commit review (per project CLAUDE.md)**

Run: `coderabbit review --plain --type all --no-color`
Triage any findings before opening the PR.

- [ ] **Step 7: Open PR**

Use `gh pr create` with title and body summarizing the work. Reference the spec at `docs/superpowers/specs/2026-05-18-bike-interest-design.md`. Test plan checklist should include each E2E spec and a manual smoke of the modal + admin section.
