# Contract System Mobile Parity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Match the admin web app's Phase 3 contract UX improvements in the mobile app — pre-fill legal name, success confirmation, view signed copy, and modal scroll fix.

**Architecture:** All changes are to existing files. The API already returns `signatureId` and `signedPdfPath` — we just need to consume them. The signing modal gains a two-state view (form/success), the document row gains a download button, and the modal layout gets restructured for better scrolling.

**Tech Stack:** React Native, React Native Paper (MD3), TanStack Query, Expo Router, TypeScript

**Spec:** `docs/superpowers/specs/2026-04-10-contract-system-mobile-parity-design.md`

---

## Task 1: Type & API Alignment

**Files:**
- Modify: `types/documents.ts`
- Modify: `types/sign-document.ts`
- Modify: `hooks/use-documents.ts`
- Modify: `__tests__/hooks/use-documents.test.ts`

- [ ] **Step 1: Add test for new fields in `mapDocumentFromApi`**

In `__tests__/hooks/use-documents.test.ts`, add a new test after the existing ones:

```typescript
it('maps signatureId and signedPdfPath from API', () => {
  const doc = mapDocumentFromApi({
    id: 'd3',
    title: 'Agreement',
    type: 'agreement',
    status: 'signed',
    isRequired: true,
    signatureId: 'sig-123',
    signedPdfPath: '/storage/signed/agreement.pdf',
  });
  expect(doc.signatureId).toBe('sig-123');
  expect(doc.signedPdfPath).toBe('/storage/signed/agreement.pdf');
});

it('maps snake_case signature fields', () => {
  const doc = mapDocumentFromApi({
    id: 'd4',
    title: 'Waiver',
    type: 'waiver',
    status: 'signed',
    isRequired: true,
    signature_id: 'sig-456',
    signed_pdf_path: '/storage/signed/waiver.pdf',
  });
  expect(doc.signatureId).toBe('sig-456');
  expect(doc.signedPdfPath).toBe('/storage/signed/waiver.pdf');
});

it('returns null for missing signature fields', () => {
  const doc = mapDocumentFromApi({
    id: 'd5',
    title: 'Policy',
    type: 'policy',
    status: 'pending',
    isRequired: false,
  });
  expect(doc.signatureId).toBeNull();
  expect(doc.signedPdfPath).toBeNull();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run __tests__/hooks/use-documents.test.ts`
Expected: FAIL — `signatureId` and `signedPdfPath` are not mapped.

- [ ] **Step 3: Add fields to `Document` interface**

In `types/documents.ts`, add two fields to the `Document` interface after the `htmlContent` field:

```typescript
/** Signature record ID (present when document is signed). */
signatureId: string | null;
/** Storage path for the signed PDF (used to fetch download URL). */
signedPdfPath: string | null;
```

- [ ] **Step 4: Update `SignDocumentResponse`**

In `types/sign-document.ts`, replace the entire `SignDocumentResponse` interface:

```typescript
export interface SignDocumentResponse {
  success: boolean;
  signatureId: string;
  signedPdfPath?: string | null;
}
```

- [ ] **Step 5: Update `mapDocumentFromApi`**

In `hooks/use-documents.ts`, add these two lines at the end of the return object in `mapDocumentFromApi`, after the `htmlContent` line:

```typescript
signatureId: (r.signatureId ?? r.signature_id ?? null) as string | null,
signedPdfPath: (r.signedPdfPath ?? r.signed_pdf_path ?? null) as string | null,
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npx vitest run __tests__/hooks/use-documents.test.ts`
Expected: All tests PASS.

- [ ] **Step 7: Commit**

```bash
git add types/documents.ts types/sign-document.ts hooks/use-documents.ts __tests__/hooks/use-documents.test.ts
git commit -m "feat: add signatureId and signedPdfPath to document types and API mapping"
```

---

## Task 2: Pre-fill Legal Name from Profile

**Files:**
- Modify: `components/member/sign-document-modal.tsx`
- Modify: `app/(member)/documents.tsx`

- [ ] **Step 1: Add `defaultLegalName` prop to `SignDocumentModal`**

In `components/member/sign-document-modal.tsx`, update the `SignDocumentModalProps` interface to add:

```typescript
defaultLegalName?: string;
```

Add `defaultLegalName` to the destructured props:

```typescript
export function SignDocumentModal({
  document,
  visible,
  onDismiss,
  onSign,
  isPending,
  defaultLegalName,
}: SignDocumentModalProps) {
```

- [ ] **Step 2: Use `defaultLegalName` in the visibility reset**

In `components/member/sign-document-modal.tsx`, update the `useEffect` that resets state when `visible` changes. Change `setLegalName('')` to:

```typescript
setLegalName(defaultLegalName ?? '');
```

Add `defaultLegalName` to the dependency array:

```typescript
}, [visible, defaultLegalName]);
```

- [ ] **Step 3: Pass profile name from documents screen**

In `app/(member)/documents.tsx`, import the profile hook:

```typescript
import { useProfile } from '@/hooks/use-profile';
```

Inside `DocumentsScreen`, call the hook:

```typescript
const { data: profile } = useProfile();
```

Then pass the name to `SignDocumentModal`. Update the `<SignDocumentModal` JSX to add:

```typescript
defaultLegalName={
  profile?.firstName && profile?.lastName
    ? `${profile.firstName} ${profile.lastName}`
    : undefined
}
```

- [ ] **Step 4: Manual verification**

Open the app, navigate to Documents, tap "Sign" on a pending document. The legal name field should be pre-filled with your profile name. Clear it and type a different name to confirm it's editable.

- [ ] **Step 5: Commit**

```bash
git add components/member/sign-document-modal.tsx app/\(member\)/documents.tsx
git commit -m "feat: pre-fill legal name from profile in signing modal"
```

---

## Task 3: Success Confirmation After Signing

**Files:**
- Modify: `components/member/sign-document-modal.tsx`
- Modify: `app/(member)/documents.tsx`

- [ ] **Step 1: Change `onSign` return type and add state**

In `components/member/sign-document-modal.tsx`, update the `SignDocumentModalProps` interface. Change `onSign`:

```typescript
onSign: (documentId: string, signatureDataUrl: string, legalName: string) => Promise<string>;
```

Add a new state variable after the existing state declarations:

```typescript
const [signingState, setSigningState] = useState<'form' | 'success'>('form');
const [signedSignatureId, setSignedSignatureId] = useState<string | null>(null);
```

- [ ] **Step 2: Update `handleSign` to capture `signatureId`**

In `components/member/sign-document-modal.tsx`, update `handleSign` to transition to success state instead of letting the parent dismiss:

```typescript
const handleSign = async () => {
  if (!document || !legalName.trim() || !agreed || !hasSignatureInk) return;
  const dataUrl = await signaturePadRef.current?.exportSignature();
  if (!dataUrl) {
    useToastStore.getState().showToast('error', 'Please add your signature.');
    return;
  }
  const signatureId = await onSign(document.id, dataUrl, legalName.trim());
  setSignedSignatureId(signatureId);
  setSigningState('success');
};
```

- [ ] **Step 3: Reset state on modal close**

Update the `useEffect` that resets on `visible` change. Add resets for the new state:

```typescript
useEffect(() => {
  if (visible) {
    setSigningDate(getCurrentDateInputValue());
    setLegalName(defaultLegalName ?? '');
    setHasSignatureInk(false);
    setAgreed(false);
    setSigningState('form');
    setSignedSignatureId(null);
  }
}, [visible, defaultLegalName]);
```

- [ ] **Step 4: Add the success view**

In `components/member/sign-document-modal.tsx`, import `Icon` from `react-native-paper` (add to the existing import line):

```typescript
import { Button, Checkbox, Icon, Modal, Portal, TextInput, useTheme } from 'react-native-paper';
```

Also import `useGetDocumentDownloadUrl` and `openUrl`:

```typescript
import { useGetDocumentDownloadUrl } from '@/hooks/use-documents';
import { openUrl } from '@/lib/browser';
```

Inside the component, add the download URL hook:

```typescript
const getDownloadUrl = useGetDocumentDownloadUrl();
```

Add a handler for the download button:

```typescript
const handleViewSignedPdf = () => {
  if (!document?.signedPdfPath) return;
  getDownloadUrl.mutate(document.signedPdfPath, {
    onSuccess: (result) => {
      void openUrl(result.url);
    },
    onError: () => {
      useToastStore.getState().showToast('error', 'Could not load the signed document.');
    },
  });
};
```

- [ ] **Step 5: Render success state in the modal**

In the component's return, wrap the existing modal content in a conditional. Replace the `<ScrollView>...</ScrollView>` block inside the `<Modal>` with:

```tsx
{signingState === 'success' ? (
  <View style={styles.successContainer}>
    <Icon source="check-circle" size={64} color={theme.colors.primary} />
    <Text style={[styles.successTitle, { color: theme.colors.onSurface }]}>
      Document Signed!
    </Text>
    <Text style={[styles.successSubtitle, { color: theme.colors.onSurfaceVariant }]}>
      Signed on {signingDate}
    </Text>
    {document?.signedPdfPath && (
      <Button
        mode="outlined"
        onPress={handleViewSignedPdf}
        loading={getDownloadUrl.isPending}
        disabled={getDownloadUrl.isPending}
        icon="file-download"
        style={styles.successButton}
      >
        View Signed PDF
      </Button>
    )}
    <Button mode="contained" onPress={onDismiss} style={styles.successButton}>
      Done
    </Button>
  </View>
) : (
  /* existing ScrollView content goes here — this will be restructured in Task 5 */
  <ScrollView showsVerticalScrollIndicator={false}>
    {/* ...all existing form content unchanged... */}
  </ScrollView>
)}
```

- [ ] **Step 6: Add success styles**

Add to the `StyleSheet.create()`:

```typescript
successContainer: {
  alignItems: 'center',
  justifyContent: 'center',
  paddingVertical: 32,
  paddingHorizontal: 16,
  gap: 12,
},
successTitle: {
  fontSize: 22,
  fontWeight: '600',
  marginTop: 8,
},
successSubtitle: {
  fontSize: 14,
},
successButton: {
  marginTop: 4,
  alignSelf: 'stretch',
},
```

- [ ] **Step 7: Update documents screen handler to return `signatureId`**

In `app/(member)/documents.tsx`, update `handleSignSubmit` to return the `signatureId` instead of dismissing the modal:

```typescript
async function handleSignSubmit(documentId: string, signatureDataUrl: string, legalName: string): Promise<string> {
  try {
    const result = await signDocument.mutateAsync({ documentId, signatureDataUrl, legalName });
    return result.signatureId;
  } catch (e: unknown) {
    logger.captureException(e, { context: 'document-sign', documentId });
    useToastStore
      .getState()
      .showToast('error', getUserErrorMessage(e, 'document-sign', 'Failed to sign document.'));
    throw e;
  }
}
```

Remove `setSigningDocument(null)` from the try block — the modal now dismisses itself via the "Done" button calling `onDismiss`.

- [ ] **Step 8: Manual verification**

Open the app, sign a document. After signing succeeds, the modal should show the success screen with a green checkmark, the signed date, a "View Signed PDF" button (if `signedPdfPath` is present), and a "Done" button. Tap "Done" to dismiss. Tap "View Signed PDF" to open the PDF in the browser.

- [ ] **Step 9: Commit**

```bash
git add components/member/sign-document-modal.tsx app/\(member\)/documents.tsx
git commit -m "feat: show success confirmation with PDF download after signing"
```

---

## Task 4: View Signed Copy on Document Row

**Files:**
- Modify: `components/member/document-row.tsx`

- [ ] **Step 1: Add download URL hook and imports**

In `components/member/document-row.tsx`, add imports:

```typescript
import { useGetDocumentDownloadUrl } from '@/hooks/use-documents';
import { useToastStore } from '@/stores/toast-store';
```

Inside the `DocumentRow` component, add:

```typescript
const getDownloadUrl = useGetDocumentDownloadUrl();
```

- [ ] **Step 2: Add handler for viewing signed copy**

Add a handler inside `DocumentRow`:

```typescript
const handleViewSignedCopy = () => {
  if (!doc.signedPdfPath) return;
  getDownloadUrl.mutate(doc.signedPdfPath, {
    onSuccess: (result) => {
      void openUrl(result.url);
    },
    onError: () => {
      useToastStore.getState().showToast('error', 'Could not load the signed document.');
    },
  });
};
```

- [ ] **Step 3: Update the button rendering**

In `components/member/document-row.tsx`, replace the existing signed doc "View" button block:

```tsx
{doc.url && doc.status === 'signed' && (
  <Button mode="outlined" compact onPress={() => openUrl(doc.url!)}>
    View
  </Button>
)}
```

With:

```tsx
{doc.status === 'signed' && doc.signedPdfPath && (
  <Button
    mode="outlined"
    compact
    onPress={handleViewSignedCopy}
    loading={getDownloadUrl.isPending}
    disabled={getDownloadUrl.isPending}
    icon="file-document"
  >
    View Signed Copy
  </Button>
)}
{doc.status === 'signed' && !doc.signedPdfPath && doc.url && (
  <Button mode="outlined" compact onPress={() => openUrl(doc.url!)}>
    View
  </Button>
)}
```

- [ ] **Step 4: Manual verification**

Open the app, navigate to Documents > Signed tab. A signed document with a `signedPdfPath` should show "View Signed Copy" button. Tap it — should show loading, then open the PDF in browser. A signed document without `signedPdfPath` but with `url` should still show the old "View" button.

- [ ] **Step 5: Commit**

```bash
git add components/member/document-row.tsx
git commit -m "feat: add View Signed Copy button for signed documents"
```

---

## Task 5: Modal Scroll Fix

**Files:**
- Modify: `components/member/sign-document-modal.tsx`

- [ ] **Step 1: Import `KeyboardAvoidingView` and `Platform`**

In `components/member/sign-document-modal.tsx`, update the React Native import:

```typescript
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
```

- [ ] **Step 2: Restructure the form layout**

Replace the `<ScrollView showsVerticalScrollIndicator={false}>...</ScrollView>` block (the form state branch, not the success state) with this structure:

```tsx
<KeyboardAvoidingView
  behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
  style={styles.flex}
>
  <ScrollView style={styles.flex} showsVerticalScrollIndicator={false}>
    <View style={styles.header}>
      <Text style={[styles.title, { color: theme.colors.onSurface }]}>Sign document</Text>
      <Text
        style={[styles.subtitle, { color: theme.colors.onSurfaceVariant }]}
        numberOfLines={1}
      >
        {document.title}
      </Text>
    </View>

    {document.description && (
      <Text style={[styles.description, { color: theme.colors.onSurfaceVariant }]}>
        {document.description}
      </Text>
    )}

    {canShowPreview(document) && (
      <View style={styles.previewContainer}>
        <Text style={[styles.sectionLabel, { color: theme.colors.onSurface }]}>
          Review document
        </Text>
        <DocumentPreview document={document} />
      </View>
    )}

    <View style={styles.fieldContainer}>
      <TextInput
        mode="outlined"
        label="Legal Name"
        placeholder="Your full legal name"
        value={legalName}
        onChangeText={setLegalName}
        autoComplete="name"
        autoCapitalize="words"
      />
    </View>

    <View style={styles.fieldContainer}>
      <TextInput
        mode="outlined"
        label="Date"
        value={signingDate}
        editable={false}
        right={<TextInput.Icon icon="calendar" disabled />}
      />
    </View>

    <View style={styles.fieldContainer}>
      <Text style={[styles.fieldLabel, { color: theme.colors.onSurface }]}>Signature</Text>
      <SignaturePad
        ref={signaturePadRef}
        onSignatureChange={(url) => {
          if (!url) setHasSignatureInk(false);
        }}
        onDrawingStart={() => setHasSignatureInk(true)}
        height={150}
      />
    </View>
  </ScrollView>

  <View style={styles.footer}>
    <View style={styles.agreementContainer}>
      <Checkbox.Item
        label="I have read and agree to the terms of this document. I understand that my electronic signature is legally binding."
        status={agreed ? 'checked' : 'unchecked'}
        onPress={() => setAgreed(!agreed)}
        style={styles.checkboxItem}
        labelStyle={styles.checkboxLabel}
      />
    </View>

    <View style={styles.buttonRow}>
      <Button mode="outlined" onPress={onDismiss} disabled={isPending} style={styles.button}>
        Cancel
      </Button>
      <Button
        mode="contained"
        onPress={handleSign}
        disabled={!canSign || isPending}
        loading={isPending}
        style={styles.button}
      >
        Sign document
      </Button>
    </View>
  </View>
</KeyboardAvoidingView>
```

- [ ] **Step 3: Add new styles**

Add to the `StyleSheet.create()`:

```typescript
flex: {
  flex: 1,
},
footer: {
  borderTopWidth: StyleSheet.hairlineWidth,
  borderTopColor: '#e0e0e0',
  paddingTop: 12,
},
```

- [ ] **Step 4: Manual verification**

Open a document with a long contract (HTML content). The document preview and fields should scroll, while the checkbox and buttons stay pinned at the bottom. Tap the legal name field — the keyboard should push the content up without covering the input. Test on both iOS and Android.

- [ ] **Step 5: Commit**

```bash
git add components/member/sign-document-modal.tsx
git commit -m "fix: restructure signing modal so footer stays pinned during scroll"
```

---

## Task 6: Final Verification & Lint

- [ ] **Step 1: Run all tests**

Run: `npm test`
Expected: All tests pass.

- [ ] **Step 2: Run lint**

Run: `npm run lint`
Expected: No errors.

- [ ] **Step 3: Full manual flow test**

1. Open Documents screen
2. Sign a pending document — legal name should be pre-filled
3. After signing, success screen appears with checkmark and date
4. Tap "View Signed PDF" — opens in browser
5. Tap "Done" — modal closes
6. In Signed tab, tap "View Signed Copy" on a signed doc — opens in browser
7. Open another pending document with long content — footer stays pinned, content scrolls
8. Verify the onboarding gate still works (blocks if unsigned docs remain, links to Documents)
9. Test on both iOS and Android

- [ ] **Step 4: Commit any lint fixes**

```bash
git add -A
git commit -m "chore: lint fixes for contract system mobile parity"
```
