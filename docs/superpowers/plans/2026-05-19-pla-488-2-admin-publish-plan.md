# PLA-488/(2) Admin: publish waiver from builder

> **For agentic workers:** REQUIRED SUB-SKILL: Use `/linear-superpowers subagent-driven-development` (recommended) or `/linear-superpowers executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every task includes Dependencies, Verification, Approval Gate, and Linear Sync instructions.

**Goal:** Let admins persist a draft from the AI waiver-builder as an active versioned `documents` row in one click. Adds a single `publishWaiver` server action + a Publish button in `waiver-chat.tsx`. Verifies the existing signatures viewer surfaces waiver-type docs.

**Architecture:** New `actions.ts` colocated with the waiver-builder route (own `"use server"` directive per CLAUDE.md split-file rule). `publishWaiver` runs in a single Drizzle transaction: deactivate any current active waiver for the org+year (single-active invariant), compute next version, insert. Component-action pattern: `waiver-chat.tsx` accepts an `actions` prop so unit tests can supply `vi.fn()`.

**Tech Stack:** Next.js server actions, Drizzle ORM, `requireAdminContext`, Zod, `withErrorHandling`, `invalidate.documents`, Vitest.

**Source spec:** `docs/superpowers/specs/2026-05-19-pla-488-waiver-sign-flow-design.md` — Section 2.

**Dependencies on other PLA-488 plans:** **None**. This plan is parallel-safe with Plan (1) — it does not touch the schema, the PDF helper, or any embed surface. The `documents` table already supports every column we set (`source='generated'`, `content jsonb`, `version`, `isActive`, `requiresEsignature`, `year`).

---

## File structure

| File | Status | Responsibility |
|---|---|---|
| `src/app/(app)/(portal)/admin/documents/waiver-builder/actions.ts` | Create | `publishWaiver` server action |
| `src/app/(app)/(portal)/admin/documents/waiver-builder/actions.test.ts` | Create | Unit tests — admin gate, transactional deactivate+insert, version monotonicity, Zod validation, invalidate call |
| `src/app/(app)/(portal)/admin/documents/waiver-builder/waiver-chat.tsx` | Modify | Add Publish button + `actions` prop; disable until `content.title` + `content.sections.length > 0` |

Signatures viewer (`src/app/(app)/(portal)/admin/documents/signatures/page.tsx`) is **verified** in Task 4, not modified — the existing page already filters/lists all signed documents.

---

## Task 1: `publishWaiver` action — TDD

**Files:**
- Create: `src/app/(app)/(portal)/admin/documents/waiver-builder/actions.ts`
- Create: `src/app/(app)/(portal)/admin/documents/waiver-builder/actions.test.ts`

**Dependencies:** None

**Verification:** `pnpm exec vitest run src/app/(app)/(portal)/admin/documents/waiver-builder/actions.test.ts`

**Approval Gate:** none

**Linear Sync:** Move PLA-488/(2) to **In Progress**, comment "Starting admin publish work. Parallel-safe with Plan (1)."

- [ ] **Step 1.1: Write failing tests** in `actions.test.ts`. Mirrors the auth-mock pattern from `src/app/(app)/(portal)/admin/**/actions.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/clerk", () => {
  const ctx = {
    orgId: "org-1",
    profileId: "profile-1",
    userId: "user-1",
    clerkUserId: "clerk-1",
    clerkOrgId: "clerk-org-1",
    role: "admin" as const,
    email: "admin@example.com",
  };
  return {
    requireOrgContext: vi.fn().mockResolvedValue(ctx),
    requireAdminContext: vi.fn().mockResolvedValue(ctx),
  };
});

vi.mock("@/lib/cache", () => ({
  invalidate: { documents: vi.fn() },
}));

const txUpdateWhere = vi.fn();
const txUpdateSet = vi.fn(() => ({ where: txUpdateWhere }));
const txUpdate = vi.fn(() => ({ set: txUpdateSet }));

const txSelectWhere = vi.fn();
const txSelectFrom = vi.fn(() => ({ where: txSelectWhere }));
const txSelect = vi.fn(() => ({ from: txSelectFrom }));

const txInsertReturning = vi.fn();
const txInsertValues = vi.fn(() => ({ returning: txInsertReturning }));
const txInsert = vi.fn(() => ({ values: txInsertValues }));

const tx = { update: txUpdate, select: txSelect, insert: txInsert };
const transaction = vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => await cb(tx));

vi.mock("@/lib/drizzle", () => ({
  db: { transaction: (cb: (t: typeof tx) => Promise<unknown>) => transaction(cb) },
}));

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { ForbiddenError } from "@/lib/errors";
import type { WaiverContent } from "@/lib/waivers/types";
import { publishWaiver } from "./actions";

const VALID_CONTENT: WaiverContent = {
  title: "2026 Camp Waiver",
  sections: [{ id: "s1", heading: "Risk", body: "I understand.", required: true }],
};

beforeEach(() => {
  vi.clearAllMocks();
  txSelectWhere.mockResolvedValue([{ next: 3 }]);
  txInsertReturning.mockResolvedValue([{ id: "doc-1", version: 3 }]);
  txUpdateWhere.mockResolvedValue(undefined);
});

describe("publishWaiver", () => {
  it("runs in a transaction: deactivates prior active waiver(s), computes next version, inserts new active row", async () => {
    const result = await publishWaiver({ content: VALID_CONTENT });

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(txUpdate).toHaveBeenCalled(); // deactivate
    expect(txSelect).toHaveBeenCalled(); // next version
    expect(txInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        name: "2026 Camp Waiver",
        documentType: "waiver",
        isActive: true,
        source: "generated",
        version: 3,
        content: VALID_CONTENT,
        requiresEsignature: true,
      }),
    );
    expect(result).toEqual({ success: true, data: { id: "doc-1", version: 3 } });
    expect(invalidate.documents).toHaveBeenCalledWith("org-1");
  });

  it("starts at version 1 when no prior waiver exists", async () => {
    txSelectWhere.mockResolvedValueOnce([{ next: 1 }]);
    txInsertReturning.mockResolvedValueOnce([{ id: "doc-2", version: 1 }]);

    const result = await publishWaiver({ content: VALID_CONTENT });

    expect(txInsertValues).toHaveBeenCalledWith(expect.objectContaining({ version: 1 }));
    expect(result).toEqual({ success: true, data: { id: "doc-2", version: 1 } });
  });

  it("returns FORBIDDEN when requireAdminContext rejects", async () => {
    vi.mocked(requireAdminContext).mockRejectedValueOnce(new ForbiddenError("Admin role required"));
    const result = await publishWaiver({ content: VALID_CONTENT });
    expect(result).toEqual({ success: false, error: "Admin role required", code: "FORBIDDEN" });
    expect(transaction).not.toHaveBeenCalled();
    expect(invalidate.documents).not.toHaveBeenCalled();
  });

  it("returns VALIDATION when content has no title", async () => {
    const result = await publishWaiver({ content: { title: "", sections: VALID_CONTENT.sections } });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("returns VALIDATION when content has no sections", async () => {
    const result = await publishWaiver({ content: { title: "T", sections: [] } });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
  });
});
```

- [ ] **Step 1.2: Run; expect FAIL (module does not exist)**

```bash
pnpm exec vitest run "src/app/(app)/(portal)/admin/documents/waiver-builder/actions.test.ts"
```

Expected: `Cannot find module './actions'`.

- [ ] **Step 1.3: Implement `actions.ts`**

```ts
"use server";

import { and, eq, sql } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { documents } from "@/lib/drizzle/schema/schema";
import { ValidationError, withErrorHandling } from "@/lib/errors";
import type { Result } from "@/lib/errors";
import { type WaiverContent, waiverContentSchema } from "@/lib/waivers/types";

interface PublishWaiverInput {
  content: WaiverContent;
}

interface PublishWaiverResult {
  id: string;
  version: number;
}

export const publishWaiver = (input: PublishWaiverInput): Promise<Result<PublishWaiverResult>> =>
  withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const parsed = waiverContentSchema.safeParse(input.content);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid waiver content");
      }
      const content = parsed.data;
      const year = new Date().getFullYear();

      const inserted = await db.transaction(async (tx) => {
        // Single-active invariant: deactivate any current active waiver for this org+year.
        await tx
          .update(documents)
          .set({ isActive: false })
          .where(
            and(
              eq(documents.orgId, orgId),
              eq(documents.documentType, "waiver"),
              eq(documents.year, year),
              eq(documents.isActive, true),
            ),
          );

        const [{ next }] = await tx
          .select({ next: sql<number>`coalesce(max(${documents.version}) + 1, 1)` })
          .from(documents)
          .where(
            and(
              eq(documents.orgId, orgId),
              eq(documents.documentType, "waiver"),
              eq(documents.year, year),
            ),
          );

        const [row] = await tx
          .insert(documents)
          .values({
            orgId,
            name: content.title,
            documentType: "waiver",
            year,
            isActive: true,
            content,
            source: "generated",
            version: next,
            requiresEsignature: true,
          })
          .returning({ id: documents.id, version: documents.version });

        return row;
      });

      invalidate.documents(orgId);
      return inserted;
    },
    { action: "publishWaiver" },
  );
```

- [ ] **Step 1.4: Run; expect PASS**

```bash
pnpm exec vitest run "src/app/(app)/(portal)/admin/documents/waiver-builder/actions.test.ts"
```

Expected: 5 green.

- [ ] **Step 1.5: Commit**

```bash
git add "src/app/(app)/(portal)/admin/documents/waiver-builder/actions.ts" "src/app/(app)/(portal)/admin/documents/waiver-builder/actions.test.ts"
git commit -m "feat(waiver-builder): publishWaiver action with single-active + version monotonicity (PLA-488)"
```

---

## Task 2: `invalidate.documents` cache helper — verify or add

**Files:**
- Modify (only if missing): `src/lib/cache/invalidate.ts`

**Dependencies:** Task 1

**Verification:** `grep -n "documents:" src/lib/cache/invalidate.ts` returns a hit; otherwise add one.

**Approval Gate:** none

**Linear Sync:** none

- [ ] **Step 2.1: Check if the helper exists**

```bash
grep -n "documents" src/lib/cache/invalidate.ts
```

If a `documents: (orgId: string) => { ... revalidatePath(...); ... }` entry exists, skip to Step 2.3.

- [ ] **Step 2.2: Add the helper (only if missing)** — append to `src/lib/cache/invalidate.ts`:

```ts
documents: (_orgId: string) => {
  revalidatePath("/admin/documents");
  revalidatePath("/admin/documents/signatures");
  revalidatePath("/member/documents");
},
```

`_orgId` is passed by callers for forward-compat (per-org tag-based invalidation later) but unused today — matches the shape of other org-scoped helpers in the file.

- [ ] **Step 2.3: Typecheck**

```bash
pnpm --filter @playa-os/portal exec tsc --noEmit
```

- [ ] **Step 2.4: Commit (only if Step 2.2 ran)**

```bash
git commit -am "chore(cache): invalidate.documents helper (PLA-488)"
```

---

## Task 3: Wire Publish button into `waiver-chat.tsx` (component-action pattern)

**Files:**
- Modify: `src/app/(app)/(portal)/admin/documents/waiver-builder/waiver-chat.tsx`
- Modify: `src/app/(app)/(portal)/admin/documents/waiver-builder/page.tsx` (consumer; wire `actions` prop)

**Dependencies:** Task 2

**Verification:** `pnpm --filter @playa-os/portal exec tsc --noEmit` clean; manual smoke (`pnpm dev` → admin → builder → Publish).

**Approval Gate:** **PAUSE** — UI change behind admin gate. Confirm via dev smoke that the Publish button only enables when `content.title` is non-empty AND `content.sections.length > 0`, and that on success the page navigates to `/admin/documents/{id}`.

**Linear Sync:** Comment on PLA-488/(2) with dev-smoke result + screenshot of the Publish button states.

- [ ] **Step 3.1: Add `actions` prop type + Publish button to `waiver-chat.tsx`**

Inside `waiver-chat.tsx`, extend `WaiverChatProps` and add the button. The full diff (preserving existing AI-chat code) is:

```tsx
"use client";

import { useCallback, useState, useTransition } from "react";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { FileText, Send, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";

import { WaiverRenderer } from "@/components/documents/waiver-renderer";
import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors";
import type { WaiverContent, WaiverSection } from "@/lib/waivers/types";

interface TemplateSummary {
  slug: string;
  name: string;
  description: string;
  category: string;
  content: WaiverContent;
}

interface WaiverChatActions {
  publishWaiver: (input: { content: WaiverContent }) => Promise<Result<{ id: string; version: number }>>;
}

interface WaiverChatProps {
  templates: TemplateSummary[];
  actions: WaiverChatActions;
}

export function WaiverChat({ templates, actions }: WaiverChatProps) {
  const router = useRouter();
  const [draft, setDraft] = useState<WaiverContent | null>(null);
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [isPublishing, startPublish] = useTransition();

  // ... existing applyToolCall, sendMessage, useChat block unchanged ...

  const canPublish = Boolean(draft && draft.title && draft.sections.length > 0);

  const handlePublish = useCallback(() => {
    if (!draft) return;
    setPublishError(null);
    startPublish(async () => {
      const result = await actions.publishWaiver({ content: draft });
      if (!result.success) {
        setPublishError(result.error);
        logError(new Error(result.error), { action: "waiver-chat/publish", code: result.code });
        return;
      }
      router.push(`/admin/documents/${result.data.id}`);
    });
  }, [actions, draft, router]);

  // ... existing render JSX ...

  // Add this button near the existing "Save" / draft controls (or as a new top-right action):
  // <button
  //   type="button"
  //   className="btn btn-primary"
  //   onClick={handlePublish}
  //   disabled={!canPublish || isPublishing}
  // >
  //   {isPublishing ? "Publishing…" : "Publish waiver"}
  // </button>
  // {publishError ? <p role="alert" className="text-error">{publishError}</p> : null}
}
```

Implementation notes for the engineer:
- `useTransition` keeps the chat UI responsive while the server action runs.
- The button is `disabled` when (a) no draft exists, (b) draft is missing a title, (c) draft has zero sections, or (d) a publish is already in flight. The single `canPublish` boolean expresses (a)-(c); the `isPublishing` check covers (d).
- On success → `router.push('/admin/documents/' + id)`. No toast (the destination page is enough confirmation). If toast is desired, wire it through whatever the rest of the admin portal uses.

- [ ] **Step 3.2: Update `page.tsx` to pass `actions`**

```tsx
// page.tsx
import { publishWaiver } from "./actions";
import { WaiverChat } from "./waiver-chat";

// ...

<WaiverChat templates={templates} actions={{ publishWaiver }} />
```

- [ ] **Step 3.3: Typecheck**

```bash
pnpm --filter @playa-os/portal exec tsc --noEmit
```

- [ ] **Step 3.4: Manual smoke (PAUSE)**

```bash
pnpm dev
```

Visit `/admin/documents/waiver-builder` as an admin. Confirm:
- Publish button disabled when no draft loaded.
- After loading a template + AI-generating sections, button enables.
- Click → navigates to `/admin/documents/{id}` and the new row appears as active version N+1.
- Repeat publish → version increments; prior row's `is_active` flips to false (verify via `/admin/documents` listing).

- [ ] **Step 3.5: Commit**

```bash
git commit -am "feat(waiver-builder): Publish button wired to publishWaiver action (PLA-488)"
```

---

## Task 4: Verify signatures viewer surfaces waiver-type docs

**Files:** None (read-only verification).

**Dependencies:** Task 3 (need at least one published waiver to verify).

**Verification:** Visit `/admin/documents/signatures` in dev with a published waiver — the page should list the waiver document and (if any signatures exist from Plan 1's retrofit) show signer rows.

**Approval Gate:** none

**Linear Sync:** Comment on PLA-488/(2): "Signatures viewer confirmed working for waiver-type docs (no changes needed)." If the viewer DOES need a tweak, surface as a follow-up issue rather than expanding this plan's scope.

- [ ] **Step 4.1: Open `src/app/(app)/(portal)/admin/documents/signatures/page.tsx`** and trace whether the query filters by `document_type`. If it's already `document_type IN ('required', 'waiver', ...)` or unfiltered, no change needed.

- [ ] **Step 4.2: Manual smoke**

With the dev server running from Task 3, visit `/admin/documents/signatures`. Confirm the waiver appears in the list. If you completed Plan (1) and a member has signed the new waiver, confirm the row appears with a `signed_pdf_path`.

- [ ] **Step 4.3: If a one-line filter tweak is needed,** apply it inline and add a test. If anything more substantial is required, **stop** and file a follow-up Linear issue — do not silently scope-creep this plan.

---

## Task 5: Final verification + PR

**Dependencies:** Task 4

**Verification:**
- `pnpm --filter @playa-os/portal exec tsc --noEmit`
- `pnpm --filter @playa-os/portal run build`
- `npx biome check "src/app/(app)/(portal)/admin/documents/waiver-builder"`
- `pnpm exec vitest run "src/app/(app)/(portal)/admin/documents/waiver-builder"`

**Approval Gate:** **PAUSE** — final diff review before PR.

**Linear Sync:** Open draft PR; comment URL on PLA-488/(2).

- [ ] **Step 5.1: Run all verifications**

- [ ] **Step 5.2: Open draft PR**

```bash
linear-cli git pr PLA-488 --draft --title "feat(PLA-488/2): admin publish waiver from builder"
```

Body must call out: parallel-safe with Plan (1), no schema changes, no new packages. Note the version-monotonicity behavior and single-active invariant.

- [ ] **Step 5.3: Comment on Linear**

```bash
linear-cli comments create PLA-488 --body "Admin publish PR opened (draft): <URL>. No schema work — relies only on existing documents table columns."
```

---

## Self-Review

### 1. Spec coverage check

| Spec section | Tasks |
|---|---|
| §2 `publishWaiver` action (transactional deactivate + version compute + insert) | Task 1 |
| §2 UI: Publish button in `waiver-chat.tsx`, disabled until valid | Task 3 |
| §2 Signatures viewer verification | Task 4 |
| `invalidate.documents(orgId)` after publish | Tasks 1 + 2 |

Not covered (out of scope per spec): the AI chat UI itself (already exists), the existing `WaiverRenderer` component (untouched), signature viewer rewrite (only verified).

### 2. Placeholder scan

No "TODO", "TBD", or "implement later" markers. The `// ... existing applyToolCall, sendMessage, useChat block unchanged ...` and `// ... existing render JSX ...` comments in Step 3.1 are not placeholders — they preserve unchanged file regions to keep the diff focused (Edit-tool semantics). Every new line is shown literally.

### 3. Type consistency check (cross-references)

- `WaiverContent` import: `@/lib/waivers/types` (existing). Matches Plan 1's import path.
- Action return type: `Result<{ id: string; version: number }>` — the `id` flows into `router.push('/admin/documents/' + id)`; no other plan reads the version field.
- `requireAdminContext` returns the shape the test mock specifies — matches the auth-mock pattern called out in CLAUDE.md.
- `invalidate.documents(orgId)` signature: takes `orgId` for forward-compat per Task 2's note; no other plan calls this helper.
- Does NOT depend on `application_id` migration from Plan 1 — `documents` table is untouched by Plan 1.
