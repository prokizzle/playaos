# Avatar Editor & Photo Gate Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a crop-first avatar editor to profile photo upload, and add a soft photo gate that prompts members to upload a headshot early in onboarding.

**Architecture:** A reusable `AvatarEditorModal` (react-avatar-editor canvas, 1:1 crop) is triggered from the profile page and a new `PhotoGateStep` dashboard banner. The existing `uploadPhoto` server action is unchanged — the editor feeds it a cropped blob. A new `photo` gate sits between `active` and `profile` in the checklist, with a "Upload Later" session cookie skip.

**Tech Stack:** Next.js 16 (App Router), React, react-avatar-editor, Supabase storage, DaisyUI, Vitest

---

### Task 1: Install react-avatar-editor

**Files:**
- Modify: `package.json` (via pnpm)

**Step 1: Install the package**

```bash
pnpm add react-avatar-editor
pnpm add -D @types/react-avatar-editor
```

**Step 2: Verify types resolve**

```bash
npx tsc --noEmit 2>&1 | grep avatar
```
Expected: no output (no errors).

**Step 3: Commit**

```bash
git add package.json pnpm-lock.yaml
git commit -m "chore: add react-avatar-editor"
```

---

### Task 2: Add photo gate logic

**Files:**
- Modify: `src/lib/gates/index.ts`
- Test: `src/lib/gates/index.test.ts`

**Context:** `GateCheckInput` is the shared input type. `checkAllGates()` returns a typed object with one key per gate. `CampReadinessChecklist` receives that object and renders each gate section.

**Step 1: Write failing tests**

In `src/lib/gates/index.test.ts` (create if it doesn't exist — check first with `ls src/lib/gates/`). Add at the bottom:

```ts
import { checkPhotoGate, checkAllGates } from "./index";

describe("checkPhotoGate", () => {
  it("returns unlocked when profile photo exists", () => {
    const result = checkPhotoGate({ hasProfilePhoto: true });
    expect(result.status).toBe("unlocked");
    expect(result.requirements[0].status).toBe("complete");
  });

  it("returns locked when no profile photo", () => {
    const result = checkPhotoGate({ hasProfilePhoto: false });
    expect(result.status).toBe("locked");
    expect(result.requirements[0].status).toBe("incomplete");
  });

  it("returns locked when hasProfilePhoto is undefined", () => {
    const result = checkPhotoGate({});
    expect(result.status).toBe("locked");
  });
});

describe("checkAllGates includes photo", () => {
  it("includes photo gate in result", () => {
    const result = checkAllGates({ hasProfilePhoto: true });
    expect(result.photo).toBeDefined();
    expect(result.photo.gate).toBe("photo");
  });

  it("includes photo requirements in overallReadiness", () => {
    const withPhoto = checkAllGates({ hasProfilePhoto: true });
    const withoutPhoto = checkAllGates({ hasProfilePhoto: false });
    expect(withPhoto.overallReadiness).toBeGreaterThan(withoutPhoto.overallReadiness);
  });
});
```

**Step 2: Run to confirm failure**

```bash
pnpm test -- "gates/index" 2>&1 | tail -10
```
Expected: FAIL — `checkPhotoGate is not a function`

**Step 3: Add `hasProfilePhoto` to `GateCheckInput` in `src/lib/gates/index.ts`**

In the `GateCheckInput` interface, add after `hasInterviewerSetup`:

```ts
// Photo
hasProfilePhoto?: boolean;
```

Also add `"photo"` to the `GateType` union:

```ts
export type GateType = "active" | "shift" | "shelter" | "profile" | "admin" | "photo";
```

**Step 4: Add `checkPhotoGate()` function**

Add after `checkProfileGate()` (around line 200):

```ts
/**
 * Check Photo Gate: Profile photo uploaded
 * Soft gate — never hard-locks features. Prompts early in onboarding.
 */
export function checkPhotoGate(input: GateCheckInput): GateResult {
  const hasPhoto = input.hasProfilePhoto === true;
  return {
    gate: "photo",
    status: hasPhoto ? "unlocked" : "locked",
    requirements: [
      {
        id: "profile_photo",
        label: "Profile photo",
        status: hasPhoto ? "complete" : "incomplete",
        actionUrl: hasPhoto ? undefined : "/member/profile",
        actionLabel: hasPhoto ? undefined : "Upload photo",
      },
    ],
  };
}
```

**Step 5: Update `checkAllGates()` to include `photo`**

Find `checkAllGates()`. Add:
- `const photo = checkPhotoGate(input);` alongside the other checks
- Add `...photo.requirements` to `allRequirements` (after active, before profile)
- Add `photo` to the return object
- Update the return type to include `photo: GateResult`

The return object should be:
```ts
return { active, photo, profile, shift, shelter, admin, overallReadiness };
```

**Step 6: Run tests to confirm pass**

```bash
pnpm test -- "gates/index" 2>&1 | tail -10
```
Expected: all new tests pass.

**Step 7: Commit**

```bash
git add src/lib/gates/index.ts src/lib/gates/index.test.ts
git commit -m "feat(gates): add photo gate — checkPhotoGate + checkAllGates"
```

---

### Task 3: Wire photo gate into gate server and bulk

**Files:**
- Modify: `src/lib/gates/server.ts`
- Modify: `src/lib/gates/bulk.ts`

**Context:** `fetchGateCheckInput()` in `server.ts` builds the `GateCheckInput` from DB queries. `bulk.ts` has a single large Drizzle SQL query that builds inputs for all members at once.

**Step 1: Update `server.ts`**

In `fetchGateCheckInput()`, find the profile select:
```ts
.select("name, phone, emergency_contact_name, emergency_contact_phone, dietary_restrictions, tshirt_size, role")
```
Add `profile_photo_path` to the select:
```ts
.select("name, phone, emergency_contact_name, emergency_contact_phone, dietary_restrictions, tshirt_size, role, profile_photo_path")
```

In the return object at the bottom, add after `isAdmin, hasInterviewerSetup`:
```ts
hasProfilePhoto: !!profile?.profile_photo_path,
```

**Step 2: Update `bulk.ts`**

In the `type Row` definition, add:
```ts
profile_photo_path: string | null;
```

In the raw SQL `SELECT`, add after `p.tshirt_size`:
```ts
p.profile_photo_path,
```

In the `.map((row) => { ... })` block, add `profile_photo_path` to the `input` object:
```ts
hasProfilePhoto: !!row.profile_photo_path,
```

Also update the `outstandingItems` loop to include the photo gate. Find the loop over `[gateResults.active, gateResults.profile, ...]` and add `gateResults.photo`:
```ts
for (const gate of [
  gateResults.active,
  gateResults.photo,
  gateResults.profile,
  gateResults.shift,
  gateResults.shelter,
  gateResults.admin,
]) {
```

**Step 3: Run tests**

```bash
pnpm test 2>&1 | tail -8
```
Expected: all 2527+ tests pass.

**Step 4: Commit**

```bash
git add src/lib/gates/server.ts src/lib/gates/bulk.ts
git commit -m "feat(gates): wire profile_photo_path into server and bulk gate checks"
```

---

### Task 4: Build AvatarEditorModal

**Files:**
- Create: `src/components/member/avatar-editor-modal.tsx`
- Test: `src/components/member/avatar-editor-modal.test.tsx`

**Context:** `react-avatar-editor` exports a default `AvatarEditor` component with a `ref`. Call `ref.current.getImageScaledToCanvas().toBlob()` to get the cropped image. `uploadPhoto` is in `src/app/(portal)/member/profile/actions.ts`.

**Step 1: Write failing test**

```ts
// src/components/member/avatar-editor-modal.test.tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-avatar-editor", () => ({
  default: vi.fn(() => <canvas data-testid="avatar-editor" />),
}));

vi.mock("@/app/(portal)/member/profile/actions", () => ({
  uploadPhoto: vi.fn().mockResolvedValue({ success: true, url: "https://example.com/photo.jpg" }),
}));

import { AvatarEditorModal } from "./avatar-editor-modal";

describe("AvatarEditorModal", () => {
  it("renders nothing when not open", () => {
    const { container } = render(
      <AvatarEditorModal open={false} onClose={vi.fn()} onSave={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders editor when open with a file", () => {
    const file = new File(["img"], "test.jpg", { type: "image/jpeg" });
    render(
      <AvatarEditorModal open={true} onClose={vi.fn()} onSave={vi.fn()} initialImage={file} />,
    );
    expect(screen.getByTestId("avatar-editor")).toBeInTheDocument();
  });

  it("renders editor when open with an existing URL", () => {
    render(
      <AvatarEditorModal
        open={true}
        onClose={vi.fn()}
        onSave={vi.fn()}
        initialImage="https://example.com/existing.jpg"
      />,
    );
    expect(screen.getByTestId("avatar-editor")).toBeInTheDocument();
  });

  it("shows Save and Cancel buttons when open", () => {
    const file = new File(["img"], "test.jpg", { type: "image/jpeg" });
    render(
      <AvatarEditorModal open={true} onClose={vi.fn()} onSave={vi.fn()} initialImage={file} />,
    );
    expect(screen.getByRole("button", { name: /save/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /cancel/i })).toBeInTheDocument();
  });
});
```

**Step 2: Run to confirm failure**

```bash
pnpm test -- "avatar-editor-modal" 2>&1 | tail -10
```
Expected: FAIL — cannot find module

**Step 3: Implement the component**

Create `src/components/member/avatar-editor-modal.tsx`:

```tsx
"use client";

import { useRef, useState } from "react";

import AvatarEditor from "react-avatar-editor";

import { uploadPhoto } from "@/app/(portal)/member/profile/actions";

interface AvatarEditorModalProps {
  open: boolean;
  onClose: () => void;
  onSave: (url: string) => void;
  initialImage?: File | string | null;
}

export function AvatarEditorModal({ open, onClose, onSave, initialImage }: AvatarEditorModalProps) {
  const editorRef = useRef<AvatarEditor>(null);
  const [zoom, setZoom] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open || !initialImage) return null;

  async function handleSave() {
    if (!editorRef.current) return;
    setSaving(true);
    setError(null);

    const canvas = editorRef.current.getImageScaledToCanvas();
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          setError("Failed to process image. Please try again.");
          setSaving(false);
          return;
        }
        const formData = new FormData();
        formData.append("photo", blob, "avatar.jpg");
        const result = await uploadPhoto(formData);
        setSaving(false);
        if (result.error) {
          setError(result.error);
        } else if (result.success && result.url) {
          onSave(result.url);
          onClose();
        }
      },
      "image/jpeg",
      0.92,
    );
  }

  return (
    <dialog open className="modal modal-open">
      <div className="modal-box flex flex-col items-center gap-4">
        <h3 className="font-bold text-lg">Crop Your Photo</h3>
        <p className="text-base-content/60 text-sm text-center">
          Drag to reposition. Use the slider to zoom.
        </p>

        <AvatarEditor
          ref={editorRef}
          image={initialImage}
          width={280}
          height={280}
          border={20}
          borderRadius={140}
          scale={zoom}
          color={[0, 0, 0, 0.4]}
        />

        <div className="flex w-full items-center gap-3">
          <span className="text-xs">−</span>
          <input
            type="range"
            min={1}
            max={3}
            step={0.01}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="range range-xs flex-1"
          />
          <span className="text-xs">+</span>
        </div>

        {error && <p className="text-error text-sm">{error}</p>}

        <div className="modal-action w-full justify-center gap-3">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving}>
            {saving ? <span className="loading loading-spinner loading-xs" /> : "Save Photo"}
          </button>
        </div>
      </div>
      <div className="modal-backdrop" onClick={onClose} />
    </dialog>
  );
}
```

**Step 4: Run tests to confirm pass**

```bash
pnpm test -- "avatar-editor-modal" 2>&1 | tail -10
```
Expected: 4 tests pass.

**Step 5: Commit**

```bash
git add src/components/member/avatar-editor-modal.tsx src/components/member/avatar-editor-modal.test.tsx
git commit -m "feat: add AvatarEditorModal with react-avatar-editor crop"
```

---

### Task 5: Update PhotoUpload to use AvatarEditorModal

**Files:**
- Modify: `src/app/(portal)/member/profile/photo-upload.tsx`

**Context:** The current component immediately calls `uploadPhoto` on file select. We need to intercept at file select, open the modal, and upload from the modal instead. Also add an "Edit Photo" button for existing photos.

**Step 1: Replace the component**

```tsx
"use client";

import { useRef, useState } from "react";

import Image from "next/image";

import { Camera, Loader2, Pencil } from "lucide-react";

import { AvatarEditorModal } from "@/components/member/avatar-editor-modal";

interface PhotoUploadProps {
  currentPhotoUrl?: string | null;
  gravatarUrl?: string | null;
  name: string | null;
}

export function PhotoUpload({ currentPhotoUrl, gravatarUrl, name }: PhotoUploadProps) {
  const [photoUrl, setPhotoUrl] = useState(currentPhotoUrl);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const initials = (name ?? "")
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase();

  const displayUrl = photoUrl || gravatarUrl;

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    // Reset input so the same file can be re-selected after cancel
    e.target.value = "";
    setPendingFile(file);
    setModalOpen(true);
  }

  function handleEditExisting() {
    if (!photoUrl) return;
    setPendingFile(null);
    setModalOpen(true);
  }

  function handleSave(url: string) {
    setPhotoUrl(url);
    setPendingFile(null);
  }

  function handleClose() {
    setModalOpen(false);
    setPendingFile(null);
  }

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative">
        <div className="avatar">
          <div className="relative w-24 rounded-full">
            {displayUrl ? (
              <Image src={displayUrl} alt={name ?? ""} fill className="rounded-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-base-200 text-2xl">{initials}</div>
            )}
          </div>
        </div>
      </div>

      <input ref={inputRef} type="file" accept="image/*" onChange={handleFileSelect} className="hidden" />

      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => inputRef.current?.click()}
        >
          <Camera className="mr-1 h-4 w-4" />
          {photoUrl ? "Change Photo" : "Upload Photo"}
        </button>

        {photoUrl && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={handleEditExisting}
            title="Edit crop"
          >
            <Pencil className="h-4 w-4" />
          </button>
        )}
      </div>

      <p className="text-center text-base-content/60 text-xs">
        Playa photo preferred
        <br />
        Used in camp directory
      </p>

      <AvatarEditorModal
        open={modalOpen}
        onClose={handleClose}
        onSave={handleSave}
        initialImage={pendingFile ?? photoUrl ?? undefined}
      />
    </div>
  );
}
```

**Step 2: Run all tests**

```bash
pnpm test 2>&1 | tail -8
```
Expected: all tests pass.

**Step 3: Commit**

```bash
git add src/app/\(portal\)/member/profile/photo-upload.tsx
git commit -m "feat(profile): crop-first photo upload with edit existing support"
```

---

### Task 6: Build PhotoGateStep banner

**Files:**
- Create: `src/app/(portal)/member/onboarding/photo-gate-step.tsx`
- Test: `src/app/(portal)/member/onboarding/photo-gate-step.test.tsx`

**Context:** This is a card shown on the dashboard when the photo gate is incomplete. Has headshot instructions, an upload button → editor modal, and an "Upload Later" link that sets a cookie to hide the card for the session.

**Step 1: Write failing tests**

```ts
// src/app/(portal)/member/onboarding/photo-gate-step.test.tsx
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/member/avatar-editor-modal", () => ({
  AvatarEditorModal: vi.fn(() => null),
}));

import { PhotoGateStep } from "./photo-gate-step";

describe("PhotoGateStep", () => {
  it("renders upload instructions and button", () => {
    render(<PhotoGateStep onSkip={vi.fn()} onSave={vi.fn()} />);
    expect(screen.getByText(/headshot/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /upload photo/i })).toBeInTheDocument();
  });

  it("renders Upload Later link", () => {
    render(<PhotoGateStep onSkip={vi.fn()} onSave={vi.fn()} />);
    expect(screen.getByText(/upload later/i)).toBeInTheDocument();
  });

  it("calls onSkip when Upload Later is clicked", () => {
    const onSkip = vi.fn();
    render(<PhotoGateStep onSkip={onSkip} onSave={vi.fn()} />);
    fireEvent.click(screen.getByText(/upload later/i));
    expect(onSkip).toHaveBeenCalledOnce();
  });
});
```

**Step 2: Run to confirm failure**

```bash
pnpm test -- "photo-gate-step" 2>&1 | tail -10
```
Expected: FAIL — cannot find module

**Step 3: Implement the component**

```tsx
// src/app/(portal)/member/onboarding/photo-gate-step.tsx
"use client";

import { useRef, useState } from "react";

import { Camera } from "lucide-react";

import { AvatarEditorModal } from "@/components/member/avatar-editor-modal";

interface PhotoGateStepProps {
  onSkip: () => void;
  onSave: (url: string) => void;
}

export function PhotoGateStep({ onSkip, onSave }: PhotoGateStepProps) {
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setPendingFile(file);
    setModalOpen(true);
  }

  function handleSave(url: string) {
    setModalOpen(false);
    setPendingFile(null);
    onSave(url);
  }

  return (
    <div className="card bg-primary/5 border border-primary/20 shadow-sm">
      <div className="card-body gap-3">
        <h2 className="card-title text-base">📸 Add Your Headshot</h2>
        <p className="text-sm text-base-content/70">
          We need a headshot (shoulders and above) for the camp directory — and these may be
          printed and displayed in the lounge at camp. A playa photo is encouraged!
        </p>
        <ul className="list-disc list-inside text-sm text-base-content/60 space-y-1">
          <li>Shoulders and above</li>
          <li>Sunglasses are fine</li>
          <li>First-timer? A fun or favourite photo works great</li>
        </ul>

        <input ref={inputRef} type="file" accept="image/*" onChange={handleFileSelect} className="hidden" />

        <div className="card-actions items-center gap-4 pt-1">
          <button
            type="button"
            className="btn btn-primary btn-sm gap-1"
            onClick={() => inputRef.current?.click()}
          >
            <Camera className="h-4 w-4" />
            Upload Photo
          </button>
          <button type="button" className="btn-link text-sm text-base-content/50" onClick={onSkip}>
            Upload later
          </button>
        </div>
      </div>

      <AvatarEditorModal
        open={modalOpen}
        onClose={() => { setModalOpen(false); setPendingFile(null); }}
        onSave={handleSave}
        initialImage={pendingFile ?? undefined}
      />
    </div>
  );
}
```

**Step 4: Run tests to confirm pass**

```bash
pnpm test -- "photo-gate-step" 2>&1 | tail -10
```
Expected: 3 tests pass.

**Step 5: Commit**

```bash
git add src/app/\(portal\)/member/onboarding/photo-gate-step.tsx src/app/\(portal\)/member/onboarding/photo-gate-step.test.tsx
git commit -m "feat: add PhotoGateStep banner with upload instructions and skip"
```

---

### Task 7: Wire photo gate into dashboard and CampReadinessChecklist

**Files:**
- Modify: `src/components/dashboard/camp-readiness-checklist.tsx`
- Modify: `src/app/(portal)/member/dashboard/page.tsx`

**Context:**

`CampReadinessChecklist` receives `gates` and renders a `GateSection` per gate type. Its `gates` prop type is currently `{ active, profile, shift, shelter, admin, overallReadiness }` — needs `photo` added.

The dashboard page (server component) calls `getGateStatuses()` and passes the result down. It also needs to:
1. Read the `photo_gate_skipped` cookie to conditionally show `PhotoGateStep`
2. Render `PhotoGateStep` above the checklist when photo gate is incomplete and cookie not set
3. Pass `gateStatuses.photo` to the checklist

**Step 1: Update `CampReadinessChecklist`**

Find the `CampReadinessChecklistProps` interface and add `photo: GateResult` to the `gates` shape:

```ts
gates: {
  active: GateResult;
  photo: GateResult;
  profile: GateResult;
  shift: GateResult;
  shelter: GateResult;
  admin: GateResult;
  overallReadiness: number;
};
```

In the `CampReadinessChecklist` render, add a `GateSection` for photo between active and profile:

```tsx
<GateSection title="Account Status" gate={active} />
<GateSection title="Profile Photo" gate={gates.photo} />
<GateSection title="Profile Completion" gate={gates.profile} />
```

**Step 2: Update the dashboard page**

At the top of the page file, add imports:

```ts
import { cookies } from "next/headers";
import { PhotoGateStep } from "../onboarding/photo-gate-step";
```

After fetching `gateStatuses`, read the skip cookie:

```ts
const cookieStore = await cookies();
const photoGateSkipped = cookieStore.get("photo_gate_skipped")?.value === "1";
```

Find the `<CampReadinessChecklist>` render. Just above it, add the `PhotoGateStep` conditional:

```tsx
{gateStatuses.photo.status === "locked" && !photoGateSkipped && (
  <PhotoGateStep
    onSkip={() => {
      "use server";
      // cookie is set client-side in the component
    }}
    onSave={() => {}}
  />
)}
```

Wait — `PhotoGateStep` is a client component; callbacks can't be server functions. Instead, make `PhotoGateStep` manage the skip cookie itself client-side using `document.cookie`, and accept no props for skip/save handling. Then use `router.refresh()` after save to re-render the server component.

**Revised Step 2: Update PhotoGateStep to be self-contained**

Go back to `photo-gate-step.tsx` and update it to:
- Set `document.cookie = "photo_gate_skipped=1; path=/; max-age=86400"` on "Upload later" click, then call `router.refresh()` from `next/navigation`
- Call `router.refresh()` after save so the server re-fetches `profile_photo_path`
- Remove `onSkip`/`onSave` props

Updated component signature and logic:

```tsx
"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera } from "lucide-react";
import { AvatarEditorModal } from "@/components/member/avatar-editor-modal";

export function PhotoGateStep() {
  const router = useRouter();
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function handleSkip() {
    document.cookie = "photo_gate_skipped=1; path=/; max-age=86400";
    router.refresh();
  }

  function handleSave(_url: string) {
    setModalOpen(false);
    setPendingFile(null);
    router.refresh();
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setPendingFile(file);
    setModalOpen(true);
  }

  return (
    <div className="card bg-primary/5 border border-primary/20 shadow-sm">
      <div className="card-body gap-3">
        <h2 className="card-title text-base">📸 Add Your Headshot</h2>
        <p className="text-sm text-base-content/70">
          We need a headshot (shoulders and above) for the camp directory — these may be
          printed and displayed in the lounge at camp. A playa photo is encouraged!
        </p>
        <ul className="list-disc list-inside text-sm text-base-content/60 space-y-1">
          <li>Shoulders and above</li>
          <li>Sunglasses are fine</li>
          <li>First-timer? A fun or favourite photo works great</li>
        </ul>

        <input ref={inputRef} type="file" accept="image/*" onChange={handleFileSelect} className="hidden" />

        <div className="card-actions items-center gap-4 pt-1">
          <button
            type="button"
            className="btn btn-primary btn-sm gap-1"
            onClick={() => inputRef.current?.click()}
          >
            <Camera className="h-4 w-4" />
            Upload Photo
          </button>
          <button type="button" className="btn-link text-sm text-base-content/50" onClick={handleSkip}>
            Upload later
          </button>
        </div>
      </div>

      <AvatarEditorModal
        open={modalOpen}
        onClose={() => { setModalOpen(false); setPendingFile(null); }}
        onSave={handleSave}
        initialImage={pendingFile ?? undefined}
      />
    </div>
  );
}
```

Update the tests to remove `onSkip`/`onSave` props and mock `useRouter`.

**Step 3: Wire into dashboard page**

Add to imports:
```ts
import { cookies } from "next/headers";
import { PhotoGateStep } from "../onboarding/photo-gate-step";
```

After `getGateStatuses(supabase, user.id)`:
```ts
const cookieStore = await cookies();
const photoGateSkipped = cookieStore.get("photo_gate_skipped")?.value === "1";
```

In JSX, above `<CampReadinessChecklist>`:
```tsx
{gateStatuses.photo.status === "locked" && !photoGateSkipped && (
  <PhotoGateStep />
)}
{gateStatuses.overallReadiness < 100 && <CampReadinessChecklist gates={gateStatuses} />}
```

**Step 4: Run all tests**

```bash
pnpm test 2>&1 | tail -8
```
Expected: all tests pass.

**Step 5: Run lint**

```bash
npx biome check src/components/member/avatar-editor-modal.tsx src/app/\(portal\)/member/onboarding/photo-gate-step.tsx src/components/dashboard/camp-readiness-checklist.tsx
```
Expected: no issues.

**Step 6: Commit**

```bash
git add src/components/dashboard/camp-readiness-checklist.tsx src/app/\(portal\)/member/dashboard/page.tsx src/app/\(portal\)/member/onboarding/photo-gate-step.tsx src/app/\(portal\)/member/onboarding/photo-gate-step.test.tsx
git commit -m "feat: wire photo gate into dashboard and camp readiness checklist"
```
