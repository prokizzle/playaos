# External Video/URL Support in Documents — Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow admins to add external video/content links (Google Drive, YouTube) to the documents system, displayed in the document viewer modal via iframe embed.

**Architecture:** Add `external_url` column to `documents` table. Extract a shared URL-conversion utility. Modify the admin upload dialog with an "External Link" tab, and the document viewer modal to render iframes for external URLs. Update the document list icon logic for external documents.

**Tech Stack:** Supabase migration, React (client components), DaisyUI tabs, Vitest

---

## Chunk 1: Database + URL Utility

### Task 1: Database Migration

**Files:**
- Create: `supabase/migrations/00207_documents_external_url.sql`

- [ ] **Step 1: Write the migration**

```sql
-- Add external_url column to documents table
ALTER TABLE documents ADD COLUMN external_url text;

-- Add check constraint: file_path and external_url are mutually exclusive
-- (both can be null for e-signature-only documents)
ALTER TABLE documents ADD CONSTRAINT documents_file_or_url_check
  CHECK (NOT (file_path IS NOT NULL AND external_url IS NOT NULL));
```

- [ ] **Step 2: Apply migration locally**

Run: `supabase db push --local`
Expected: Migration applied successfully

- [ ] **Step 3: Regenerate types and schema**

Run: `pnpm db:types && pnpm db:pull`
Then apply post-pull fixes per CLAUDE.md (tsvector, default quotes, auth stub, strip usersInAuth from relations).

Verify `external_url` appears in the `documents` table definition in `src/lib/drizzle/schema/schema.ts`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/00207_documents_external_url.sql src/lib/drizzle/ src/lib/supabase/database.types.ts
git commit -m "feat: add external_url column to documents table"
```

### Task 2: URL Conversion Utility

**Files:**
- Create: `src/lib/documents/external-url.ts`
- Create: `src/lib/documents/external-url.test.ts`

- [ ] **Step 1: Write the failing tests**

```typescript
// src/lib/documents/external-url.test.ts
import { describe, expect, it } from "vitest";
import { toEmbedUrl, isExternalUrl } from "./external-url";

describe("toEmbedUrl", () => {
  it("converts Google Drive /view link to /preview", () => {
    expect(toEmbedUrl("https://drive.google.com/file/d/abc123/view?usp=sharing"))
      .toBe("https://drive.google.com/file/d/abc123/preview");
  });

  it("converts Google Drive /view link without query params", () => {
    expect(toEmbedUrl("https://drive.google.com/file/d/abc123/view"))
      .toBe("https://drive.google.com/file/d/abc123/preview");
  });

  it("converts YouTube watch URL to embed", () => {
    expect(toEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"))
      .toBe("https://www.youtube.com/embed/dQw4w9WgXcQ");
  });

  it("converts short YouTube URL to embed", () => {
    expect(toEmbedUrl("https://youtu.be/dQw4w9WgXcQ"))
      .toBe("https://www.youtube.com/embed/dQw4w9WgXcQ");
  });

  it("returns other URLs unchanged", () => {
    expect(toEmbedUrl("https://example.com/doc.pdf"))
      .toBe("https://example.com/doc.pdf");
  });
});

describe("isExternalUrl", () => {
  it("returns true for http URLs", () => {
    expect(isExternalUrl("https://drive.google.com/file/d/abc/view")).toBe(true);
  });

  it("returns false for null", () => {
    expect(isExternalUrl(null)).toBe(false);
  });

  it("returns false for undefined", () => {
    expect(isExternalUrl(undefined)).toBe(false);
  });

  it("returns false for empty string", () => {
    expect(isExternalUrl("")).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test -- external-url`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

```typescript
// src/lib/documents/external-url.ts

/**
 * Convert a shareable URL to an embeddable URL for iframe rendering.
 * Supports Google Drive and YouTube. Returns other URLs unchanged.
 */
export function toEmbedUrl(url: string): string {
  // Google Drive: /file/d/{id}/view → /file/d/{id}/preview
  const driveMatch = url.match(/drive\.google\.com\/file\/d\/([^/]+)\//);
  if (driveMatch) {
    return `https://drive.google.com/file/d/${driveMatch[1]}/preview`;
  }

  // YouTube: watch?v={id} → embed/{id}
  const ytMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&?/]+)/);
  if (ytMatch) {
    return `https://www.youtube.com/embed/${ytMatch[1]}`;
  }

  return url;
}

/** Check if a value is a non-empty external URL */
export function isExternalUrl(value: string | null | undefined): value is string {
  return !!value && value.startsWith("http");
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test -- external-url`
Expected: All tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/documents/
git commit -m "feat: add external URL conversion utility for document embeds"
```

---

## Chunk 2: Document Viewer Modal — External URL Support

### Task 3: Update DocumentViewerDialog for External URLs

**Files:**
- Modify: `src/components/documents/document-viewer-dialog.tsx`
- Modify: `src/components/documents/document-viewer-dialog.test.tsx`

- [ ] **Step 1: Update the component props and rendering**

In `src/components/documents/document-viewer-dialog.tsx`:

1. Add `externalUrl` to the props interface:

```typescript
interface DocumentViewerDialogProps {
  filePath: string;
  fileName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  getDownloadUrl: (filePath: string) => Promise<{ url?: string; error?: string }>;
  signedDocumensoId?: string | null;
  /** External URL to embed via iframe instead of loading from storage */
  externalUrl?: string | null;
}
```

2. Add import at top:

```typescript
import { isExternalUrl, toEmbedUrl } from "@/lib/documents/external-url";
```

3. In the component body, add an early return path in the `useEffect` for external URLs — skip the download URL fetch:

In the `useEffect` that runs when `open` changes, add before the existing `if (signedDocumensoId)` block:

```typescript
if (isExternalUrl(externalUrl)) {
  setLoading(false);
  return;
}
```

4. Add external URL rendering in the body section, before the video check. After the `{error && ...}` block and before the video check:

```tsx
{!loading && !error && isExternalUrl(externalUrl) && (
  <iframe
    src={toEmbedUrl(externalUrl)}
    className="h-full w-full border-0"
    allow="autoplay; encrypted-media"
    allowFullScreen
    title={fileName}
  />
)}
```

5. Update the header to show "Open original" link instead of "Download" for external URLs:

Replace the download button section with:

```tsx
{isExternalUrl(externalUrl) ? (
  <a href={externalUrl} className="btn btn-outline btn-sm" target="_blank" rel="noopener noreferrer">
    <ExternalLink className="h-4 w-4" />
    Open original
  </a>
) : signedUrl ? (
  <a href={signedUrl} className="btn btn-outline btn-sm" target="_blank" rel="noopener noreferrer">
    <Download className="h-4 w-4" />
    Download
  </a>
) : null}
```

- [ ] **Step 2: Add tests for external URL rendering**

In `src/components/documents/document-viewer-dialog.test.tsx`, add:

```typescript
import { isExternalUrl, toEmbedUrl } from "@/lib/documents/external-url";

describe("external URL integration", () => {
  it("detects external URLs", () => {
    expect(isExternalUrl("https://drive.google.com/file/d/abc/view")).toBe(true);
    expect(isExternalUrl(null)).toBe(false);
    expect(isExternalUrl(undefined)).toBe(false);
  });

  it("converts Google Drive URL for embedding", () => {
    const url = "https://drive.google.com/file/d/abc123/view?usp=sharing";
    expect(toEmbedUrl(url)).toBe("https://drive.google.com/file/d/abc123/preview");
  });
});
```

- [ ] **Step 3: Run tests**

Run: `pnpm test -- document-viewer-dialog`
Expected: All tests PASS

- [ ] **Step 4: Commit**

```bash
git add src/components/documents/document-viewer-dialog.tsx src/components/documents/document-viewer-dialog.test.tsx
git commit -m "feat: support external URL embeds in document viewer modal"
```

---

## Chunk 3: Document List — Icon + View Button for External URLs

### Task 4: Update DocumentList for External URLs

**Files:**
- Modify: `src/components/documents/document-list.tsx`
- Modify: `src/components/documents/document-list.test.tsx`

- [ ] **Step 1: Update the Document interface and icon logic**

In `src/components/documents/document-list.tsx`:

1. Add `external_url` to the `Document` and `PastYearGroup` document interfaces:

```typescript
interface Document {
  id: string;
  name: string;
  description: string | null;
  document_type: string;
  deadline: string | null;
  file_path: string | null;
  external_url?: string | null;  // ADD
  is_signed: boolean;
  signed_at: string | null;
  requires_esignature?: boolean;
  documenso_document_id?: string | null;
}

interface PastYearGroup {
  year: number;
  documents: { id: string; name: string; description: string | null; file_path: string | null; external_url?: string | null }[];
}
```

2. Add import:

```typescript
import { Globe } from "lucide-react";
import { isExternalUrl } from "@/lib/documents/external-url";
```

3. Update `DocumentIcon` to show globe for external URLs:

```typescript
function DocumentIcon({ name, externalUrl, className }: { name: string; externalUrl?: string | null; className?: string }) {
  if (isExternalUrl(externalUrl)) return <Globe className={className} />;
  return isVideoFile(name) ? <Video className={className} /> : <FileText className={className} />;
}
```

4. Update all `DocumentIcon` usages to pass `externalUrl`:

```tsx
<DocumentIcon name={doc.name} externalUrl={doc.external_url} className="..." />
```

5. Update the "View" button conditions — show View when either `file_path` OR `external_url` is present. In the required documents section, change:

```tsx
{(doc.file_path || doc.external_url) && (
  <button type="button" className="btn btn-outline btn-sm" onClick={() => setViewingDoc(doc)}>
```

Same for resource documents and past year documents.

6. Update the `DocumentViewerDialog` invocation at the bottom to pass `externalUrl`:

```tsx
{viewingDoc && (viewingDoc.file_path || viewingDoc.external_url) && (
  <DocumentViewerDialog
    filePath={viewingDoc.file_path || ""}
    fileName={viewingDoc.name}
    open={!!viewingDoc}
    onOpenChange={(open) => !open && setViewingDoc(null)}
    getDownloadUrl={actions.getDownloadUrl}
    externalUrl={viewingDoc.external_url}
    signedDocumensoId={
      viewingDoc.is_signed && viewingDoc.documenso_document_id ? viewingDoc.documenso_document_id : null
    }
  />
)}
```

- [ ] **Step 2: Update tests**

In `src/components/documents/document-list.test.tsx`, add:

```typescript
import { isExternalUrl } from "@/lib/documents/external-url";

describe("external URL icon logic", () => {
  it("identifies external URLs", () => {
    expect(isExternalUrl("https://drive.google.com/file/d/abc/view")).toBe(true);
  });

  it("does not treat null as external URL", () => {
    expect(isExternalUrl(null)).toBe(false);
  });

  it("does not treat file paths as external URLs", () => {
    expect(isExternalUrl("2026/leo-video.mp4")).toBe(false);
  });
});
```

- [ ] **Step 3: Run tests**

Run: `pnpm test -- document-list`
Expected: All tests PASS

- [ ] **Step 4: Commit**

```bash
git add src/components/documents/document-list.tsx src/components/documents/document-list.test.tsx
git commit -m "feat: show globe icon and View button for external URL documents"
```

---

## Chunk 4: Admin Upload Dialog + Member Page + Lint

### Task 5: Add External Link Tab to Admin Upload Dialog

**Files:**
- Modify: `src/components/admin/upload-document-dialog.tsx`
- Modify: `src/app/(portal)/admin/documents/actions.ts`

- [ ] **Step 1: Update the create action to accept external_url**

In `src/app/(portal)/admin/documents/actions.ts`, add `external_url` to the `CreateDocumentData` interface and the insert:

```typescript
interface CreateDocumentData {
  name: string;
  description?: string;
  document_type: string;
  deadline?: string | null;
  file_path?: string | null;
  external_url?: string | null;  // ADD
  requires_esignature?: boolean;
}
```

In the `createDocument` function, add `external_url` to the insert object:

```typescript
external_url: data.external_url || null,
```

- [ ] **Step 2: Update the UploadDocumentDialogActions interface**

In `src/components/admin/upload-document-dialog.tsx`, add `external_url` to the `create` action parameter:

```typescript
export interface UploadDocumentDialogActions {
  create: (data: {
    name: string;
    description?: string;
    document_type: string;
    deadline?: string | null;
    file_path?: string | null;
    external_url?: string | null;  // ADD
    requires_esignature?: boolean;
  }) => Promise<{ error?: string; success?: boolean; documensoTemplateId?: number }>;
  getPresignToken: () => Promise<{ token: string; host: string }>;
}
```

- [ ] **Step 3: Add content source tabs to the form**

In the `UploadDocumentDialog` component:

1. Add state for content source mode:

```typescript
const [contentSource, setContentSource] = useState<"upload" | "external">("upload");
```

2. Replace the file upload `<fieldset>` with tabbed content:

```tsx
<fieldset className="fieldset">
  <span className="fieldset-legend">Content</span>
  <div role="tablist" className="tabs tabs-border mb-4">
    <button
      type="button"
      role="tab"
      className={`tab ${contentSource === "upload" ? "tab-active" : ""}`}
      onClick={() => setContentSource("upload")}
    >
      Upload File
    </button>
    <button
      type="button"
      role="tab"
      className={`tab ${contentSource === "external" ? "tab-active" : ""}`}
      onClick={() => setContentSource("external")}
    >
      External Link
    </button>
  </div>

  {contentSource === "upload" ? (
    <div
      {...getRootProps()}
      className={`cursor-pointer rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
        isDragActive ? "border-primary bg-primary/10" : "border-base-300 hover:border-primary"
      }`}
    >
      <input {...getInputProps()} />
      {/* ...existing file drop zone content... */}
    </div>
  ) : (
    <input
      name="external_url"
      type="url"
      placeholder="https://drive.google.com/file/d/.../view"
      className="input input-bordered w-full"
    />
  )}
</fieldset>
```

3. Update `handleSubmit` to read the external URL:

After `let filePath: string | null = null;`, add:

```typescript
let externalUrl: string | null = null;
```

Wrap the upload logic in a content source check:

```typescript
if (contentSource === "upload" && upload.files.length > 0) {
  // ...existing upload logic...
} else if (contentSource === "external") {
  externalUrl = (formData.get("external_url") as string) || null;
}
```

Pass `external_url` in the create call:

```typescript
const result = await actions.create({
  name,
  description,
  document_type: documentType,
  deadline,
  file_path: filePath,
  external_url: externalUrl,
  requires_esignature: isEsig,
});
```

4. Reset `contentSource` in `resetAndClose`:

```typescript
setContentSource("upload");
```

- [ ] **Step 4: Commit**

```bash
git add src/components/admin/upload-document-dialog.tsx src/app/(portal)/admin/documents/actions.ts
git commit -m "feat: add External Link tab to admin document upload dialog"
```

### Task 6: Update Member Documents Page to Pass external_url

**Files:**
- Modify: `src/app/(portal)/member/documents/page.tsx`

- [ ] **Step 1: Add external_url to the transformed document data**

In `MemberDocumentsPage`, update the `transformedDocuments` map to include `external_url`:

```typescript
external_url: d.external_url || null,
```

Update the `pastYearGroups` document push to include `external_url`:

```typescript
group.documents.push({
  id: doc.id,
  name: doc.name,
  description: doc.description,
  file_path: doc.file_path,
  external_url: doc.external_url || null,
});
```

Update the past docs query to select `external_url`:

```typescript
.select("id, name, description, file_path, external_url, year")
```

Update the `PastYearGroup` type inline to include `external_url`:

```typescript
documents: { id: string; name: string; description: string | null; file_path: string | null; external_url?: string | null }[];
```

- [ ] **Step 2: Run lint and type check**

Run: `npx biome check`
Run: `pnpm run build` (catches type errors)

Fix any issues.

- [ ] **Step 3: Commit**

```bash
git add src/app/(portal)/member/documents/page.tsx
git commit -m "feat: pass external_url through member documents page"
```

### Task 7: Final Verification

- [ ] **Step 1: Run all tests**

Run: `pnpm test`
Expected: All tests pass

- [ ] **Step 2: Run lint**

Run: `npx biome check`
Expected: No errors

- [ ] **Step 3: Run build**

Run: `pnpm run build`
Expected: Build succeeds

- [ ] **Step 4: Manual smoke test**

1. Start dev server: `pnpm dev`
2. Go to admin documents page, click "Upload Document"
3. Verify the "External Link" tab appears
4. Create a test document with a Google Drive video URL
5. Go to member documents page
6. Verify the document shows with a globe icon
7. Click "View" — verify the iframe loads the Google Drive preview

- [ ] **Step 5: Final commit if any fixes needed**
