# Contract System Member UX — Mobile Parity with Admin Web App

**Date:** 2026-04-10
**Status:** Approved
**Scope:** 4 focused improvements to the existing document signing flow

## Context

The admin web app completed a 3-phase contract system overhaul. Phase 3 added member UX improvements that the mobile app needs to match. The mobile app hits the same Supabase backend and the same API routes (`/api/member/documents`, `/api/member/documents/download-url`, `/api/member/documents/sign`).

The API already returns the new fields (`signatureId`, `signedPdfPath`) — the mobile app just needs to consume them.

## Existing Code

| File | Role |
|------|------|
| `components/member/sign-document-modal.tsx` | Paper Modal with signature pad, legal name, date, agree checkbox |
| `components/member/document-preview.tsx` | Inline preview for HTML/file/external docs |
| `components/member/document-row.tsx` | Card row for each document in the list |
| `components/onboarding/document-signing-gate.tsx` | Full-screen gate blocking portal until docs signed |
| `hooks/use-documents.ts` | TanStack Query hooks for documents API |
| `types/documents.ts` | Document type with status/type enums |
| `types/sign-document.ts` | SignDocumentRequest/Response types |
| `app/(member)/documents.tsx` | Documents screen with tab switcher and signing modal |
| `app/(member)/_layout.tsx` | Member layout with onboarding gate router |

## Features

### 1. Type & API Alignment

**Files:** `types/documents.ts`, `types/sign-document.ts`, `hooks/use-documents.ts`

Add two fields to the `Document` interface:

```typescript
signatureId: string | null;
signedPdfPath: string | null;
```

Update `SignDocumentResponse`:

```typescript
export interface SignDocumentResponse {
  success: boolean;
  signatureId: string;
  signedPdfPath?: string | null;
}
```

Update `mapDocumentFromApi` in `hooks/use-documents.ts` to map `signatureId` and `signedPdfPath` (with snake_case fallbacks like existing fields).

### 2. Pre-fill Legal Name from Profile

**Files:** `components/member/sign-document-modal.tsx`, `app/(member)/documents.tsx`

Add an optional `defaultLegalName` prop to `SignDocumentModal`:

```typescript
interface SignDocumentModalProps {
  // ...existing props
  defaultLegalName?: string;
}
```

When `visible` becomes true, initialize the `legalName` state to `defaultLegalName ?? ''` instead of always `''`. The user can still edit the field.

The documents screen passes the profile name. It already has access to profile data via the auth store or can use `useMyProfile()` from `hooks/use-profile.ts`. Pass `${profile.firstName} ${profile.lastName}` as `defaultLegalName`.

### 3. Success Confirmation After Signing

**Files:** `components/member/sign-document-modal.tsx`, `app/(member)/documents.tsx`

Add a `signingState` to the modal: `'form' | 'success'`.

**Callback change:** `onSign` returns `signatureId` and `signedPdfPath` instead of void:

```typescript
onSign: (documentId: string, signatureDataUrl: string, legalName: string) => Promise<{ signatureId: string; signedPdfPath: string | null }>;
```

**Flow:**
1. User signs -> `handleSign` calls `onSign` -> receives `{ signatureId, signedPdfPath }`
2. Modal transitions to `signingState: 'success'`
3. Success view shows:
   - Green checkmark icon (Paper `Icon` with `check-circle`)
   - "Document Signed!" heading
   - Signed date (formatted from current date)
   - "View Signed PDF" button — calls `useGetDocumentDownloadUrl` with the document's `signedPdfPath`, then opens via `openUrl`
   - "Done" button — calls `onDismiss`
4. When modal closes (via Done or dismiss), reset `signingState` back to `'form'`

**Documents screen change:** `handleSignSubmit` uses `signDocument.mutateAsync` return value to get `signatureId`, returns it to the modal instead of calling `setSigningDocument(null)`.

### 4. View Signed Copy on Document Row

**Files:** `components/member/document-row.tsx`

For signed documents that have a `signedPdfPath`, replace the current `doc.url` "View" button with a "View Signed Copy" button:

- On press: call `useGetDocumentDownloadUrl` with `doc.signedPdfPath`, then `openUrl(result.url)`
- Show loading state on the button while the URL is being fetched
- If the doc has no `signedPdfPath` but has `doc.url`, fall back to the existing behavior (open `doc.url` directly)

### 5. Signing Modal Scroll Fix

**File:** `components/member/sign-document-modal.tsx`

Restructure the modal layout from a single `ScrollView` wrapping everything to:

```text
Modal
  View (flex: 1, column)
    ScrollView (flex: 1)
      Header (title, subtitle)
      Description
      Document preview
      Legal name input
      Date input
      Signature pad
    View (footer, outside scroll)
      Agree checkbox
      Button row (Cancel / Sign)
```

The footer (checkbox + buttons) stays pinned at the bottom. The scrollable area contains the document content and input fields.

Wrap with `KeyboardAvoidingView` (behavior `'padding'` on iOS, `'height'` on Android) so the legal name input isn't covered by the keyboard.

## Files Changed

| File | Change |
|------|--------|
| `types/documents.ts` | Add `signatureId`, `signedPdfPath` to `Document` |
| `types/sign-document.ts` | Add `signatureId` to `SignDocumentResponse` |
| `hooks/use-documents.ts` | Map new fields in `mapDocumentFromApi` |
| `components/member/sign-document-modal.tsx` | Pre-fill name, success state, scroll restructure, keyboard avoiding |
| `components/member/document-row.tsx` | "View Signed Copy" button with loading state |
| `app/(member)/documents.tsx` | Pass `defaultLegalName`, return `signatureId` from sign handler |

No new app code files. No new dependencies.

## Testing

- Unit tests for `mapDocumentFromApi` with new fields (existing test file)
- Unit test for `SignDocumentResponse` type alignment
- Manual test: pre-filled name appears on modal open, can be edited
- Manual test: success state renders after signing, download button works
- Manual test: "View Signed Copy" on document row fetches URL and opens
- Manual test: modal scrolls with fixed footer on long contracts
- Manual test: keyboard doesn't cover legal name input
- Test on both iOS and Android simulators
