# Contract System Phase 3: Member UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Improve the member signing experience with pre-filled legal names, signing confirmation with PDF download, persistent signed copy access, sticky footer for long contracts, and a progress bar in the onboarding gate.

**Architecture:** The sign action return type changes from `Result<void>` to `Result<{ signatureId: string }>` to enable signed PDF download. The `SignDialog` gains a success state view and `defaultLegalName` prop. The `DocumentList` adds a "View Copy" button for signed documents. All changes modify existing files — no new files created.

**Tech Stack:** TypeScript, React, DaisyUI, Supabase, Vitest

**Spec:** `docs/superpowers/specs/2026-04-10-contract-system-phase3-design.md`

---

## File Structure

| File | Action | Changes |
|------|--------|---------|
| `src/lib/documents/signatures.ts` | Modify | Return inserted signature ID |
| `src/lib/documents/signatures.test.ts` | Modify | Update test expectations for return value |
| `src/app/(portal)/member/documents/actions.ts` | Modify | Return signatureId from sign, add getSignedCopyUrl |
| `src/components/documents/sign-dialog.tsx` | Modify | defaultLegalName prop, signedState, success view, sticky footer |
| `src/components/documents/sign-dialog.test.tsx` | Modify | Add tests for success state and pre-fill |
| `src/components/documents/document-list.tsx` | Modify | defaultLegalName prop, signature_id, "View Copy" button |
| `src/app/(portal)/member/documents/page.tsx` | Modify | Fetch profile name, pass signature_id, wire new actions |
| `src/app/(portal)/member/onboarding/document-signing-gate.tsx` | Modify | defaultLegalName prop, progress bar |
| `src/app/(portal)/member/layout.tsx` | Modify | Pass defaultLegalName to DocumentSigningGate |

---

## Task 1: Return Signature ID from `saveDocumentSignature`

**Files:**
- Modify: `src/lib/documents/signatures.ts`

The core signing function currently returns `Promise<void>`. Change it to return the inserted signature row ID.

- [ ] **Step 1: Update the function signature and return**

In `src/lib/documents/signatures.ts`, change:

```typescript
// Line 32: change return type
export async function saveDocumentSignature({
  // ... params unchanged
}: SaveDocumentSignatureOptions): Promise<string> {
```

Then change the insert call (around line 141) to return the inserted ID:

```typescript
  const { data: insertedRow, error: insertError } = await dbClient.from("document_signatures").insert({
    document_id: documentId,
    user_id: userId,
    ip_address: ipAddress,
    legal_name: trimmedLegalName,
    signature_image_path: signaturePngPath,
    signed_pdf_path: signedPdfPath,
    user_agent: userAgent,
  }).select("id").single();

  if (insertError) {
    await removeSignatureUpload(storageClient, signaturePngPath, documentId, userId);
    await removeSignedPdfUpload(storageClient, signedPdfPath, documentId, userId);

    if (insertError.code === "23505") {
      throw new ConflictError("Already signed");
    }

    throw new ActionError(insertError.message, "DATABASE");
  }

  return insertedRow.id;
}
```

- [ ] **Step 2: Update existing tests**

In `src/lib/documents/signatures.test.ts` (if it exists) or `src/lib/documents/signed-pdf.test.ts`, update any test that calls `saveDocumentSignature` to expect a string return value. If the mock setup for `dbClient.from("document_signatures").insert(...)` needs updating, add `.select("id").single()` to the mock chain and return `{ data: { id: "test-sig-id" }, error: null }`.

Run: `pnpm test -- src/lib/documents/signatures`
Expected: Tests pass

- [ ] **Step 3: Commit**

```bash
git add src/lib/documents/signatures.ts
git commit -m "feat: return signature ID from saveDocumentSignature"
```

---

## Task 2: Update Member Sign Action and Add `getSignedCopyUrl`

**Files:**
- Modify: `src/app/(portal)/member/documents/actions.ts`

- [ ] **Step 1: Update `signDocument` to return signature ID**

Change the return type and capture the ID:

```typescript
export async function signDocument(
  documentId: string,
  signatureDataUrl: string,
  legalName: string,
): Promise<Result<{ signatureId: string }>> {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      const headersList = await headers();
      const rawIp = headersList.get("x-forwarded-for") || headersList.get("x-real-ip") || "unknown";
      const ip = rawIp.split(",")[0]?.trim() || "unknown";
      const userAgent = headersList.get("user-agent") || "unknown";

      const signatureId = await saveDocumentSignature({
        dbClient: supabase,
        storageClient: supabase,
        documentId,
        userId: user.id,
        signatureDataUrl,
        legalName,
        ipAddress: ip,
        userAgent,
      });

      invalidate.memberDocuments();
      identifyFromDb(user.id);
      track(user.id, EVENTS.DOCUMENT_SIGNED, { documentId });

      return { signatureId };
    },
    { action: "signDocument" },
  );
}
```

- [ ] **Step 2: Add `getSignedCopyUrl` action**

Add after the existing `getDocumentDownloadUrl`:

```typescript
import { DOCUMENT_STORAGE_SIGNED_URL_TTL_SECONDS } from "@/lib/documents/document-signed-url";

export async function getSignedCopyUrl(signatureId: string): Promise<Result<{ url: string }>> {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();

      const { data: sig, error: sigError } = await supabase
        .from("document_signatures")
        .select("signed_pdf_path, signature_image_path, user_id")
        .eq("id", signatureId)
        .single();

      if (sigError || !sig) {
        throw new ActionError("Signature not found", "NOT_FOUND");
      }

      // Members can only access their own signatures
      if (sig.user_id !== user.id) {
        throw new ActionError("Access denied", "FORBIDDEN");
      }

      const storagePath = sig.signed_pdf_path || sig.signature_image_path;
      if (!storagePath) {
        throw new ActionError("No signed document available", "NOT_FOUND");
      }

      const bucket = sig.signed_pdf_path?.startsWith("signed/") ? "documents" : "signatures";
      const { data, error } = await supabase.storage
        .from(bucket)
        .createSignedUrl(storagePath, DOCUMENT_STORAGE_SIGNED_URL_TTL_SECONDS);

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      return { url: data.signedUrl };
    },
    { action: "getSignedCopyUrl" },
  );
}
```

- [ ] **Step 3: Run tests**

Run: `pnpm test -- src/app/(portal)/member/documents/`
Expected: Existing tests pass (or update mocks if needed for the new return type)

- [ ] **Step 4: Commit**

```bash
git add src/app/(portal)/member/documents/actions.ts
git commit -m "feat: return signatureId from sign action, add getSignedCopyUrl"
```

---

## Task 3: Update `SignDialog` — Pre-fill, Success State, Sticky Footer

**Files:**
- Modify: `src/components/documents/sign-dialog.tsx`

This is the largest task. Three changes in one file.

- [ ] **Step 1: Add `defaultLegalName` prop and `signedState`**

Update the `SignDialogProps` interface:

```typescript
export interface SignDialogActions {
  readonly sign: (
    documentId: string,
    signatureDataUrl: string,
    legalName: string,
  ) => Promise<Result<{ signatureId: string }>>;
}

export interface SignDialogProps {
  readonly document: {
    readonly id: string;
    readonly name: string;
    readonly description: string | null;
    readonly content: DocumentContent;
  };
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly actions?: SignDialogActions;
  readonly readOnly?: boolean;
  readonly getDownloadUrl?: (filePath: string) => Promise<Result<{ url: string }>>;
  readonly defaultLegalName?: string;
  readonly getSignedCopyUrl?: (signatureId: string) => Promise<Result<{ url: string }>>;
}
```

Add state and update initialization:

```typescript
const [legalName, setLegalName] = useState(defaultLegalName ?? "");
const [signedState, setSignedState] = useState<{ signatureId: string; signedAt: string } | null>(null);
```

Update `resetState` to clear `signedState` and reset legalName to empty (not default):

```typescript
function resetState() {
  setLegalName("");
  setSignatureDataUrl(null);
  setAgreed(false);
  setError(null);
  setLoading(false);
  setSigningDate(getCurrentDateInputValue());
  setSignedState(null);
}
```

Update `useEffect` for `open` to set `legalName` from default when opening:

```typescript
useEffect(() => {
  if (open) {
    setSigningDate(getCurrentDateInputValue());
    setLegalName(defaultLegalName ?? "");
    // ... rest of existing open logic
  }
  // ... rest unchanged
}, [open, restoreTriggerFocus, defaultLegalName]);
```

- [ ] **Step 2: Update `handleSign` to set success state**

```typescript
async function handleSign() {
  if (readOnly || !actions || !signatureDataUrl || !legalName.trim() || !agreed) return;

  setLoading(true);
  setError(null);

  try {
    const result = await actions.sign(document.id, signatureDataUrl, legalName.trim());
    if (!result.success) {
      setError(result.error);
    } else {
      setSignedState({
        signatureId: result.data.signatureId,
        signedAt: new Date().toLocaleDateString("en-US", { dateStyle: "long" }),
      });
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : "Failed to sign document";
    setError(message);
    logError(e, { action: "SignDialog.sign", extra: { documentId: document.id } });
  } finally {
    setLoading(false);
  }
}
```

- [ ] **Step 3: Add success view component**

Add inside the `SignDialog` function, before the return:

```typescript
async function handleDownloadSignedCopy() {
  if (!signedState || !getSignedCopyUrl) return;
  try {
    const result = await getSignedCopyUrl(signedState.signatureId);
    if (result.success) {
      window.open(result.data.url, "_blank", "noopener,noreferrer");
    } else {
      setError("Failed to load signed document");
    }
  } catch (e) {
    logError(e, { action: "SignDialog.downloadSignedCopy" });
    setError("Failed to load signed document");
  }
}

const successView = signedState ? (
  <div className="flex flex-col items-center justify-center gap-4 py-12">
    <CheckCircle className="h-16 w-16 text-success" />
    <div className="text-center">
      <h3 className="font-bold text-xl">Document Signed!</h3>
      <p className="mt-1 text-base-content/60 text-sm">Signed on {signedState.signedAt}</p>
    </div>
    {getSignedCopyUrl && (
      <button type="button" className="btn btn-outline btn-sm" onClick={handleDownloadSignedCopy}>
        <Download className="h-4 w-4" />
        Download Signed PDF
      </button>
    )}
    <button type="button" className="btn btn-primary" onClick={() => handleClose(true)}>
      Done
    </button>
  </div>
) : null;
```

Add `CheckCircle` and `Download` to the lucide-react import at the top.

- [ ] **Step 4: Render success view when signed**

In the wide layout section, after the header, wrap the content area:

```typescript
{signedState ? (
  successView
) : (
  <>
    {/* existing content area + footer */}
  </>
)}
```

Same pattern for the compact layout.

- [ ] **Step 5: Make footer sticky in wide layout**

Change the footer div class in the wide layout:

```typescript
<div className="sticky bottom-0 flex gap-2 border-base-300 border-t bg-base-100 px-6 py-3 shadow-[0_-1px_3px_rgba(0,0,0,0.05)]">
```

- [ ] **Step 6: Run tests and verify**

Run: `pnpm test -- src/components/documents/sign-dialog`
Expected: Existing tests may need mock updates for the new `sign` return type. Update mock to return `{ success: true, data: { signatureId: "test-id" } }` instead of `{ success: true, data: undefined }`.

- [ ] **Step 7: Commit**

```bash
git add src/components/documents/sign-dialog.tsx
git commit -m "feat: add success state, pre-fill legal name, sticky footer to SignDialog"
```

---

## Task 4: Add Sign Dialog Tests for New Features

**Files:**
- Modify: `src/components/documents/sign-dialog.test.tsx`

- [ ] **Step 1: Add test for pre-filled legal name**

```typescript
it("pre-fills legal name from defaultLegalName prop", () => {
  const content: DocumentContent = { kind: "none" };

  render(
    <SignDialog
      document={{ id: "d1", name: "Test", description: null, content }}
      open={true}
      onOpenChange={noop}
      actions={{ sign: vi.fn() }}
      defaultLegalName="Jane Doe"
    />,
  );

  const input = screen.getByLabelText("Legal Name") as HTMLInputElement;
  expect(input.value).toBe("Jane Doe");
});
```

- [ ] **Step 2: Add test for success state after signing**

```typescript
it("shows success view after successful sign", async () => {
  const content: DocumentContent = { kind: "none" };
  const signAction = vi.fn().mockResolvedValue({ success: true, data: { signatureId: "sig-123" } });

  render(
    <SignDialog
      document={{ id: "d1", name: "Waiver", description: null, content }}
      open={true}
      onOpenChange={noop}
      actions={{ sign: signAction }}
    />,
  );

  // Fill required fields
  await userEvent.type(screen.getByLabelText("Legal Name"), "Jane Doe");
  await userEvent.click(screen.getByText("Mock Sign")); // from SignaturePad mock
  await userEvent.click(screen.getByRole("checkbox"));
  await userEvent.click(screen.getByRole("button", { name: /sign document/i }));

  await waitFor(() => {
    expect(screen.getByText("Document Signed!")).toBeInTheDocument();
  });
  expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
});
```

- [ ] **Step 3: Update existing sign test mock return**

Find the existing test "calls sign action with correct arguments" and update the mock:

```typescript
const signAction = vi.fn().mockResolvedValue({ success: true, data: { signatureId: "test-sig" } });
```

- [ ] **Step 4: Run tests**

Run: `pnpm test -- src/components/documents/sign-dialog`
Expected: All tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/documents/sign-dialog.test.tsx
git commit -m "test: add tests for pre-fill and success state in SignDialog"
```

---

## Task 5: Update `DocumentList` — View Copy Button

**Files:**
- Modify: `src/components/documents/document-list.tsx`

- [ ] **Step 1: Update types and actions interface**

Add `signature_id` to the `Document` interface:

```typescript
interface Document {
  id: string;
  name: string;
  description: string | null;
  document_type: string;
  deadline: string | null;
  file_path: string | null;
  external_url?: string | null;
  html_content?: string | null;
  is_signed: boolean;
  signed_at: string | null;
  signature_id: string | null;  // NEW
}
```

Update `DocumentListActions`:

```typescript
export interface DocumentListActions {
  getDownloadUrl: (filePath: string) => Promise<Result<{ url: string }>>;
  sign: (documentId: string, signatureDataUrl: string, legalName: string) => Promise<Result<{ signatureId: string }>>;
  getSignedCopyUrl: (signatureId: string) => Promise<Result<{ url: string }>>;
}
```

Add `defaultLegalName` to `DocumentListProps`:

```typescript
interface DocumentListProps {
  requiredDocuments: Document[];
  resourceDocuments: Document[];
  pastYearGroups?: PastYearGroup[];
  actions: DocumentListActions;
  defaultLegalName?: string;
}
```

- [ ] **Step 2: Add "View Copy" button to signed document cards**

In the required documents map (around line 125), after the "View" button and before the "Signed" badge, add:

```typescript
{doc.is_signed && doc.signature_id && (
  <ViewSignedCopyButton
    signatureId={doc.signature_id}
    getSignedCopyUrl={actions.getSignedCopyUrl}
  />
)}
```

Add the button component inside the file (above the `DocumentList` export):

```typescript
function ViewSignedCopyButton({
  signatureId,
  getSignedCopyUrl,
}: {
  signatureId: string;
  getSignedCopyUrl: (id: string) => Promise<Result<{ url: string }>>;
}) {
  const [loading, setLoading] = useState(false);

  async function handleClick() {
    setLoading(true);
    try {
      const result = await getSignedCopyUrl(signatureId);
      if (result.success) {
        window.open(result.data.url, "_blank", "noopener,noreferrer");
      }
    } catch (e) {
      logError(e, { action: "ViewSignedCopyButton.click" });
    } finally {
      setLoading(false);
    }
  }

  return (
    <button type="button" className="btn btn-ghost btn-sm" onClick={handleClick} disabled={loading}>
      {loading ? <span className="loading loading-spinner loading-xs" /> : <Download className="h-4 w-4" />}
      View Copy
    </button>
  );
}
```

Add `Download` to the lucide-react import.

- [ ] **Step 3: Pass `defaultLegalName` and `getSignedCopyUrl` through to SignDialog**

In the signing dialog render:

```typescript
{signingDoc && !signingDoc.is_signed && (
  <SignDialog
    document={{
      id: signingDoc.id,
      name: signingDoc.name,
      description: signingDoc.description,
      content: documentToContent(signingDoc),
    }}
    open={!!signingDoc}
    onOpenChange={(open) => !open && setSigningDoc(null)}
    actions={signDialogActions}
    getDownloadUrl={actions.getDownloadUrl}
    defaultLegalName={defaultLegalName}
    getSignedCopyUrl={actions.getSignedCopyUrl}
  />
)}
```

- [ ] **Step 4: Run tests**

Run: `pnpm test -- src/components/documents/document-list`
Expected: Tests pass (update mocks if needed for new action signatures)

- [ ] **Step 5: Commit**

```bash
git add src/components/documents/document-list.tsx
git commit -m "feat: add View Copy button and defaultLegalName to DocumentList"
```

---

## Task 6: Wire Member Documents Page

**Files:**
- Modify: `src/app/(portal)/member/documents/page.tsx`

- [ ] **Step 1: Fetch profile name and pass signature_id**

Update the page to fetch the user's profile name and include signature IDs:

```typescript
import { getDocumentDownloadUrl, getSignedCopyUrl, signDocument } from "./actions";

// After the existing user auth check, fetch profile:
const { data: profile } = await supabase
  .from("profiles")
  .select("first_name, last_name")
  .eq("id", user.id)
  .single();

const defaultLegalName = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ");
```

Update the document transformation to include `signature_id`:

```typescript
const transformedDocuments =
  documents?.map((d) => {
    const signature = d.document_signatures?.find((s) => s.user_id === user.id);
    const doc = d as typeof d & { html_content?: string | null };

    return {
      id: d.id,
      name: d.name,
      description: d.description,
      document_type: d.document_type,
      deadline: d.deadline,
      file_path: d.file_path,
      external_url: d.external_url || null,
      html_content: doc.html_content || null,
      is_signed: !!signature,
      signed_at: signature?.signed_at || null,
      signature_id: signature?.id || null,
    };
  }) || [];
```

Update the actions object:

```typescript
const documentActions: DocumentListActions = {
  getDownloadUrl: getDocumentDownloadUrl,
  sign: signDocument,
  getSignedCopyUrl,
};
```

Pass `defaultLegalName` to `DocumentList`:

```typescript
<DocumentList
  requiredDocuments={requiredDocuments}
  resourceDocuments={resourceDocuments}
  pastYearGroups={pastYearGroups}
  actions={documentActions}
  defaultLegalName={defaultLegalName}
/>
```

- [ ] **Step 2: Verify the build**

Run: `pnpm run build`
Expected: Build succeeds

- [ ] **Step 3: Commit**

```bash
git add src/app/(portal)/member/documents/page.tsx
git commit -m "feat: wire profile name and signed copy URL to member documents page"
```

---

## Task 7: Update Onboarding Gate — Progress Bar + Pre-fill

**Files:**
- Modify: `src/app/(portal)/member/onboarding/document-signing-gate.tsx`
- Modify: `src/app/(portal)/member/layout.tsx`

- [ ] **Step 1: Add progress bar and defaultLegalName to DocumentSigningGate**

Update the props interface:

```typescript
interface DocumentSigningGateProps {
  documents: UnsignedDocument[];
  actions: DocumentSigningGateActions;
  defaultLegalName?: string;
}
```

Update the component to accept and use the new prop:

```typescript
export function DocumentSigningGate({ documents, actions, defaultLegalName }: DocumentSigningGateProps) {
```

Replace the plain text progress (around line 74-76):

```typescript
{/* Replace this: */}
{/* <p className="mt-1 text-base-content/40 text-sm">
  {totalCount - unsignedCount} of {totalCount} signed
</p> */}

{/* With this: */}
<div className="mx-auto mt-3 w-full max-w-xs">
  <progress
    className="progress progress-primary w-full"
    value={totalCount - unsignedCount}
    max={totalCount}
  />
  <p className="mt-1 text-center text-base-content/40 text-sm">
    {totalCount - unsignedCount} of {totalCount} signed
  </p>
</div>
```

Pass `defaultLegalName` to the `SignDialog`:

```typescript
{signingDoc && !signedIds.has(signingDoc.id) && (
  <SignDialog
    document={{
      id: signingDoc.id,
      name: signingDoc.name,
      description: signingDoc.description,
      content: classifyContent({
        html_content: signingDoc.html_content,
        file_path: signingDoc.file_path,
        external_url: signingDoc.external_url,
      }),
    }}
    open={!!signingDoc}
    onOpenChange={(open) => {
      if (!open) setSigningDoc(null);
    }}
    actions={signActions}
    getDownloadUrl={actions.getDownloadUrl}
    defaultLegalName={defaultLegalName}
  />
)}
```

Also update the `signDocument` wrapper return type to match the new `Result<{ signatureId: string }>`:

```typescript
async function signDocument(documentId: string, signatureDataUrl: string, legalName: string) {
  const result = await actions.sign(documentId, signatureDataUrl, legalName);
  if (result.success) {
    setSignedIds((prev) => new Set([...prev, documentId]));
  }
  return result;
}
```

- [ ] **Step 2: Pass `defaultLegalName` from the layout**

In `src/app/(portal)/member/layout.tsx`, find the `DocumentSigningGate` render (around line 230-233):

```typescript
mainContent = (
  <DocumentSigningGate
    documents={unsignedDocs}
    actions={{ sign: signDocument, getDownloadUrl: getDocumentDownloadUrl }}
    defaultLegalName={[profile?.first_name, profile?.last_name].filter(Boolean).join(" ")}
  />
);
```

The `profile` variable already exists in the layout (it's fetched earlier for the onboarding checks).

- [ ] **Step 3: Run full test suite**

Run: `pnpm test`
Expected: All tests pass

- [ ] **Step 4: Commit**

```bash
git add src/app/(portal)/member/onboarding/document-signing-gate.tsx src/app/(portal)/member/layout.tsx
git commit -m "feat: add progress bar and pre-fill legal name in onboarding gate"
```

---

## Task 8: Final Verification

- [ ] **Step 1: Run full test suite**

Run: `pnpm test`
Expected: All tests pass

- [ ] **Step 2: Run the build**

Run: `pnpm run build`
Expected: Build succeeds

- [ ] **Step 3: Run Biome on changed files**

Run: `npx biome check src/lib/documents/signatures.ts src/components/documents/sign-dialog.tsx src/components/documents/document-list.tsx src/app/(portal)/member/documents/ src/app/(portal)/member/onboarding/ src/app/(portal)/member/layout.tsx`
Expected: No errors

- [ ] **Step 4: Manual smoke test**

Run: `pnpm dev`
Visit: `http://localhost:3000/member/documents`

Check:
1. Legal name field is pre-filled with your profile name
2. Sign a document → success state appears with green checkmark and "Done" button
3. Success state has "Download Signed PDF" button (opens PDF in new tab)
4. Click "Done" → dialog closes, document shows "Signed" badge
5. Signed document has "View Copy" button → opens signed PDF
6. Long contract → footer stays visible while scrolling (sticky)
7. Onboarding gate (if applicable) → progress bar visible

- [ ] **Step 5: Commit any remaining fixes**

```bash
git add -A
git commit -m "chore: final cleanup for Phase 3 member UX"
```
