# Contract System Phase 3: Member UX — Design Spec

**Goal:** Improve the member signing experience with pre-filled names, signing confirmation with PDF download, persistent signed copy access, sticky footer for long contracts, and a progress bar in the onboarding gate.

**Architecture:** All changes are to existing components — no new files. The `SignDialog` gains a success state and `defaultLegalName` prop. The sign action return type changes from `Result<void>` to `Result<{ signatureId: string }>` to enable signed PDF download. The `DocumentList` adds a "View Copy" button for signed documents. The onboarding gate gets a progress bar.

**Tech Stack:** TypeScript, React, DaisyUI, Supabase

---

## 1. Pre-fill Legal Name

### Props

- `SignDialogProps` adds `defaultLegalName?: string`
- `DocumentListProps` adds `defaultLegalName?: string` (passed through to `SignDialog`)
- `DocumentSigningGateProps` adds `defaultLegalName?: string`

### Behavior

- `SignDialog` initializes `legalName` state with `defaultLegalName ?? ""`
- `resetState()` clears to `""` (not the default)
- User can edit the pre-filled value freely

### Data Source

- `member/documents/page.tsx` fetches profile `first_name` and `last_name` from the authenticated user's profile
- Constructs `defaultLegalName` as `[first_name, last_name].filter(Boolean).join(" ")` — handles null fields gracefully
- Same for the onboarding gate's parent page

### Files

- `src/components/documents/sign-dialog.tsx` — add prop, use in useState init
- `src/components/documents/document-list.tsx` — add prop, pass through to SignDialog
- `src/app/(portal)/member/onboarding/document-signing-gate.tsx` — add prop, pass through
- `src/app/(portal)/member/documents/page.tsx` — fetch profile name, pass to DocumentList
- The onboarding gate's parent page — pass defaultLegalName

---

## 2. Success Confirmation After Signing

### Sign Action Return Type Change

- **Before:** `sign(docId, sigDataUrl, legalName) → Result<void>`
- **After:** `sign(docId, sigDataUrl, legalName) → Result<{ signatureId: string }>`
- `saveDocumentSignature` in `signatures.ts` returns the inserted row ID
- `signDocument` in `member/documents/actions.ts` returns the signature ID
- All callers updated: `SignDialogActions`, `DocumentListActions`, `DocumentSigningGateActions`

### Success State in SignDialog

New state: `signedState: { signatureId: string; signedAt: string } | null`

When `handleSign` succeeds:
- Sets `signedState` with the returned signature ID and current timestamp
- Dialog stays open showing the success view instead of closing

### Success View UI

Replaces the content area and footer when `signedState` is set:

- Green checkmark icon (CheckCircle from lucide-react)
- "Document Signed!" heading
- "Signed on [date]" subtitle
- "Download Signed PDF" button — fetches signed PDF URL, opens in new tab
- "Done" button — calls `handleClose(true)`
- No auto-close timer

### Signed PDF Download

The success view needs to download the signed PDF. It uses `getSignatureDownloadUrl` (already exists as an admin action). For members, add a new `getSignedCopyUrl(signatureId)` action that:
- Verifies the signature belongs to the authenticated user
- Fetches the `signed_pdf_path` from `document_signatures`
- Returns a signed storage URL

### Files

- `src/lib/documents/signatures.ts` — return inserted ID from `saveDocumentSignature`
- `src/components/documents/sign-dialog.tsx` — add signedState, success view, download logic
- `src/app/(portal)/member/documents/actions.ts` — return signatureId, add `getSignedCopyUrl`
- `src/components/documents/document-list.tsx` — update sign action return type
- `src/app/(portal)/member/onboarding/document-signing-gate.tsx` — update sign action return type

---

## 3. View Signed Copy on Document Card

### Document List Changes

For signed documents in the `DocumentList`, add a "View Copy" button between the "View" button and the "Signed" badge.

### Data Requirements

The document object needs the signature ID to fetch the signed PDF. Add `signature_id: string | null` to the `Document` interface in `DocumentList`. The member documents page already fetches signatures joined — extract the ID.

### New Action

`getSignedCopyUrl(signatureId: string) → Result<{ url: string }>` — same action from Section 2, reused here.

### Button Behavior

- Fetches signed URL on click (loading spinner while fetching)
- Opens in new tab
- Only shown when `is_signed && signature_id`

### Files

- `src/components/documents/document-list.tsx` — add signature_id to Document, add getSignedCopyUrl to actions, render button
- `src/app/(portal)/member/documents/page.tsx` — pass signature_id, wire action

---

## 4. Sticky Sign Footer

### Change

In `SignDialog`'s wide layout, the footer div (Cancel/Sign buttons) becomes sticky:

```diff
- <div className="flex gap-2 border-base-300 border-t px-6 py-3">
+ <div className="sticky bottom-0 flex gap-2 border-base-300 border-t bg-base-100 px-6 py-3 shadow-[0_-1px_3px_rgba(0,0,0,0.05)]">
```

- `sticky bottom-0` keeps it visible during scroll
- `bg-base-100` prevents transparency over content
- Subtle top shadow for visual separation
- Only in WideLayout (html/file/external content). CompactLayout doesn't need it.

### Files

- `src/components/documents/sign-dialog.tsx` — update footer class in wide layout

---

## 5. Onboarding Gate Progress Bar

### Change

Replace the plain text progress (`"2 of 4 signed"`) with a DaisyUI progress bar.

```
Before: "2 of 4 signed" (plain text)
After:  [████████░░░░] 2 of 4 signed
```

Using:
```html
<progress className="progress progress-primary w-full" value={signed} max={total} />
<p className="text-center text-base-content/40 text-sm">{signed} of {total} signed</p>
```

### Files

- `src/app/(portal)/member/onboarding/document-signing-gate.tsx` — replace text with progress bar

---

## 6. Scope Exclusions (YAGNI)

- **Email notification of signed copy** — members get the PDF in the dialog, no email needed
- **Signed copy in member profile** — only accessible from the documents page
- **Bulk download of all signed documents** — one at a time is sufficient
- **Auto-close timer on success state** — user controls when they're done
- **Animation/confetti on signing** — simple checkmark is sufficient

---

## 7. File Summary

| File | Action | Changes |
|------|--------|---------|
| `src/lib/documents/signatures.ts` | Modify | Return inserted signature ID |
| `src/components/documents/sign-dialog.tsx` | Modify | defaultLegalName prop, signedState, success view, sticky footer |
| `src/components/documents/signature-form-fields.tsx` | None | No changes needed |
| `src/components/documents/document-list.tsx` | Modify | defaultLegalName prop, signature_id, getSignedCopyUrl action, "View Copy" button |
| `src/app/(portal)/member/documents/page.tsx` | Modify | Fetch profile name, pass signature_id, wire new actions |
| `src/app/(portal)/member/documents/actions.ts` | Modify | Return signatureId from sign, add getSignedCopyUrl |
| `src/app/(portal)/member/onboarding/document-signing-gate.tsx` | Modify | defaultLegalName prop, progress bar, updated sign return type |
| Onboarding gate parent page | Modify | Pass defaultLegalName |
