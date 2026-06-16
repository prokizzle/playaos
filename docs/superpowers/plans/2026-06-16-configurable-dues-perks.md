# Configurable Dues Perks + Contact Email Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `/linear-superpowers subagent-driven-development` (recommended) or `/linear-superpowers executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every task must include Dependencies, Verification, Approval Gate, and Linear Sync instructions.

**Goal:** Make the member "Pay Camp Dues" page's perks list ("What Your Dues Cover") admin-configurable per org, and make the financial-assistance contact email a per-org setting edited in the Platform.

**Architecture:** Perks are stored in the existing-but-unused `org_content` key/value table (`dues_perks` key, jsonb `{label, icon}[]`), edited on a new portal admin page, and rendered on pay-dues via a closed Lucide icon registry. The contact email becomes a new `organizations.contact_email` column, edited in Platform General settings, read by pay-dues.

**Tech Stack:** Next.js App Router (RSC), Drizzle ORM, Supabase Postgres, Zod, Vitest, lucide-react, DaisyUI/Tailwind.

**Spec:** `docs/superpowers/specs/2026-06-16-configurable-dues-perks-design.md`

---

## File Structure

**Piece 1 — Perks (portal + portal-data):**
- Create `packages/portal-data/src/contracts/dues-perks.ts` — `DuesPerk` type, `DUES_PERK_ICON_NAMES`, `DUES_PERKS_CONTENT_KEY`. Pure data, no React.
- Create `packages/portal-data/src/contracts/dues-perks.test.ts` — contract stability.
- Create `apps/portal/src/components/payments/dues-perk-icons.tsx` — name→Lucide component record + `DuesPerkIcon` renderer (fallback `CircleCheck`).
- Create `apps/portal/src/components/payments/dues-perk-icons.test.tsx`.
- Create `apps/portal/src/app/admin/settings/dues-perks/actions.ts` — `saveDuesPerks` server action (Zod-validated).
- Create `apps/portal/src/app/admin/settings/dues-perks/actions.test.ts`.
- Create `apps/portal/src/app/admin/settings/dues-perks/perks-editor.tsx` — client editor (add/remove/reorder/icon-pick).
- Create `apps/portal/src/app/admin/settings/dues-perks/page.tsx` — server page (gate + load + render editor).
- Modify `apps/portal/src/app/admin/settings/page.tsx` — add link card to dues-perks.
- Modify `apps/portal/src/app/member/pay-dues/page.tsx` — render perks from `org_content`; delete hardcoded label arrays + icon array + offersMeals perk branching.

**Piece 2 — Contact email (db + platform + portal):**
- Create `supabase/migrations/<ts>_add_org_contact_email.sql`.
- Modify `packages/db/src/schema/schema.ts` — add `contactEmail` to `organizations` (via `db:pull`).
- Modify `apps/platform/src/app/orgs/[orgId]/settings/data.ts` — `contactEmail` in `OrgSettings`, `UpdateOrgSettingsFields`, `getOrgSettings`, `updateOrgSettings`.
- Modify `apps/platform/src/app/orgs/[orgId]/settings/actions.ts` — `contactEmail` in `GeneralInput` + `updateGeneral` (Zod email).
- Modify `apps/platform/src/app/orgs/[orgId]/settings/general-form.tsx` — Contact Email input.
- Modify `apps/platform/src/app/orgs/[orgId]/settings/page.tsx` — pass `contactEmail` to `GeneralForm`.
- Modify `apps/platform/src/app/orgs/[orgId]/settings/actions.test.ts` + `general-form.test.tsx`.
- Modify `apps/portal/src/app/member/pay-dues/page.tsx` — assistance blurb reads org `contactEmail`; drop env `getCampBranding` email path.

---

## Task 1: Dues-perks contract module

**Files:**
- Create: `packages/portal-data/src/contracts/dues-perks.ts`
- Test: `packages/portal-data/src/contracts/dues-perks.test.ts`
- Modify (barrel): `packages/portal-data/src/contracts/index.ts` (add `export * from "./dues-perks";` — verify the barrel path first; if contracts are imported directly by file, skip the barrel edit)

**Dependencies:** None

**Verification:** `pnpm --filter @playa-os/portal-data test -- --run dues-perks`

**Approval Gate:** none

**Linear Sync:** Comment with the test result; mark done only after the test passes.

- [ ] **Step 1: Write the failing test**

```ts
// packages/portal-data/src/contracts/dues-perks.test.ts
import { describe, expect, it } from "vitest";

import { DUES_PERK_ICON_NAMES, DUES_PERKS_CONTENT_KEY } from "./dues-perks";

describe("dues-perks contract", () => {
  it("exposes the content key", () => {
    expect(DUES_PERKS_CONTENT_KEY).toBe("dues_perks");
  });

  it("has a non-empty, unique, closed icon name set", () => {
    expect(DUES_PERK_ICON_NAMES.length).toBeGreaterThan(0);
    expect(new Set(DUES_PERK_ICON_NAMES).size).toBe(DUES_PERK_ICON_NAMES.length);
    expect(DUES_PERK_ICON_NAMES).toContain("CircleCheck");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/portal-data test -- --run dues-perks`
Expected: FAIL — cannot resolve `./dues-perks`.

- [ ] **Step 3: Write the contract**

```ts
// packages/portal-data/src/contracts/dues-perks.ts
/**
 * Per-org "What Your Dues Cover" perks. Stored in org_content under
 * DUES_PERKS_CONTENT_KEY as valueRich (DuesPerk[]). `icon` is a Lucide icon
 * name from the curated, closed set below — the renderer maps it to a
 * statically-imported component (no dynamic lucide-react indexing).
 */
export interface DuesPerk {
  label: string;
  icon: string;
}

export const DUES_PERKS_CONTENT_KEY = "dues_perks";

export const DUES_PERK_ICON_NAMES = [
  "BatteryCharging",
  "ShowerHead",
  "DoorOpen",
  "Utensils",
  "Music",
  "Refrigerator",
  "Umbrella",
  "Gift",
  "Package",
  "Truck",
  "Wifi",
  "Coffee",
  "Tent",
  "Flame",
  "Droplet",
  "Sun",
  "Zap",
  "Heart",
  "Star",
  "Sparkles",
  "Tag",
  "Wrench",
  "Bus",
  "CircleCheck",
] as const;

export type DuesPerkIconName = (typeof DUES_PERK_ICON_NAMES)[number];
```

- [ ] **Step 4: Wire the barrel (only if a contracts barrel exists)**

Check: `cat packages/portal-data/src/contracts/index.ts` (or wherever `@playa-os/portal-data/contracts` resolves). If it re-exports sibling files, add:

```ts
export * from "./dues-perks";
```

If contracts are imported by explicit subpath (e.g. `.../contracts/dues-perks`), no barrel edit is needed.

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm --filter @playa-os/portal-data test -- --run dues-perks`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/portal-data/src/contracts/dues-perks.ts packages/portal-data/src/contracts/dues-perks.test.ts packages/portal-data/src/contracts/index.ts
git commit -m "feat(dues): add dues-perks contract (type, icon set, content key)"
```

---

## Task 2: Lucide icon registry + renderer

**Files:**
- Create: `apps/portal/src/components/payments/dues-perk-icons.tsx`
- Test: `apps/portal/src/components/payments/dues-perk-icons.test.tsx`

**Dependencies:** Task 1

**Verification:** `pnpm --filter @playa-os/portal test -- --run dues-perk-icons`

**Approval Gate:** none

**Linear Sync:** Comment with the test result; mark done after pass.

- [ ] **Step 1: Write the failing test**

```tsx
// apps/portal/src/components/payments/dues-perk-icons.test.tsx
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DUES_PERK_ICON_NAMES } from "@playa-os/portal-data/contracts/dues-perks";

import { DuesPerkIcon, DUES_PERK_ICON_COMPONENTS } from "./dues-perk-icons";

describe("DuesPerkIcon", () => {
  it("has a component for every curated icon name", () => {
    for (const name of DUES_PERK_ICON_NAMES) {
      expect(DUES_PERK_ICON_COMPONENTS[name]).toBeTypeOf("object");
    }
  });

  it("renders a known icon as an svg", () => {
    const { container } = render(<DuesPerkIcon name="ShowerHead" />);
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("falls back to an svg for an unknown icon name", () => {
    const { container } = render(<DuesPerkIcon name="NotARealIcon" />);
    expect(container.querySelector("svg")).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/portal test -- --run dues-perk-icons`
Expected: FAIL — cannot resolve `./dues-perk-icons`.

- [ ] **Step 3: Write the registry + renderer**

```tsx
// apps/portal/src/components/payments/dues-perk-icons.tsx
import { DUES_PERK_ICON_NAMES, type DuesPerkIconName } from "@playa-os/portal-data/contracts/dues-perks";
import {
  BatteryCharging,
  Bus,
  CircleCheck,
  Coffee,
  DoorOpen,
  Droplet,
  Flame,
  Gift,
  Heart,
  type LucideIcon,
  Music,
  Package,
  Refrigerator,
  ShowerHead,
  Sparkles,
  Star,
  Sun,
  Tag,
  Tent,
  Truck,
  Umbrella,
  Utensils,
  Wifi,
  Wrench,
  Zap,
} from "lucide-react";

/** Closed name→component map. Keys MUST match DUES_PERK_ICON_NAMES exactly. */
export const DUES_PERK_ICON_COMPONENTS: Record<DuesPerkIconName, LucideIcon> = {
  BatteryCharging,
  ShowerHead,
  DoorOpen,
  Utensils,
  Music,
  Refrigerator,
  Umbrella,
  Gift,
  Package,
  Truck,
  Wifi,
  Coffee,
  Tent,
  Flame,
  Droplet,
  Sun,
  Zap,
  Heart,
  Star,
  Sparkles,
  Tag,
  Wrench,
  Bus,
  CircleCheck,
};

function isKnownIcon(name: string): name is DuesPerkIconName {
  return (DUES_PERK_ICON_NAMES as readonly string[]).includes(name);
}

/** Render a perk icon by name; unknown/legacy names fall back to CircleCheck. */
export function DuesPerkIcon({ name, className = "h-5 w-5" }: { name: string; className?: string }) {
  const Icon = isKnownIcon(name) ? DUES_PERK_ICON_COMPONENTS[name] : CircleCheck;
  return <Icon className={className} aria-hidden="true" />;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @playa-os/portal test -- --run dues-perk-icons`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/portal/src/components/payments/dues-perk-icons.tsx apps/portal/src/components/payments/dues-perk-icons.test.tsx
git commit -m "feat(dues): closed Lucide icon registry + DuesPerkIcon renderer"
```

---

## Task 3: Perks save action

**Files:**
- Create: `apps/portal/src/app/admin/settings/dues-perks/actions.ts`
- Test: `apps/portal/src/app/admin/settings/dues-perks/actions.test.ts`

**Dependencies:** Task 1

**Verification:** `pnpm --filter @playa-os/portal test -- --run dues-perks/actions`

**Approval Gate:** none

**Linear Sync:** Comment with the test result; mark done after pass.

- [ ] **Step 1: Write the failing test**

`saveOrgContent` lives at `@/lib/content/save-org-content` and is mocked. The action revalidates via `invalidate.*` — but since this writes content read on the member page, mock `@/lib/cache` if the action imports it; otherwise omit. (This action only persists; it does not need cache invalidation because `getOrgContent` is an `unstable_cache` with a 60s revalidate. Do NOT call `revalidatePath` directly.)

```ts
// apps/portal/src/app/admin/settings/dues-perks/actions.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const saveOrgContent = vi.fn();
vi.mock("@/lib/content/save-org-content", () => ({ saveOrgContent: (...a: unknown[]) => saveOrgContent(...a) }));

import { saveDuesPerks } from "./actions";

describe("saveDuesPerks", () => {
  beforeEach(() => saveOrgContent.mockReset());

  it("persists a valid perks list", async () => {
    const res = await saveDuesPerks([{ label: "Heated Showers", icon: "ShowerHead" }]);
    expect(res).toEqual({ success: true });
    expect(saveOrgContent).toHaveBeenCalledWith("dues_perks", {
      valueRich: [{ label: "Heated Showers", icon: "ShowerHead" }],
    });
  });

  it("rejects an empty label", async () => {
    const res = await saveDuesPerks([{ label: "  ", icon: "ShowerHead" }]);
    expect(res.success).toBe(false);
    expect(saveOrgContent).not.toHaveBeenCalled();
  });

  it("rejects an unknown icon", async () => {
    const res = await saveDuesPerks([{ label: "X", icon: "NotReal" }]);
    expect(res.success).toBe(false);
    expect(saveOrgContent).not.toHaveBeenCalled();
  });

  it("rejects more than 20 perks", async () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ label: `P${i}`, icon: "CircleCheck" }));
    const res = await saveDuesPerks(many);
    expect(res.success).toBe(false);
    expect(saveOrgContent).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/portal test -- --run dues-perks/actions`
Expected: FAIL — cannot resolve `./actions`.

- [ ] **Step 3: Write the action**

```ts
// apps/portal/src/app/admin/settings/dues-perks/actions.ts
"use server";

import { DUES_PERK_ICON_NAMES, DUES_PERKS_CONTENT_KEY, type DuesPerk } from "@playa-os/portal-data/contracts/dues-perks";
import { z } from "zod";

import { saveOrgContent } from "@/lib/content/save-org-content";

const perksSchema = z
  .array(
    z.object({
      label: z.string().trim().min(1, "Label is required").max(60),
      icon: z.enum(DUES_PERK_ICON_NAMES),
    }),
  )
  .max(20, "At most 20 perks");

export async function saveDuesPerks(perks: DuesPerk[]): Promise<{ success: boolean; error?: string }> {
  const parsed = perksSchema.safeParse(perks);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid perks" };
  }
  // saveOrgContent enforces auth (requireOrgContext) and scopes to the caller's org.
  await saveOrgContent(DUES_PERKS_CONTENT_KEY, { valueRich: parsed.data });
  return { success: true };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @playa-os/portal test -- --run dues-perks/actions`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/portal/src/app/admin/settings/dues-perks/actions.ts apps/portal/src/app/admin/settings/dues-perks/actions.test.ts
git commit -m "feat(dues): saveDuesPerks server action with Zod validation"
```

---

## Task 4: Perks editor client component + page

**Files:**
- Create: `apps/portal/src/app/admin/settings/dues-perks/perks-editor.tsx`
- Create: `apps/portal/src/app/admin/settings/dues-perks/page.tsx`

**Dependencies:** Tasks 1, 2, 3

**Verification:** `pnpm --filter @playa-os/portal run build` (RSC boundary + bundle check); manual: load `/admin/settings/dues-perks`.

**Approval Gate:** none

**Linear Sync:** Comment with build result + a note that the page renders; mark done after build passes.

- [ ] **Step 1: Write the client editor**

```tsx
// apps/portal/src/app/admin/settings/dues-perks/perks-editor.tsx
"use client";

import { useState, useTransition } from "react";

import { DUES_PERK_ICON_NAMES, type DuesPerk } from "@playa-os/portal-data/contracts/dues-perks";
import { Button } from "@playaos/ui-kit";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import { DUES_PERK_ICON_COMPONENTS, DuesPerkIcon } from "@/components/payments/dues-perk-icons";

interface PerksEditorProps {
  initialPerks: DuesPerk[];
  saveAction: (perks: DuesPerk[]) => Promise<{ success: boolean; error?: string }>;
}

export function PerksEditor({ initialPerks, saveAction }: PerksEditorProps) {
  const [perks, setPerks] = useState<DuesPerk[]>(initialPerks);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  const update = (i: number, patch: Partial<DuesPerk>) =>
    setPerks((p) => p.map((row, idx) => (idx === i ? { ...row, ...patch } : row)));
  const remove = (i: number) => setPerks((p) => p.filter((_, idx) => idx !== i));
  const add = () => setPerks((p) => [...p, { label: "", icon: "CircleCheck" }]);
  const move = (i: number, dir: -1 | 1) =>
    setPerks((p) => {
      const j = i + dir;
      if (j < 0 || j >= p.length) return p;
      const next = [...p];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const onSave = () => {
    setError(null);
    setSaved(false);
    startTransition(async () => {
      const res = await saveAction(perks.map((row) => ({ label: row.label.trim(), icon: row.icon })));
      if (res.success) setSaved(true);
      else setError(res.error ?? "Failed to save");
    });
  };

  return (
    <div className="space-y-4">
      {perks.length === 0 && (
        <p className="text-base-content/60 text-sm">No perks yet. Add what your dues cover.</p>
      )}

      {perks.map((perk, i) => (
        <div key={i} className="flex items-center gap-2 rounded-lg border border-base-300 bg-base-100 p-3">
          <div className="text-primary">
            <DuesPerkIcon name={perk.icon} />
          </div>
          <select
            aria-label={`Icon for perk ${i + 1}`}
            className="select select-bordered select-sm bg-base-200"
            value={perk.icon}
            onChange={(e) => update(i, { icon: e.target.value })}
            disabled={isPending}
          >
            {DUES_PERK_ICON_NAMES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <input
            type="text"
            aria-label={`Label for perk ${i + 1}`}
            className="input input-bordered input-sm w-full bg-base-200"
            value={perk.label}
            onChange={(e) => update(i, { label: e.target.value })}
            maxLength={60}
            disabled={isPending}
            placeholder="e.g. Heated Showers"
          />
          <button type="button" className="btn btn-ghost btn-sm btn-square" onClick={() => move(i, -1)} disabled={isPending || i === 0} aria-label={`Move perk ${i + 1} up`}>
            <ArrowUp className="h-4 w-4" />
          </button>
          <button type="button" className="btn btn-ghost btn-sm btn-square" onClick={() => move(i, 1)} disabled={isPending || i === perks.length - 1} aria-label={`Move perk ${i + 1} down`}>
            <ArrowDown className="h-4 w-4" />
          </button>
          <button type="button" className="btn btn-ghost btn-sm btn-square text-error" onClick={() => remove(i)} disabled={isPending} aria-label={`Remove perk ${i + 1}`}>
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}

      <div className="flex items-center justify-between">
        <Button variant="ghost" type="button" onClick={add} disabled={isPending || perks.length >= 20}>
          <Plus className="mr-1 h-4 w-4" /> Add Perk
        </Button>
        <Button variant="primary" type="button" onClick={onSave} loading={isPending}>
          {isPending ? "Saving..." : "Save Changes"}
        </Button>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}
      {saved && !error && (
        <div className="alert alert-success" role="status">
          <span>Perks saved.</span>
        </div>
      )}
    </div>
  );
}
```

Note: `DUES_PERK_ICON_COMPONENTS` import keeps the registry tree-shaken into this client chunk; if biome flags it unused, drop the named import and keep only `DuesPerkIcon`.

- [ ] **Step 2: Write the server page**

Mirror the `fees` page's gate (`hasAdminRole("finance")` → `redirect("/admin")`).

```tsx
// apps/portal/src/app/admin/settings/dues-perks/page.tsx
import Link from "next/link";
import { redirect } from "next/navigation";

import { DUES_PERKS_CONTENT_KEY, type DuesPerk } from "@playa-os/portal-data/contracts/dues-perks";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";

import { getOrgContent } from "@/lib/content/get-org-content";

import { saveDuesPerks } from "./actions";
import { PerksEditor } from "./perks-editor";

export default async function DuesPerksSettingsPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId } = await requireOrgContext();
  const row = await getOrgContent(orgId, DUES_PERKS_CONTENT_KEY);
  const initialPerks = (row?.valueRich as DuesPerk[] | null) ?? [];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          &larr; Settings
        </Link>
        <h1 className="mt-2 font-bold text-3xl">What Dues Cover</h1>
        <p className="mt-2 text-base-content/60">
          These perks appear on the member &ldquo;Pay Camp Dues&rdquo; page. Leave empty to hide the section.
        </p>
      </div>

      <div className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <PerksEditor initialPerks={initialPerks} saveAction={saveDuesPerks} />
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Run the portal build**

Run: `pnpm --filter @playa-os/portal run build`
Expected: build succeeds (no RSC boundary / "use client" errors).

- [ ] **Step 4: Commit**

```bash
git add apps/portal/src/app/admin/settings/dues-perks/perks-editor.tsx apps/portal/src/app/admin/settings/dues-perks/page.tsx
git commit -m "feat(dues): admin dues-perks editor page"
```

---

## Task 5: Link the perks page from settings index

**Files:**
- Modify: `apps/portal/src/app/admin/settings/page.tsx`

**Dependencies:** Task 4

**Verification:** `pnpm --filter @playa-os/portal run build`; manual: settings index shows a "What Dues Cover" card linking to `/admin/settings/dues-perks`.

**Approval Gate:** none

**Linear Sync:** Comment with build result; mark done after pass.

- [ ] **Step 1: Add a settings card**

Find the grid of settings cards in `admin/settings/page.tsx` (the `grid gap-6 md:grid-cols-2` block). Add a new card matching the existing markup pattern. Pick an icon already imported there, or add one (e.g. `Gift`) to the existing `lucide-react` import.

```tsx
{/* What Dues Cover */}
<div className="card bg-base-100 shadow">
  <div className="card-body">
    <h2 className="card-title flex items-center gap-2">
      <Gift className="h-5 w-5" />
      What Dues Cover
    </h2>
    <p className="text-base-content/60 text-sm">The perks shown on the member Pay Camp Dues page.</p>
    <p className="mb-4 text-base-content/60 text-sm">Edit the labels and icons members see.</p>
    <Link href="/admin/settings/dues-perks" className="text-primary text-sm hover:underline">
      Edit dues perks &rarr;
    </Link>
  </div>
</div>
```

If `Gift` is not already imported, add it to the existing `import { ... } from "lucide-react";` line.

- [ ] **Step 2: Run the portal build**

Run: `pnpm --filter @playa-os/portal run build`
Expected: build succeeds.

- [ ] **Step 3: Commit**

```bash
git add apps/portal/src/app/admin/settings/page.tsx
git commit -m "feat(dues): link dues-perks editor from settings index"
```

---

## Task 6: Render perks on pay-dues from org_content

**Files:**
- Modify: `apps/portal/src/app/member/pay-dues/page.tsx`

**Dependencies:** Tasks 1, 2

**Verification:** `pnpm --filter @playa-os/portal run build`; manual: with perks configured the card lists them with icons; with none, the card is hidden.

**Approval Gate:** none

**Linear Sync:** Comment with build result + manual note; mark done after build passes.

- [ ] **Step 1: Add imports + read perks**

At the top of `pay-dues/page.tsx`, add:

```ts
import { DUES_PERKS_CONTENT_KEY, type DuesPerk } from "@playa-os/portal-data/contracts/dues-perks";

import { DuesPerkIcon } from "@/components/payments/dues-perk-icons";
import { getOrgContent } from "@/lib/content/get-org-content";
```

In the page body, after `const { orgId, userId } = await requireOrgContext();`, read the perks:

```ts
const perksRow = await getOrgContent(orgId, DUES_PERKS_CONTENT_KEY);
const duesPerks = (perksRow?.valueRich as DuesPerk[] | null) ?? [];
```

- [ ] **Step 2: Replace the hardcoded "What Your Dues Cover" card**

Replace the entire `<Card title={duesCoverTitle}> … </Card>` block (the one with the `[<BatteryCharging .../>, …].map(...)` icon array) with a perks-driven version, and only render it when there are perks:

```tsx
{duesPerks.length > 0 && (
  <Card title={duesCoverTitle}>
    <RichText html={duesCoverIntroHtml} className="text-base-content/60 text-sm" />
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {duesPerks.map((perk, i) => (
        <DuesCoverItem key={`${perk.label}-${i}`} icon={<DuesPerkIcon name={perk.icon} />} label={perk.label} />
      ))}
    </div>
  </Card>
)}
```

- [ ] **Step 3: Delete the now-dead hardcoded perk code**

Remove from `pay-dues/page.tsx`:
- `const DUES_COVER_LABELS_WITH_MEALS = [...]`
- `const DUES_COVER_LABELS_WITHOUT_MEALS = [...]`
- `function getDefaultDuesCoverLabels() {...}`
- `const duesCoverLabels = getDefaultDuesCoverLabels();`
- The unused Lucide imports that were only for the perk array: `BatteryCharging, DoorOpen, Gift, Music, Package, Refrigerator, ShowerHead, Umbrella, Utensils`.
  Keep `CheckCircle` (paid alert) and `Info` (checkout help) — verify each remaining import is still referenced before deleting. Keep `getCampFeatures` import ONLY if still used elsewhere in the file; if its sole use was `getDefaultDuesCoverLabels`, remove it too.

Keep `duesCoverTitle` and `duesCoverIntroHtml` (still used by the new card).

- [ ] **Step 4: Run biome + build**

Run: `npx biome check apps/portal/src/app/member/pay-dues/page.tsx`
Expected: 0 errors (no unused imports).
Run: `pnpm --filter @playa-os/portal run build`
Expected: build succeeds.

- [ ] **Step 5: Commit**

```bash
git add apps/portal/src/app/member/pay-dues/page.tsx
git commit -m "feat(dues): render Pay Dues perks from org_content, drop hardcoded labels"
```

---

## Task 7: Add `contact_email` column to organizations

**Files:**
- Create: `supabase/migrations/<timestamp>_add_org_contact_email.sql`
- Modify: `packages/db/src/schema/schema.ts` (via `db:pull` + manual confirm)

**Dependencies:** None

**Verification:** `grep -n "contactEmail" packages/db/src/schema/schema.ts` shows the column; `pnpm --filter @playa-os/db run build` (or `pnpm build:packages`) succeeds.

**Approval Gate:** **PAUSE** — migration touches the shared `organizations` table and schema shape. The spec calls this an ADR-relevant schema change; confirm with the controller before applying to remote (Supabase auto-applies on merge to main). Adding a nullable `text` column is additive/low-risk, but the gate is required because it is a schema-shape change.

**Linear Sync:** Comment with the migration SQL + the schema diff; do not mark done until the controller approves the migration.

- [ ] **Step 1: Create the migration**

Run: `supabase migration new add_org_contact_email`
Put this in the generated file:

```sql
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS contact_email text;
```

- [ ] **Step 2: Add the column to the Drizzle schema**

Prefer `pnpm db:pull` then apply the standard post-pull fixes (`.claude/skills/db-regen`). If pulling is not viable in this environment, add the column manually to the `organizations` pgTable in `packages/db/src/schema/schema.ts`, after `description`:

```ts
    contactEmail: text("contact_email"),
```

- [ ] **Step 3: Rebuild the db package**

Run: `pnpm build:packages`
Expected: succeeds; `contactEmail` resolves on `organizations`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations packages/db/src/schema/schema.ts
git commit -m "feat(org): add organizations.contact_email column"
```

---

## Task 8: Plumb `contactEmail` through Platform settings data + action

**Files:**
- Modify: `apps/platform/src/app/orgs/[orgId]/settings/data.ts`
- Modify: `apps/platform/src/app/orgs/[orgId]/settings/actions.ts`
- Test: `apps/platform/src/app/orgs/[orgId]/settings/actions.test.ts`

**Dependencies:** Task 7

**Verification:** `pnpm --filter @playa-os/platform test -- --run settings/actions`

**Approval Gate:** none

**Linear Sync:** Comment with the test result; mark done after pass.

- [ ] **Step 1: Extend the data layer**

In `data.ts`:
- Add `contactEmail: string | null;` to `OrgSettings`.
- Add `contactEmail?: string | null;` to `UpdateOrgSettingsFields`.
- Add `contactEmail: organizations.contactEmail,` to the `getOrgSettings` select.
- In `updateOrgSettings`, add: `if (fields.contactEmail !== undefined) updates.contactEmail = fields.contactEmail;`

- [ ] **Step 2: Write the failing action test**

Add to `actions.test.ts` (follow the file's existing mock setup for `requirePlatformUser`/`requireOrgAccess`/`updateOrgSettings`; mirror the existing `updateGeneral` test). Capture the `updateOrgSettings` mock to assert the persisted value.

```ts
it("updateGeneral saves a valid contactEmail", async () => {
  const res = await updateGeneral("org-1", { name: "Camp X", description: null, tagline: null, contactEmail: "help@camp.org" });
  expect(res).toEqual({ success: true });
  expect(updateOrgSettingsMock).toHaveBeenCalledWith("org-1", expect.objectContaining({ contactEmail: "help@camp.org" }));
});

it("updateGeneral clears contactEmail when empty", async () => {
  const res = await updateGeneral("org-1", { name: "Camp X", description: null, tagline: null, contactEmail: "" });
  expect(res).toEqual({ success: true });
  expect(updateOrgSettingsMock).toHaveBeenCalledWith("org-1", expect.objectContaining({ contactEmail: null }));
});

it("updateGeneral rejects an invalid contactEmail", async () => {
  const res = await updateGeneral("org-1", { name: "Camp X", description: null, tagline: null, contactEmail: "not-an-email" });
  expect(res.success).toBe(false);
});
```

If the existing `updateGeneral` tests pass an object without `contactEmail`, update them to include `contactEmail: null` (the field is now part of `GeneralInput`).

- [ ] **Step 2b: Run to verify it fails**

Run: `pnpm --filter @playa-os/platform test -- --run settings/actions`
Expected: FAIL — `contactEmail` not on `GeneralInput` / not validated.

- [ ] **Step 3: Extend the action**

In `actions.ts`:
- Add `contactEmail: string | null;` to `GeneralInput`.
- In `updateGeneral`, after the `name` validation, validate + normalize the email and pass it through:

```ts
const emailParsed = z
  .union([z.literal(""), z.string().email()])
  .safeParse(input.contactEmail ?? "");
if (!emailParsed.success) return { success: false, error: "Contact email must be a valid email address." };
const contactEmail = emailParsed.data === "" ? null : emailParsed.data;

return toResult(
  updateOrgSettings(orgId, {
    name: name.data,
    description: input.description,
    tagline: input.tagline,
    contactEmail,
  }),
  orgId,
);
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @playa-os/platform test -- --run settings/actions`
Expected: PASS (incl. the 3 new cases).

- [ ] **Step 5: Commit**

```bash
git add apps/platform/src/app/orgs/[orgId]/settings/data.ts apps/platform/src/app/orgs/[orgId]/settings/actions.ts apps/platform/src/app/orgs/[orgId]/settings/actions.test.ts
git commit -m "feat(org): plumb contactEmail through platform settings data + action"
```

---

## Task 9: Contact Email input in Platform General form

**Files:**
- Modify: `apps/platform/src/app/orgs/[orgId]/settings/general-form.tsx`
- Modify: `apps/platform/src/app/orgs/[orgId]/settings/page.tsx`
- Test: `apps/platform/src/app/orgs/[orgId]/settings/general-form.test.tsx`

**Dependencies:** Task 8

**Verification:** `pnpm --filter @playa-os/platform test -- --run general-form` then `pnpm --filter @playa-os/platform run build`

**Approval Gate:** none

**Linear Sync:** Comment with test + build result; mark done after pass.

- [ ] **Step 1: Write the failing form test**

Add to `general-form.test.tsx` (mirror existing render/submit tests; the existing harness mocks `actions.updateGeneral`):

```tsx
it("submits the contactEmail", async () => {
  const updateGeneral = vi.fn().mockResolvedValue({ success: true });
  render(
    <GeneralForm
      initialValues={{ name: "Camp X", slug: "camp-x", description: null, tagline: null, contactEmail: "old@camp.org" }}
      actions={{ updateGeneral }}
    />,
  );
  const input = screen.getByLabelText("Contact Email");
  fireEvent.change(input, { target: { value: "new@camp.org" } });
  fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
  await waitFor(() =>
    expect(updateGeneral).toHaveBeenCalledWith(expect.objectContaining({ contactEmail: "new@camp.org" })),
  );
});
```

Update the existing `GeneralForm` render calls in this test file to include `contactEmail: null` in `initialValues` (the prop type now requires it).

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @playa-os/platform test -- --run general-form`
Expected: FAIL — no "Contact Email" field / `contactEmail` missing from props.

- [ ] **Step 3: Update the form**

In `general-form.tsx`:
- Add `contactEmail: string | null` to the `initialValues` prop type.
- Add state: `const [contactEmail, setContactEmail] = useState(initialValues.contactEmail ?? "");`
- Add to the submit payload: `contactEmail: contactEmail.trim() || null,`
- Add an input field after the Tagline fieldset:

```tsx
<fieldset className="fieldset">
  <legend className="fieldset-legend">Contact Email</legend>
  <input
    type="email"
    aria-label="Contact Email"
    className="input input-bordered w-full bg-base-200"
    value={contactEmail}
    onChange={(e) => setContactEmail(e.target.value)}
    maxLength={254}
    disabled={isPending}
    placeholder="help@yourcamp.org"
  />
  <p className="mt-1 text-base-content/60 text-xs">Shown to members who need financial assistance.</p>
</fieldset>
```

- [ ] **Step 4: Pass `contactEmail` from the page**

In `settings/page.tsx`, the `<GeneralForm initialValues={{ … }}>` block — add `contactEmail: settings.contactEmail,`.

- [ ] **Step 5: Run test + build**

Run: `pnpm --filter @playa-os/platform test -- --run general-form`
Expected: PASS.
Run: `pnpm --filter @playa-os/platform run build`
Expected: build succeeds.

- [ ] **Step 6: Commit**

```bash
git add apps/platform/src/app/orgs/[orgId]/settings/general-form.tsx apps/platform/src/app/orgs/[orgId]/settings/page.tsx apps/platform/src/app/orgs/[orgId]/settings/general-form.test.tsx
git commit -m "feat(org): Contact Email field in platform General settings"
```

---

## Task 10: pay-dues assistance blurb uses org contactEmail

**Files:**
- Modify: `apps/portal/src/app/member/pay-dues/page.tsx`

**Dependencies:** Task 7

**Verification:** `npx biome check apps/portal/src/app/member/pay-dues/page.tsx` (0 errors) + `pnpm --filter @playa-os/portal run build`; manual: with `contact_email` set the assistance blurb links `mailto:`; unset → no link, fallback copy.

**Approval Gate:** none

**Linear Sync:** Comment with build + manual note; mark done after build passes.

- [ ] **Step 1: Load the org's contact email**

The page already queries `profiles`/org-scoped tables. Add a minimal org lookup. Add `organizations` to the existing `@playa-os/db/schema` import, and add this to the `Promise.all([...])` array (with a matching destructured name, e.g. `orgRow`):

```ts
db.query.organizations.findFirst({
  where: eq(organizations.id, orgId),
  columns: { contactEmail: true },
}),
```

Destructure `orgRow` alongside the other results, then:

```ts
const assistanceEmail = orgRow?.contactEmail ?? null;
```

- [ ] **Step 2: Replace the env-derived email block**

Remove:

```ts
const { budgetEmail: _budgetEmail, contactEmail: _contactEmail } = getCampBranding();
const budgetEmail = _budgetEmail || _contactEmail;
```

Replace the `financialAssistanceBodyHtml` assignment with one driven by `assistanceEmail` (mailto only when present):

```ts
const reachOut = assistanceEmail
  ? `Please don't hesitate to reach out to <a href="mailto:${assistanceEmail}">${assistanceEmail}</a>.`
  : "Please don't hesitate to reach out to your camp leadership.";
const financialAssistanceBodyHtml =
  minAmount != null
    ? `If ${formatCurrency(minAmount)} is out of reach for you this year, we have a limited number of scholarships available. ${reachOut}`
    : `If camp dues are out of reach for you this year, we have a limited number of scholarships available. ${reachOut}`;
```

- [ ] **Step 3: Remove the now-unused `getCampBranding` import**

If `getCampBranding` is no longer referenced in the file (it was only used for the email), remove it from the `@/config/camp` import. Verify with grep before removing — `getCampFeatures` may share that import line.

Run: `grep -n "getCampBranding" apps/portal/src/app/member/pay-dues/page.tsx`
Expected after edit: no matches.

- [ ] **Step 4: biome + build**

Run: `npx biome check apps/portal/src/app/member/pay-dues/page.tsx`
Expected: 0 errors.
Run: `pnpm --filter @playa-os/portal run build`
Expected: build succeeds.

- [ ] **Step 5: Commit**

```bash
git add apps/portal/src/app/member/pay-dues/page.tsx
git commit -m "feat(dues): financial-assistance email from org contact_email, drop env path"
```

---

## Task 12: Remove DEFAULT_WIDGET_ID fallback (resolveWidgetId → null)

**Files:**
- Modify: `packages/portal-data/src/contracts/givebutter-widgets.ts` — `resolveWidgetId` returns `string | null`; remove `DEFAULT_WIDGET_ID` usage as a silent fallback (keep the const exported only if still referenced by admin UI, else remove).
- Modify callers: `apps/portal/src/app/member/pay-dues/pay-dues-client.tsx`, `apps/portal/src/components/payments/pay-dues-modal.tsx` (legacy), and any other caller (grep `resolveWidgetId`).
- Tests: update `givebutter-widgets` contract tests for the null return.

**Dependencies:** None (independent of pay-dues page edits).

**Verification:** `npx vitest run givebutter-widgets` (contract) + `npx vitest run pay-dues` (callers); `pnpm build:packages`; `pnpm --filter @playa-os/portal run build`.

**Approval Gate:** none

**Linear Sync:** Comment with the resolveWidgetId signature change + caller list + test results.

Detail: `resolveWidgetId` keeps exact-match then fallback-tier-key match, but step 3 returns `null` instead of `DEFAULT_WIDGET_ID`. `pay-dues-client.tsx` `widgetId` becomes `string | null`; when null, render no `<GivebutterWidget>` (the page-level zero state in Task 13 covers the member UX). `GivebutterWidget` should also guard an empty/missing id. The legacy `pay-dues-modal.tsx` hardcoded id at line ~57 should read from config or be removed if dead — verify it's still imported by a live route first; if dead, leave untouched and note it.

---

## Task 13: pay-dues whole-page zero state

**Files:** Modify `apps/portal/src/app/member/pay-dues/page.tsx`.

**Dependencies:** Task 12.

**Verification:** `pnpm --filter @playa-os/portal run build`; manual: no tiers OR no dues widget → zero-state card replaces the tier/widget flow.

**Approval Gate:** none

**Linear Sync:** Comment with build result + the zero-state condition.

Detail: compute `hasActiveDuesWidget` from the loaded widgets (active widget in the `dues` category). `duesConfigured = duesTiers.length > 0 && hasActiveDuesWidget`. When `!duesConfigured`, render one zero-state `<Card>` ("Your camp hasn't finished setting up dues yet — please check back later or contact your camp leadership.") instead of the `PayDuesClient` / tier-empty branch. Keep the paid-state alert behavior. Subsumes the existing `duesTiers.length === 0` card.

---

## Task 14: Section-visibility contract + admin "Dues Page" toggles

**Files:**
- Modify: `packages/portal-data/src/contracts/dues-perks.ts` — add `DUES_SECTIONS_CONTENT_KEY = "dues_page_sections"`, `interface DuesSectionFlags { rvNote; partnerNote; checkoutHelp; financialAssistance: boolean }`, `resolveDuesSectionFlags(raw: unknown): DuesSectionFlags` (defaults all true). + tests.
- Modify: `apps/portal/src/app/admin/settings/dues-perks/actions.ts` — add `saveDuesSections(flags)` (`requireAdminContext()`, Zod-validate booleans, `saveOrgContent(DUES_SECTIONS_CONTENT_KEY, { valueRich })`). + tests.
- Modify: `apps/portal/src/app/admin/settings/dues-perks/page.tsx` — rename heading to "Dues Page", load section flags, render a checkbox group (new client component or extend `perks-editor`).
- Create: `apps/portal/src/app/admin/settings/dues-perks/sections-editor.tsx` (client checkbox group) — or fold into perks-editor.
- Modify: `apps/portal/src/app/admin/settings/page.tsx` — the settings-index card label/desc → "Dues Page".

**Dependencies:** None (contract + admin only).

**Verification:** `npx vitest run dues-perks` (contract + actions); `pnpm --filter @playa-os/portal run build`.

**Approval Gate:** none

**Linear Sync:** Comment with new contract symbols + action test results + build.

Detail: defaults-all-true so unset orgs keep showing every section. `resolveDuesSectionFlags` coerces a partial/missing jsonb object to a full flags object (missing key → true). Checkbox group saves all four flags at once.

---

## Task 15: pay-dues section gating

**Files:** Modify `apps/portal/src/app/member/pay-dues/page.tsx`.

**Dependencies:** Tasks 13, 14.

**Verification:** `pnpm --filter @playa-os/portal run build`; manual: toggling each flag hides/shows its section.

**Approval Gate:** none

**Linear Sync:** Comment with build + the four gated sections.

Detail: read `getOrgContent(orgId, DUES_SECTIONS_CONTENT_KEY)` → `resolveDuesSectionFlags(row?.valueRich)`. Gate: Financial assistance card on `flags.financialAssistance` (AND existing `!scholarshipRow`), RV card on `flags.rvNote` (AND existing `hasRV`), Partner card on `flags.partnerNote`, Checkout help on `flags.checkoutHelp`. Pure additive boolean ANDs on existing conditions.

---

## Task 16: DB-driven Givebutter-widgets admin dropdown

**Files:** Modify `apps/portal/src/app/admin/settings/givebutter-widgets/page.tsx` (+ its `actions.ts`/data if needed).

**Dependencies:** None.

**Verification:** `pnpm --filter @playa-os/portal run build`; manual: dues tier `<select>` shows real configured tiers (name + amount), not "Base ($995)"; no tiers → link to `/admin/settings/fees`.

**Approval Gate:** none

**Linear Sync:** Comment with build + before/after of the dropdown options.

Detail: replace the hardcoded `tierLabels` for the `dues` category with options derived from `getDuesTiers(year, orgId)`. Map widget `tierKey` ↔ fee tier via the existing `getDuesTierKey` logic (investigate the exact relationship first — report it). Preserve RV + donation category options unchanged. Remove hardcoded dollar amounts. If no dues tiers configured, render a zero state with a link to `/admin/settings/fees`. Remove the "Hardcoded fallback: pd5yyj" UI note (Task 12 removes that fallback).

---

## Task 17: Refactor all dues-touched files (thin-orchestrator decomposition)

**Runs AFTER Tasks 12–16 (refactor the final state, not a moving target). Uses the `/refactor` skill.**

**Goal:** Decompose the dues feature files into small, single-responsibility units, Martin-Fowler style, so they're maintainable and reviewable. Target **~100 lines per file**; extract hooks, pure functions, selectors/derivations, and sub-components into their own files; each extracted unit gets its **own focused test suite** (no "god" test files covering everything). Prefer a **thin orchestrator**: the page/component composes small pieces it imports.

**Scope (dues-specific files touched on this branch):**
- `apps/portal/src/app/member/pay-dues/page.tsx` (the big one — extract data loading, eligibility/blocked-tier derivation, section-flag + perks reads, the section sub-components, the zero-state, `DuesCoverItem`).
- `apps/portal/src/app/member/pay-dues/pay-dues-client.tsx` (extract the widget-id `useMemo`/selector + the tier-save handler hook).
- `apps/portal/src/app/admin/settings/dues-perks/{page,perks-editor,sections-editor,actions}.tsx`.
- `apps/portal/src/app/admin/settings/givebutter-widgets/page.tsx` (T16 output).
- `apps/portal/src/components/payments/{dues-perk-icons,givebutter-widget}.tsx`.
- `packages/portal-data/src/contracts/{dues-perks,givebutter-widgets}.ts` (split if a file mixes type/const/logic concerns; keep barrel exports stable).
- NOT in scope: the Platform `general-form.tsx`/`data.ts`/`actions.ts` (shared platform settings, not dues-specific — leave to avoid unrelated churn) and the `organizations` schema.

**Constraints:**
- **Behavior-preserving** — no functional change. Every existing test must still pass; move/rename tests to sit beside their extracted unit.
- The ~100-line target is a strong guideline, not a hard fail: a file that is irreducibly a single cohesive unit (e.g. a contract's icon-name tuple) may exceed it — but a 450-line page must be broken up. Use judgment; report any file you intentionally left over 100 lines with the reason.
- Keep public import paths stable where other code imports them (barrels/re-exports), or update all importers.
- Match existing repo patterns (feature-scoped folders, `use-*.ts` hooks, `*-section.tsx` sub-components, selectors as pure functions).

**Dependencies:** Tasks 12–16 (all dues feature changes landed).

**Verification:**
- `npx vitest run pay-dues dues-perks givebutter-widgets dues-perk-icons` — all green (moved tests included).
- `pnpm --filter @playa-os/portal run build` + `pnpm build:packages` — green.
- `npx biome check` the changed dirs — 0 errors.
- Spot-check: the orchestrator page imports its extracted pieces and is itself small.

**Approval Gate:** **PAUSE** before starting — this is a large multi-file refactor; confirm the file-by-file decomposition plan with the controller first (present the proposed split before executing). It should be run via the `/refactor` skill with subagents per file-cluster.

**Linear Sync:** Comment with the before/after file map (each original file → the units it was split into) and the test-suite-per-unit list.

---

## Task 11: Full verification + PR

**Files:** none (verification only)

**Dependencies:** Tasks 1–10

**Verification:** all three gates below pass.

**Approval Gate:** **PAUSE** before opening the PR — confirm with the controller (per project Git rules: verify biome + build + tests before push).

**Linear Sync:** Post the final verification output; mark the issue done after the PR is open + `merge-queue` label added.

- [ ] **Step 1: Lint**

Run: `npx biome check apps/portal/src apps/platform/src packages/portal-data/src packages/db/src`
Expected: 0 errors (run `npx biome check --write` to auto-fix formatting).

- [ ] **Step 2: Tests**

Run: `pnpm --filter @playa-os/portal --filter @playa-os/platform --filter @playa-os/portal-data test -- --run --pool=forks`
Expected: all pass (note known pre-existing DB-integration failures listed in CLAUDE.md are unrelated).

- [ ] **Step 3: Builds**

Run: `pnpm --filter @playa-os/portal run build && pnpm --filter @playa-os/platform run build`
Expected: both succeed.

- [ ] **Step 4: Open the PR**

```bash
git push -u origin feat/configurable-dues-perks
gh pr create --title "feat(dues): configurable Pay Dues perks + per-org contact email" --body "Configurable 'What Your Dues Cover' perks (org_content + curated Lucide set) and per-org financial-assistance contact email (organizations.contact_email, edited in Platform General). Spec: docs/superpowers/specs/2026-06-16-configurable-dues-perks-design.md"
gh pr edit <num> --add-label merge-queue
```

---

## Self-Review Notes

- **Spec coverage:** Perks storage (T1), icon set/renderer (T2), admin action (T3), admin page (T4), settings link (T5), pay-dues render + hardcode removal (T6) — covers Piece 1. Schema column (T7), platform data/action (T8), platform form (T9), pay-dues email (T10) — covers Piece 2. Verification/PR (T11).
- **ADR note:** T7 adds a column to `organizations`. Per CLAUDE.md, schema-shape changes can be ADR-shaped; a single additive nullable column likely qualifies for `[no-adr]` with a one-line reason in the commit body — confirm at the T7 approval gate.
- **Type consistency:** `DuesPerk { label, icon }`, `DUES_PERK_ICON_NAMES`, `DUES_PERKS_CONTENT_KEY` used identically across T1–T6. `contactEmail` (camel) / `contact_email` (snake) consistent across T7–T10. `saveDuesPerks`, `DuesPerkIcon`, `DUES_PERK_ICON_COMPONENTS`, `PerksEditor` names stable.
- **Cache:** action does NOT call `revalidatePath` (CLAUDE.md guardrail); relies on `getOrgContent`'s 60s `unstable_cache` revalidate. Acceptable lag for member-facing content.
