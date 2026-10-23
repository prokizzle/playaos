# Avatar Editor & Photo Gate Design

## Goal

Replace the immediate-upload photo flow with a crop-first modal editor, and add a soft photo gate that prompts members to upload a headshot early in onboarding.

## Architecture

**Option B: Shared `AvatarEditorModal`** — one reusable modal handles all crop/upload logic, triggered from both the profile page and the photo gate step. The existing `uploadPhoto` server action is unchanged; the editor feeds it a cropped blob.

## Components

### `AvatarEditorModal` (`src/components/member/avatar-editor-modal.tsx`)
Reusable client component using `react-avatar-editor`. Props: `open`, `onClose`, `initialImage?: File | string | null` (for editing existing photo, accepts a File or URL), `onSave(url: string)`.

- 1:1 square crop (matches directory avatar circles)
- Zoom slider
- On Save: `editorRef.current.getImageScaledToCanvas().toBlob(blob => ...)` → wrap in `FormData` → call `uploadPhoto(formData)` → close and update displayed URL
- On Cancel: close without uploading

### Updated `PhotoUpload` (`src/app/(portal)/member/profile/photo-upload.tsx`)
- Removes immediate-upload-on-select behavior
- File picker → opens `AvatarEditorModal` with selected file
- When photo exists: adds "Edit Photo" button that opens `AvatarEditorModal` preloaded with current photo URL

### `PhotoGateStep` (`src/app/(portal)/member/onboarding/photo-gate-step.tsx`)
Gate step UI for the dashboard banner when photo gate is incomplete.

- Headshot instructions: shoulders & above, playa photo preferred, may be printed at camp
- "Upload Photo" button → file picker → `AvatarEditorModal`
- "Upload Later" link → sets session cookie `photo_gate_skipped=1`, hides banner for the session (gate remains incomplete in checklist)

## Gate Integration

### Gate order
`active` → **`photo`** → `profile` → `shift` → `shelter`

Photo appears after the hard active gate (dues + waiver) and before profile data collection, capturing it early in the onboarding flow.

### Gate behavior
Soft gate — never hard-locks any feature. Shows as an incomplete checklist item on the dashboard. "Upload Later" suppresses the banner for ~1 day via a persistent cookie (`photo_gate_skipped=1`, expires after 1 day); the item remains incomplete until a photo is uploaded.

### Code changes
- `GateCheckInput`: add `hasProfilePhoto?: boolean`
- `checkPhotoGate()`: new function in `src/lib/gates/index.ts`; unlocked when `hasProfilePhoto === true`
- `checkAllGates()`: include `photo` in return type and readiness calculation
- `src/lib/gates/server.ts`: add `profile_photo_path` to select, map to `hasProfilePhoto`
- `src/lib/gates/bulk.ts`: add `profile_photo_path` to raw SQL and mapping

## Data Flow

1. User selects file → `AvatarEditorModal` opens
2. User crops → clicks Save
3. `canvas.toBlob()` → `FormData` with `photo` blob
4. `uploadPhoto(formData)` (existing server action, unchanged)
5. Supabase storage `photos` bucket, `profiles.profile_photo_path` updated
6. `invalidate.memberProfile()` fires
7. Photo gate re-checks on next page load via `profile_photo_path`

## Schema Changes

None. `profiles.profile_photo_path` already exists.

## Package Addition

```
pnpm add react-avatar-editor
pnpm add -D @types/react-avatar-editor
```

## Out of Scope

- Rotation controls (zoom only for simplicity)
- Animated GIF support
- Admin bulk photo management
