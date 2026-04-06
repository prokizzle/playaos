# Native Waiver & Document Signing System

> **For agentic workers:** REQUIRED SUB-SKILL: Use `/linear-superpowers subagent-driven-development` (recommended) or `/linear-superpowers executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every task must include Dependencies, Verification, Approval Gate, and Linear Sync instructions.

**Goal:** Replace external Documenso dependency with a native waiver generation, signing, and management system — including an AI-powered waiver builder and a culture contract template for informal camp rules.

**Architecture:** Waivers are stored as structured JSONB content in the `documents` table, rendered as HTML for signing, and converted to PDF at sign time for the legal record. Signature capture uses a canvas-based pad (`signature_pad` package). An AI chat interface (Vercel AI SDK + Claude) helps admins generate and customize waivers from templates. The existing `documents`, `documentSignatures`, and `documentReminders` tables are extended — not replaced.

**Tech Stack:**
- `signature_pad` — canvas-based signature capture (~5KB)
- `pdf-lib` — pure JS PDF generation for signed documents (~200KB)
- `@ai-sdk/anthropic` (already installed) + `ai` package — AI chat for waiver builder
- `@ai-sdk/react` — `useChat` hook for streaming chat UI
- Supabase Storage — document and signature image storage (existing)
- Resend — email reminders (existing)
- Neon Postgres — all data (existing)

---

## File Structure

### New Files

| File | Responsibility |
|------|---------------|
| `migrations/022-native-signing.sql` | Schema migration: new columns + waiver_templates table |
| `src/lib/signatures/generate-pdf.ts` | Overlay signature image onto PDF using pdf-lib |
| `src/components/documents/signature-pad.tsx` | Canvas signature capture component (draw/type) |
| `src/components/documents/waiver-renderer.tsx` | Render structured JSONB waiver content as HTML |
| `src/app/(app)/(portal)/admin/documents/waiver-builder/page.tsx` | AI waiver builder page (server component shell) |
| `src/app/(app)/(portal)/admin/documents/waiver-builder/waiver-chat.tsx` | Chat UI with useChat + live preview pane |
| `src/app/(app)/(portal)/admin/documents/waiver-builder/waiver-preview.tsx` | Live waiver preview from draft JSONB |
| `src/app/api/ai/waiver/route.ts` | AI SDK route handler — streamText with waiver tools |
| `src/lib/waivers/templates.ts` | Seed template definitions (liability, photo release, culture contract, etc.) |
| `src/lib/waivers/types.ts` | TypeScript types for waiver content JSONB structure |
| `src/lib/waivers/system-prompt.ts` | AI system prompt with legal + camp culture expertise |
| `src/app/api/cron/document-reminders/route.ts` | Cron job: send unsigned document reminders |
| `src/app/api/cron/document-reminders/route.test.ts` | Test for reminder cron |

### Modified Files

| File | Changes |
|------|---------|
| `src/components/documents/sign-document-dialog.tsx` | Replace `EmbedSignDocument` with native `SignaturePad` |
| `src/app/(app)/(portal)/member/documents/actions.ts` | Remove Documenso calls, add signature image upload + PDF generation |
| `src/app/(app)/(portal)/admin/documents/actions.ts` | Remove template creation, add waiver content support |
| `src/app/api/member/documents/signed-pdf/route.ts` | Serve from Supabase Storage instead of Documenso |
| `src/app/api/admin/documents/signed-pdf/route.ts` | Same |
| `src/components/admin-nav.tsx` | Add "Waiver Builder" nav item under Documents |
| `src/lib/cache/invalidate.ts` | Add `adminWaiverBuilder` invalidation if needed |
| `package.json` | Add `signature_pad`, `pdf-lib`, `ai`, `@ai-sdk/react` |

### Deleted Files (Phase 5)

| File | Reason |
|------|--------|
| `src/lib/documenso/client.ts` | Replaced by native signing |
| `src/lib/documenso/actions.ts` | Replaced by native signing |
| `src/app/api/webhooks/documenso/route.ts` | No longer needed — signing is synchronous |
| `src/app/(app)/(embed)/sign/page.tsx` | Documenso embed flow removed |
| `src/app/(app)/(embed)/sign/sign-embed.tsx` | Documenso embed flow removed |
| `src/app/(app)/(embed)/sign/complete/page.tsx` | Documenso embed flow removed |

---

## Phase 1: Schema + Signature Foundations

### Task 1: Database Migration

**Files:**
- Create: `migrations/022-native-signing.sql`

**Dependencies:** None

**Verification:** `psql $DATABASE_URL -f migrations/022-native-signing.sql` succeeds on a Neon dev branch. `pnpm db:pull` regenerates schema with new columns.

**Approval Gate:** Requires review — this is a database migration.

**Linear Sync:** Comment with migration SQL and confirmation it applied cleanly on dev branch.

- [ ] **Step 1: Create the migration file**

```sql
-- 022-native-signing.sql
-- Native document signing: extend schema for signature capture + waiver content

-- Add signature capture columns to document_signatures
ALTER TABLE document_signatures
  ADD COLUMN IF NOT EXISTS signature_image_path text,
  ADD COLUMN IF NOT EXISTS signature_type text NOT NULL DEFAULT 'checkbox',
  ADD COLUMN IF NOT EXISTS signer_name text;

-- Add constraint for signature_type
ALTER TABLE document_signatures
  ADD CONSTRAINT document_signatures_signature_type_check
  CHECK (signature_type = ANY (ARRAY['checkbox'::text, 'drawn'::text, 'typed'::text]));

-- Add structured content + source to documents
ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS content jsonb,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'uploaded',
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

-- Add constraint for document source
ALTER TABLE documents
  ADD CONSTRAINT documents_source_check
  CHECK (source = ANY (ARRAY['uploaded'::text, 'generated'::text]));

-- Expand document_type to include 'waiver' and 'culture_contract'
ALTER TABLE documents
  DROP CONSTRAINT IF EXISTS documents_document_type_check;

ALTER TABLE documents
  ADD CONSTRAINT documents_document_type_check
  CHECK (document_type = ANY (ARRAY[
    'required'::text,
    'resource'::text,
    'waiver'::text,
    'culture_contract'::text
  ]));

-- Waiver templates table — system-provided starter templates
CREATE TABLE IF NOT EXISTS waiver_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  category text NOT NULL,
  content jsonb NOT NULL,
  is_system boolean NOT NULL DEFAULT true,
  org_id uuid REFERENCES organizations(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Category constraint
ALTER TABLE waiver_templates
  ADD CONSTRAINT waiver_templates_category_check
  CHECK (category = ANY (ARRAY[
    'liability'::text,
    'photo_release'::text,
    'code_of_conduct'::text,
    'medical_consent'::text,
    'vehicle_responsibility'::text,
    'culture_contract'::text
  ]));

CREATE INDEX idx_waiver_templates_category ON waiver_templates(category);
CREATE INDEX idx_waiver_templates_org ON waiver_templates(org_id);

-- Backfill existing signatures as 'checkbox' type (already the default)
UPDATE document_signatures SET signature_type = 'checkbox' WHERE signature_type = 'checkbox';
```

- [ ] **Step 2: Create a Neon dev branch and apply**

```bash
neonctl branches create --name dev/native-signing --parent main --project-id cold-forest-37529452
psql "$(neonctl connection-string dev/native-signing --project-id cold-forest-37529452)" < migrations/022-native-signing.sql
```

- [ ] **Step 3: Regenerate Drizzle schema**

```bash
DATABASE_URL="$(neonctl connection-string dev/native-signing --project-id cold-forest-37529452)" pnpm db:pull
```

Apply post-pull fixes per CLAUDE.md: `.default(')` → `.default('')`, remove pgStatStatements views if pulled, add `orgId` back to views.

- [ ] **Step 4: Commit**

```bash
git add migrations/022-native-signing.sql src/lib/drizzle/schema/ packages/db/src/schema/
git commit -m "feat: schema migration for native document signing

Add signature_image_path, signature_type, signer_name to document_signatures.
Add content (JSONB), source, version to documents.
Expand document_type to include waiver and culture_contract.
Create waiver_templates table for starter templates."
```

---

### Task 2: Waiver Content Types

**Files:**
- Create: `src/lib/waivers/types.ts`
- Test: `src/lib/waivers/types.test.ts`

**Dependencies:** None (pure types)

**Verification:** `pnpm test -- types.test`

**Approval Gate:** none

**Linear Sync:** Comment with type definitions.

- [ ] **Step 1: Write the type validation test**

```typescript
// src/lib/waivers/types.test.ts
import { describe, expect, it } from "vitest";

import { parseWaiverContent, type WaiverContent } from "./types";

describe("parseWaiverContent", () => {
  it("parses valid waiver content", () => {
    const content: WaiverContent = {
      title: "Liability Waiver",
      sections: [
        { id: "s1", heading: "Assumption of Risk", body: "I acknowledge...", required: true },
        { id: "s2", heading: "Photo Release", body: "I grant permission...", required: false },
      ],
      effectiveDate: "2026-08-01",
      orgFields: { campName: "WaffleCamp", eventYear: 2026 },
    };

    const result = parseWaiverContent(content);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.sections).toHaveLength(2);
      expect(result.data.title).toBe("Liability Waiver");
    }
  });

  it("rejects waiver with no sections", () => {
    const result = parseWaiverContent({ title: "Empty", sections: [], effectiveDate: "2026-01-01" });
    expect(result.success).toBe(false);
  });

  it("rejects waiver with missing section id", () => {
    const result = parseWaiverContent({
      title: "Bad",
      sections: [{ heading: "No ID", body: "text", required: true }],
      effectiveDate: "2026-01-01",
    });
    expect(result.success).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
pnpm test -- types.test
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement the types and parser**

```typescript
// src/lib/waivers/types.ts
import { z } from "zod";

export const waiverSectionSchema = z.object({
  id: z.string().min(1),
  heading: z.string().min(1),
  body: z.string().min(1),
  required: z.boolean().default(true),
});

export const waiverContentSchema = z.object({
  title: z.string().min(1),
  sections: z.array(waiverSectionSchema).min(1, "Waiver must have at least one section"),
  effectiveDate: z.string().optional(),
  orgFields: z
    .object({
      campName: z.string().optional(),
      eventYear: z.number().optional(),
    })
    .optional(),
});

export type WaiverSection = z.infer<typeof waiverSectionSchema>;
export type WaiverContent = z.infer<typeof waiverContentSchema>;

export function parseWaiverContent(data: unknown): z.SafeParseReturnType<unknown, WaiverContent> {
  return waiverContentSchema.safeParse(data);
}

/** Document type categories */
export type DocumentSource = "uploaded" | "generated";
export type SignatureType = "checkbox" | "drawn" | "typed";

/** Template categories for the waiver builder */
export const WAIVER_CATEGORIES = [
  "liability",
  "photo_release",
  "code_of_conduct",
  "medical_consent",
  "vehicle_responsibility",
  "culture_contract",
] as const;
export type WaiverCategory = (typeof WAIVER_CATEGORIES)[number];
```

- [ ] **Step 4: Run test to verify it passes**

```bash
pnpm test -- types.test
```

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/waivers/
git commit -m "feat: waiver content types and Zod parser"
```

---

### Task 3: Signature Pad Component

**Files:**
- Create: `src/components/documents/signature-pad.tsx`

**Dependencies:** Task 2 (types)

**Verification:** `npx biome check src/components/documents/signature-pad.tsx` passes. Manual visual check in Storybook or dev server.

**Approval Gate:** none

**Linear Sync:** Comment with component screenshot if possible.

- [ ] **Step 1: Install signature_pad**

```bash
pnpm add signature_pad
```

- [ ] **Step 2: Create the SignaturePad component**

```tsx
// src/components/documents/signature-pad.tsx
"use client";

import { useEffect, useRef, useState } from "react";

import { Eraser, Pen, Type } from "lucide-react";
import SignaturePadLib from "signature_pad";

import { cn } from "@/lib/utils";

interface SignaturePadProps {
  onSignatureChange: (dataUrl: string | null, type: "drawn" | "typed") => void;
  signerName: string;
}

export function SignaturePad({ onSignatureChange, signerName }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const padRef = useRef<SignaturePadLib | null>(null);
  const [mode, setMode] = useState<"draw" | "type">("draw");
  const [typedName, setTypedName] = useState(signerName);
  const [isEmpty, setIsEmpty] = useState(true);

  // Initialize signature pad
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = canvas.offsetWidth * ratio;
    canvas.height = canvas.offsetHeight * ratio;
    canvas.getContext("2d")?.scale(ratio, ratio);

    const pad = new SignaturePadLib(canvas, {
      backgroundColor: "rgb(255, 255, 255)",
      penColor: "rgb(0, 0, 0)",
    });

    pad.addEventListener("endStroke", () => {
      setIsEmpty(pad.isEmpty());
      onSignatureChange(pad.toDataURL("image/png"), "drawn");
    });

    padRef.current = pad;

    return () => {
      pad.off();
    };
  }, [onSignatureChange]);

  function handleClear() {
    padRef.current?.clear();
    setIsEmpty(true);
    setTypedName(signerName);
    onSignatureChange(null, mode === "draw" ? "drawn" : "typed");
  }

  function handleTypeChange(name: string) {
    setTypedName(name);
    if (name.trim()) {
      // Render typed name to canvas for consistent output
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "rgb(255, 255, 255)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.font = `italic ${32 * ratio}px "Georgia", "Times New Roman", serif`;
      ctx.fillStyle = "rgb(0, 0, 50)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(name, canvas.width / 2, canvas.height / 2);

      setIsEmpty(false);
      onSignatureChange(canvas.toDataURL("image/png"), "typed");
    } else {
      setIsEmpty(true);
      onSignatureChange(null, "typed");
    }
  }

  function handleModeSwitch(newMode: "draw" | "type") {
    setMode(newMode);
    handleClear();
    if (newMode === "draw") {
      padRef.current?.on();
    } else {
      padRef.current?.off();
      handleTypeChange(typedName);
    }
  }

  return (
    <div className="space-y-3">
      {/* Mode toggle */}
      <div className="flex gap-2">
        <button
          type="button"
          className={cn("btn btn-sm", mode === "draw" ? "btn-primary" : "btn-ghost")}
          onClick={() => handleModeSwitch("draw")}
        >
          <Pen className="h-4 w-4" />
          Draw
        </button>
        <button
          type="button"
          className={cn("btn btn-sm", mode === "type" ? "btn-primary" : "btn-ghost")}
          onClick={() => handleModeSwitch("type")}
        >
          <Type className="h-4 w-4" />
          Type
        </button>
      </div>

      {/* Canvas (shared for both modes) */}
      <div className="rounded-lg border-2 border-base-300 bg-white">
        <canvas
          ref={canvasRef}
          className={cn("h-32 w-full", mode === "type" && "pointer-events-none")}
        />
      </div>

      {/* Type input (only in type mode) */}
      {mode === "type" && (
        <input
          type="text"
          className="input input-bordered w-full"
          placeholder="Type your full name"
          value={typedName}
          onChange={(e) => handleTypeChange(e.target.value)}
        />
      )}

      {/* Clear button */}
      <button type="button" className="btn btn-ghost btn-sm" onClick={handleClear} disabled={isEmpty}>
        <Eraser className="h-4 w-4" />
        Clear
      </button>
    </div>
  );
}
```

- [ ] **Step 3: Lint**

```bash
npx biome check --write src/components/documents/signature-pad.tsx
```

- [ ] **Step 4: Commit**

```bash
git add src/components/documents/signature-pad.tsx package.json pnpm-lock.yaml
git commit -m "feat: SignaturePad component with draw and type modes"
```

---

### Task 4: PDF Generation with Signature Overlay

**Files:**
- Create: `src/lib/signatures/generate-pdf.ts`
- Test: `src/lib/signatures/generate-pdf.test.ts`

**Dependencies:** Task 2 (types)

**Verification:** `pnpm test -- generate-pdf.test`

**Approval Gate:** none

**Linear Sync:** Comment with test results.

- [ ] **Step 1: Install pdf-lib**

```bash
pnpm add pdf-lib
```

- [ ] **Step 2: Write the test**

```typescript
// src/lib/signatures/generate-pdf.test.ts
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";

import { generateSignedPdf, generateWaiverPdf } from "./generate-pdf";

describe("generateWaiverPdf", () => {
  it("creates a PDF from waiver content", async () => {
    const pdfBytes = await generateWaiverPdf({
      title: "Test Waiver",
      sections: [{ id: "s1", heading: "Section 1", body: "Body text here.", required: true }],
    });

    const doc = await PDFDocument.load(pdfBytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
  });
});

describe("generateSignedPdf", () => {
  it("overlays signature onto a PDF", async () => {
    // Create a minimal source PDF
    const sourcePdf = await PDFDocument.create();
    sourcePdf.addPage();
    const sourceBytes = await sourcePdf.save();

    // Create a minimal 1x1 white PNG (base64)
    const pngDataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

    const signedBytes = await generateSignedPdf({
      sourcePdfBytes: sourceBytes,
      signatureDataUrl: pngDataUrl,
      signerName: "Test User",
      signedAt: "2026-04-05T12:00:00Z",
      ipAddress: "127.0.0.1",
    });

    const doc = await PDFDocument.load(signedBytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    // Signed PDF should be larger than source (has signature overlay)
    expect(signedBytes.byteLength).toBeGreaterThan(sourceBytes.byteLength);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

```bash
pnpm test -- generate-pdf.test
```

- [ ] **Step 4: Implement PDF generation**

```typescript
// src/lib/signatures/generate-pdf.ts
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

import type { WaiverContent } from "@/lib/waivers/types";

/**
 * Generate a clean PDF from structured waiver content.
 * Used when the document source is 'generated' (no uploaded PDF).
 */
export async function generateWaiverPdf(content: Pick<WaiverContent, "title" | "sections">): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 612; // Letter width in points
  const pageHeight = 792; // Letter height
  const margin = 60;
  const lineHeight = 16;
  const maxWidth = pageWidth - margin * 2;

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  // Title
  page.drawText(content.title, {
    x: margin,
    y,
    size: 20,
    font: boldFont,
    color: rgb(0, 0, 0),
  });
  y -= 36;

  // Sections
  for (const section of content.sections) {
    // Check if we need a new page
    if (y < margin + 100) {
      page = doc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }

    // Section heading
    page.drawText(section.heading, {
      x: margin,
      y,
      size: 14,
      font: boldFont,
      color: rgb(0, 0, 0),
    });
    y -= 24;

    // Section body — simple word wrap
    const words = section.body.split(" ");
    let line = "";
    for (const word of words) {
      const testLine = line ? `${line} ${word}` : word;
      const textWidth = font.widthOfTextAtSize(testLine, 11);
      if (textWidth > maxWidth && line) {
        page.drawText(line, { x: margin, y, size: 11, font, color: rgb(0.15, 0.15, 0.15) });
        y -= lineHeight;
        line = word;

        if (y < margin + 40) {
          page = doc.addPage([pageWidth, pageHeight]);
          y = pageHeight - margin;
        }
      } else {
        line = testLine;
      }
    }
    if (line) {
      page.drawText(line, { x: margin, y, size: 11, font, color: rgb(0.15, 0.15, 0.15) });
      y -= lineHeight;
    }

    y -= 16; // Section gap
  }

  return doc.save();
}

interface SignedPdfOptions {
  sourcePdfBytes: Uint8Array | ArrayBuffer;
  signatureDataUrl: string;
  signerName: string;
  signedAt: string;
  ipAddress: string;
}

/**
 * Overlay a signature image, signer name, timestamp, and IP onto the last page of a PDF.
 * Returns the signed PDF bytes for storage.
 */
export async function generateSignedPdf(options: SignedPdfOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.load(options.sourcePdfBytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

  // Decode signature image from data URL
  const base64Data = options.signatureDataUrl.split(",")[1];
  const signatureBytes = Uint8Array.from(atob(base64Data), (c) => c.charCodeAt(0));
  const signatureImage = await doc.embedPng(signatureBytes);

  // Get or create the last page
  const pages = doc.getPages();
  let page = pages[pages.length - 1];
  const { width, height: _pageHeight } = page.getSize();

  // Add signature block at the bottom
  const sigBlockY = 80;

  // Signature image (scaled to fit)
  const sigWidth = 200;
  const sigHeight = (signatureImage.height / signatureImage.width) * sigWidth;
  page.drawImage(signatureImage, {
    x: 60,
    y: sigBlockY + 20,
    width: sigWidth,
    height: Math.min(sigHeight, 60),
  });

  // Signature line
  page.drawLine({
    start: { x: 60, y: sigBlockY + 16 },
    end: { x: 300, y: sigBlockY + 16 },
    thickness: 1,
    color: rgb(0, 0, 0),
  });

  // Signer name
  page.drawText(options.signerName, {
    x: 60,
    y: sigBlockY,
    size: 10,
    font: boldFont,
    color: rgb(0, 0, 0),
  });

  // Timestamp + IP
  const timestamp = new Date(options.signedAt).toLocaleString("en-US", {
    dateStyle: "long",
    timeStyle: "short",
  });
  page.drawText(`Signed: ${timestamp}  |  IP: ${options.ipAddress}`, {
    x: 60,
    y: sigBlockY - 14,
    size: 8,
    font,
    color: rgb(0.4, 0.4, 0.4),
  });

  return doc.save();
}
```

- [ ] **Step 5: Run test to verify it passes**

```bash
pnpm test -- generate-pdf.test
```

- [ ] **Step 6: Commit**

```bash
git add src/lib/signatures/ package.json pnpm-lock.yaml
git commit -m "feat: PDF generation with signature overlay using pdf-lib"
```

---

## Phase 2: Native Signing Flow

### Task 5: Replace SignDocumentDialog Internals

**Files:**
- Modify: `src/components/documents/sign-document-dialog.tsx`

**Dependencies:** Task 3 (SignaturePad), Task 4 (PDF generation)

**Verification:** `npx biome check src/components/documents/sign-document-dialog.tsx` passes. Manual test: open sign dialog, draw signature, sign document.

**Approval Gate:** Requires review — this replaces the Documenso embed, which is the core signing UX.

**Linear Sync:** Comment with before/after screenshots if possible.

- [ ] **Step 1: Rewrite the sign dialog**

Replace the entire file `src/components/documents/sign-document-dialog.tsx`:

```tsx
// src/components/documents/sign-document-dialog.tsx
"use client";

import { useRef, useState } from "react";

import { logError } from "@/lib/errors/logger";
import type { SignatureType } from "@/lib/waivers/types";

import { SignaturePad } from "./signature-pad";

export interface SignDocumentDialogActions {
  sign: (
    documentId: string,
    signatureData?: { dataUrl: string; type: SignatureType; signerName: string },
  ) => Promise<{ error?: string; success?: boolean }>;
}

interface SignDocumentDialogProps {
  document: {
    id: string;
    name: string;
    description: string | null;
    requires_esignature?: boolean;
  };
  signerName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: SignDocumentDialogActions;
}

export function SignDocumentDialog({ document, signerName, open, onOpenChange, actions }: SignDocumentDialogProps) {
  const [agreed, setAgreed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signatureData, setSignatureData] = useState<{ dataUrl: string; type: "drawn" | "typed" } | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Sync dialog open state
  if (open && dialogRef.current && !dialogRef.current.open) {
    dialogRef.current.showModal();
  } else if (!open && dialogRef.current?.open) {
    dialogRef.current.close();
  }

  function handleClose() {
    onOpenChange(false);
    setAgreed(false);
    setSignatureData(null);
    setError(null);
  }

  async function handleSign() {
    setLoading(true);
    setError(null);

    try {
      if (document.requires_esignature && signatureData) {
        const result = await actions.sign(document.id, {
          dataUrl: signatureData.dataUrl,
          type: signatureData.type,
          signerName,
        });
        if (result.error) {
          setError(result.error);
        } else {
          handleClose();
        }
      } else {
        // Checkbox signing
        const result = await actions.sign(document.id);
        if (result.error) {
          setError(result.error);
        } else {
          handleClose();
        }
      }
    } catch (err) {
      logError(err, { action: "SignDocumentDialog.handleSign", extra: { documentId: document.id } });
      setError("Failed to sign document. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const canSign = document.requires_esignature ? !!signatureData?.dataUrl && agreed : agreed;

  return (
    <dialog ref={dialogRef} className="modal" onClose={handleClose}>
      <div className="modal-box max-w-lg">
        <h3 className="font-bold text-lg">Sign Document</h3>
        <p className="text-base-content/60 text-sm">{document.name}</p>

        <div className="mt-4 space-y-4">
          {document.description && <p className="text-base-content/60 text-sm">{document.description}</p>}

          {error && <div className="rounded bg-error/10 p-3 text-error text-sm">{error}</div>}

          {/* Signature pad for e-signature documents */}
          {document.requires_esignature && (
            <SignaturePad
              signerName={signerName}
              onSignatureChange={(dataUrl, type) => {
                setSignatureData(dataUrl ? { dataUrl, type } : null);
              }}
            />
          )}

          {/* Agreement checkbox */}
          <div className="flex items-start gap-3">
            <input
              type="checkbox"
              id="agree"
              className="checkbox mt-1"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
            />
            <label htmlFor="agree" className="text-sm">
              I have read and agree to the terms of this document. I understand that my{" "}
              {document.requires_esignature ? "signature" : "acknowledgment"} is legally binding.
            </label>
          </div>

          {/* Action buttons */}
          <div className="flex gap-2">
            <button type="button" className="btn btn-outline flex-1" onClick={handleClose}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary flex-1" onClick={handleSign} disabled={!canSign || loading}>
              {loading ? "Signing..." : "Sign Document"}
            </button>
          </div>
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit">close</button>
      </form>
    </dialog>
  );
}
```

Note: The `SignDocumentDialogActions` interface changes — `sign` now accepts optional signature data. All callers that pass `actions={{ sign: ... }}` need to handle the new parameter.

- [ ] **Step 2: Update member document actions to handle signature data**

In `src/app/(app)/(portal)/member/documents/actions.ts`, update the `signDocument` function to accept and store signature data:

```typescript
// Add to imports at top of file
import { uploadFile } from "@/lib/storage/client";
import { generateSignedPdf } from "@/lib/signatures/generate-pdf";
import type { SignatureType } from "@/lib/waivers/types";

// Replace the signDocument function:
export async function signDocument(
  documentId: string,
  signatureData?: { dataUrl: string; type: SignatureType; signerName: string },
) {
  return withErrorHandling(
    async () => {
      const { orgId, userId, profileId } = await requireOrgContext();

      // Get the document to check if it has a file for PDF generation
      const document = await db.query.documents.findFirst({
        where: and(eq(documents.id, documentId), eq(documents.orgId, orgId)),
        columns: { id: true, filePath: true, content: true, source: true },
      });

      if (!document) throw new NotFoundError("Document not found");

      let signatureImagePath: string | null = null;
      let signedPdfPath: string | null = null;
      const signatureType: SignatureType = signatureData?.type ?? "checkbox";

      // Upload signature image if provided
      if (signatureData?.dataUrl) {
        const base64 = signatureData.dataUrl.split(",")[1];
        const buffer = Buffer.from(base64, "base64");
        const key = `${orgId}/signatures/${profileId}/${documentId}.png`;
        await uploadFile("documents", key, buffer, "image/png");
        signatureImagePath = key;
      }

      // Record the signature
      await db
        .insert(documentSignatures)
        .values({
          documentId,
          userId: profileId,
          ipAddress: null, // Set from request headers in the API route layer
          signatureType,
          signatureImagePath,
          signedPdfPath,
          signerName: signatureData?.signerName ?? null,
          orgId,
        })
        .onConflictDoNothing();

      invalidate.memberDocuments();
      invalidate.adminDocuments();
      track(profileId, EVENTS.DOCUMENT_SIGNED);
      identifyFromDb(profileId);
    },
    { action: "signDocument" },
  );
}
```

- [ ] **Step 3: Lint and verify**

```bash
npx biome check --write "src/components/documents/sign-document-dialog.tsx" "src/app/(app)/(portal)/member/documents/actions.ts"
```

- [ ] **Step 4: Update callers that pass `signerName` to SignDocumentDialog**

Search for all usages of `SignDocumentDialog` and add the `signerName` prop. The main callers are:
- `src/components/documents/document-list.tsx`
- `src/app/(app)/(portal)/member/onboarding/document-signing-gate.tsx`

Each needs to pass the member's name from their data context.

- [ ] **Step 5: Commit**

```bash
git add src/components/documents/ src/app/(app)/(portal)/member/documents/actions.ts
git commit -m "feat: replace Documenso embed with native SignaturePad in sign dialog"
```

---

### Task 6: Update Signed PDF Download Routes

**Files:**
- Modify: `src/app/api/member/documents/signed-pdf/route.ts`
- Modify: `src/app/api/admin/documents/signed-pdf/route.ts`

**Dependencies:** Task 5

**Verification:** `npx biome check` passes on both files.

**Approval Gate:** none

**Linear Sync:** Comment confirming routes serve from storage.

- [ ] **Step 1: Update member signed PDF route**

Replace Documenso download with Supabase Storage signed URL:

```typescript
// src/app/api/member/documents/signed-pdf/route.ts
import type { NextRequest } from "next/server";

import { and, eq } from "drizzle-orm";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { db } from "@/lib/drizzle";
import { documentSignatures } from "@/lib/drizzle/schema/schema";
import { getSignedDownloadUrl } from "@/lib/storage/client";

export async function GET(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  const docId = request.nextUrl.searchParams.get("docId");
  if (!docId) return apiError("Missing docId parameter", 400);

  const signature = await db.query.documentSignatures.findFirst({
    where: and(
      eq(documentSignatures.documentId, docId),
      eq(documentSignatures.userId, user.id),
      eq(documentSignatures.orgId, user.orgId),
    ),
    columns: { signedPdfPath: true, documensoDocumentId: true },
  });

  if (!signature) return apiError("Signature not found", 404);

  // Serve from storage if we have a signed PDF path
  if (signature.signedPdfPath) {
    const url = await getSignedDownloadUrl("documents", signature.signedPdfPath, 3600);
    return Response.redirect(url);
  }

  // Legacy: if only documensoDocumentId exists, return not available
  return apiError("Signed PDF not available for this document", 404);
}
```

- [ ] **Step 2: Update admin signed PDF route similarly**

Same pattern but with admin auth check. See `src/app/api/admin/documents/signed-pdf/route.ts`.

- [ ] **Step 3: Commit**

```bash
git add src/app/api/member/documents/signed-pdf/ src/app/api/admin/documents/signed-pdf/
git commit -m "feat: serve signed PDFs from storage instead of Documenso"
```

---

## Phase 3: Waiver Content & Templates

### Task 7: Waiver Renderer Component

**Files:**
- Create: `src/components/documents/waiver-renderer.tsx`

**Dependencies:** Task 2 (types)

**Verification:** `npx biome check src/components/documents/waiver-renderer.tsx`

**Approval Gate:** none

**Linear Sync:** Comment confirming component renders correctly.

- [ ] **Step 1: Create the waiver renderer**

```tsx
// src/components/documents/waiver-renderer.tsx
import type { WaiverContent } from "@/lib/waivers/types";

interface WaiverRendererProps {
  content: WaiverContent;
  className?: string;
}

/**
 * Renders structured waiver content as clean HTML.
 * Used in both the admin preview and the member signing view.
 */
export function WaiverRenderer({ content, className }: WaiverRendererProps) {
  return (
    <article className={className}>
      <h1 className="mb-6 text-center font-bold text-2xl">{content.title}</h1>

      {content.effectiveDate && (
        <p className="mb-6 text-center text-base-content/60 text-sm">
          Effective: {new Date(content.effectiveDate).toLocaleDateString("en-US", { dateStyle: "long" })}
        </p>
      )}

      <div className="space-y-6">
        {content.sections.map((section, index) => (
          <section key={section.id}>
            <h2 className="mb-2 font-semibold text-lg">
              {index + 1}. {section.heading}
            </h2>
            <div className="whitespace-pre-wrap text-base-content/80 text-sm leading-relaxed">{section.body}</div>
          </section>
        ))}
      </div>

      {content.orgFields?.campName && (
        <p className="mt-8 text-center text-base-content/40 text-xs">
          {content.orgFields.campName}
          {content.orgFields.eventYear ? ` ${content.orgFields.eventYear}` : ""}
        </p>
      )}
    </article>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/components/documents/waiver-renderer.tsx
git commit -m "feat: WaiverRenderer component for structured waiver content"
```

---

### Task 8: Seed Waiver Templates (Including Culture Contract)

**Files:**
- Create: `src/lib/waivers/templates.ts`
- Create: `src/lib/waivers/system-prompt.ts`

**Dependencies:** Task 2 (types)

**Verification:** `pnpm test -- templates` (if tests added) or `npx biome check src/lib/waivers/`

**Approval Gate:** Requires review — these are the default legal/culture templates that ship with the product.

**Linear Sync:** Comment with template names and categories.

- [ ] **Step 1: Create waiver templates**

```typescript
// src/lib/waivers/templates.ts
import type { WaiverCategory, WaiverContent } from "./types";

interface WaiverTemplate {
  slug: string;
  name: string;
  description: string;
  category: WaiverCategory;
  content: WaiverContent;
}

export const WAIVER_TEMPLATES: WaiverTemplate[] = [
  {
    slug: "general-liability",
    name: "General Liability Waiver",
    description: "Standard liability waiver covering assumption of risk for camp participation",
    category: "liability",
    content: {
      title: "Liability Waiver & Release of Claims",
      sections: [
        {
          id: "assumption-of-risk",
          heading: "Assumption of Risk",
          body: "I voluntarily participate in activities organized by {{campName}} during the {{eventYear}} Burning Man event. I understand that participation involves inherent risks including but not limited to: extreme weather conditions, physical exertion, exposure to art installations and structures, and interaction with heavy equipment and vehicles. I knowingly and freely assume all such risks.",
          required: true,
        },
        {
          id: "release-of-claims",
          heading: "Release of Claims",
          body: "In consideration of being permitted to participate, I hereby release, waive, and discharge {{campName}}, its organizers, volunteers, and affiliates from any and all liability, claims, demands, or causes of action arising out of or related to any loss, damage, or injury sustained while participating in camp activities.",
          required: true,
        },
        {
          id: "medical-acknowledgment",
          heading: "Medical Acknowledgment",
          body: "I certify that I am physically fit and have no medical condition that would prevent my participation. I agree to seek my own medical treatment if needed and understand that {{campName}} is not responsible for providing medical care. I authorize emergency medical treatment if I am unable to communicate my wishes.",
          required: true,
        },
        {
          id: "property",
          heading: "Personal Property",
          body: "I understand that {{campName}} is not responsible for any loss, theft, or damage to my personal property during the event.",
          required: true,
        },
      ],
      effectiveDate: "",
      orgFields: { campName: "{{campName}}", eventYear: 2026 },
    },
  },
  {
    slug: "photo-media-release",
    name: "Photo & Media Release",
    description: "Permission to photograph and use images of participants",
    category: "photo_release",
    content: {
      title: "Photo & Media Release",
      sections: [
        {
          id: "grant-of-rights",
          heading: "Grant of Rights",
          body: "I grant {{campName}} and its designees the right to photograph, film, and record my likeness, voice, and activities during the {{eventYear}} event. I grant permission to use these materials for camp documentation, social media, promotional materials, and archival purposes.",
          required: true,
        },
        {
          id: "usage-scope",
          heading: "Usage Scope",
          body: "Materials may be used in print, digital, and social media formats. I waive any right to inspect or approve the finished materials. I understand that I will not receive compensation for the use of my likeness.",
          required: true,
        },
        {
          id: "opt-out",
          heading: "Opt-Out Process",
          body: "I understand that I may request removal of specific images by contacting camp leadership. Reasonable efforts will be made to accommodate such requests, though materials already published may not be retractable.",
          required: false,
        },
      ],
      effectiveDate: "",
      orgFields: { campName: "{{campName}}", eventYear: 2026 },
    },
  },
  {
    slug: "culture-contract",
    name: "Culture Contract",
    description: "Informal camp culture agreement in the spirit of Burning Man — keep it fun, keep it real",
    category: "culture_contract",
    content: {
      title: "Camp Culture Contract",
      sections: [
        {
          id: "the-vibe",
          heading: "The Vibe",
          body: "This isn't a legal document — it's a pinky promise. We're all here to build something beautiful in the dust, and that takes everyone rowing in the same direction. By signing this, you're saying: \"I'm in. Let's do this.\"",
          required: true,
        },
        {
          id: "radical-participation",
          heading: "Show Up & Pitch In",
          body: "We're a participatory camp, not a resort. Everyone contributes — whether that's a kitchen shift, a build day, greeting newcomers, or fixing what breaks at 2am. Your specific contributions are tracked through the shift system, but the real magic happens when you see something that needs doing and just... do it.",
          required: true,
        },
        {
          id: "radical-self-reliance",
          heading: "Come Prepared",
          body: "Bring what you need to survive. Water, shade, dust protection, medications, good vibes — the basics. The camp provides shared infrastructure, meals, and community, but your personal survival is your responsibility. The desert is no joke.",
          required: true,
        },
        {
          id: "respect-the-space",
          heading: "Respect the Space & Each Other",
          body: "Consent is everything. Ask before you hug, photograph, or borrow. Clean up after yourself (and sometimes after others — it's the playa way). Quiet hours exist because sleep is survival. If someone looks like they're struggling, check in on them.",
          required: true,
        },
        {
          id: "communal-effort",
          heading: "Leave No Trace (Seriously)",
          body: "MOOP (Matter Out Of Place) is everyone's problem. If it's on the ground, pick it up — even if it's not yours. Strike is not optional. We arrived together, we leave together, and we leave the playa better than we found it.",
          required: true,
        },
        {
          id: "the-deal",
          heading: "The Deal",
          body: "You pay your dues on time. You do your shifts. You communicate when plans change. You treat campmates like the chosen family they are. In return, you get a home on the playa, meals, infrastructure, and a community that has your back. That's the deal.",
          required: true,
        },
      ],
      effectiveDate: "",
      orgFields: { campName: "{{campName}}", eventYear: 2026 },
    },
  },
  {
    slug: "code-of-conduct",
    name: "Code of Conduct",
    description: "Community standards for respectful and safe participation",
    category: "code_of_conduct",
    content: {
      title: "Code of Conduct",
      sections: [
        {
          id: "core-values",
          heading: "Core Values",
          body: "{{campName}} is guided by the Ten Principles of Burning Man. We are committed to radical inclusion, gifting, self-reliance, self-expression, communal effort, civic responsibility, leaving no trace, participation, immediacy, and decommodification.",
          required: true,
        },
        {
          id: "consent",
          heading: "Consent & Boundaries",
          body: "Enthusiastic consent is required for all physical contact, photography, and participation in activities. \"No\" is a complete sentence. Respect personal boundaries without question or pressure. If you're unsure, ask.",
          required: true,
        },
        {
          id: "zero-tolerance",
          heading: "Zero Tolerance",
          body: "{{campName}} maintains zero tolerance for: harassment, assault, theft, non-consensual photography, and destruction of property. Violations will result in immediate removal from camp and may be reported to event authorities.",
          required: true,
        },
        {
          id: "conflict-resolution",
          heading: "Conflict Resolution",
          body: "Disagreements happen in close quarters. Approach conflicts with curiosity, not judgment. Speak directly with the person involved first. If unresolved, bring it to a camp lead. We're all adults in the desert — act like it.",
          required: true,
        },
        {
          id: "substances",
          heading: "Substance Policy",
          body: "What you put in your body is your business, but how you behave is everyone's business. If you can't fulfill your responsibilities or you're affecting others' safety or enjoyment, camp leadership may intervene. Look out for each other.",
          required: true,
        },
      ],
      effectiveDate: "",
      orgFields: { campName: "{{campName}}", eventYear: 2026 },
    },
  },
  {
    slug: "medical-consent",
    name: "Medical Information & Consent",
    description: "Emergency medical consent and health information disclosure",
    category: "medical_consent",
    content: {
      title: "Medical Information & Emergency Consent",
      sections: [
        {
          id: "emergency-consent",
          heading: "Emergency Medical Consent",
          body: "In the event of a medical emergency where I am unable to communicate, I authorize {{campName}} camp leads and medical personnel to make emergency medical decisions on my behalf and to share my emergency contact and medical information with medical providers.",
          required: true,
        },
        {
          id: "health-disclosure",
          heading: "Health Disclosure",
          body: "I understand that I may voluntarily share relevant health information (allergies, medications, conditions) with camp leadership to facilitate my safety. This information will be kept confidential and used only for emergency response purposes.",
          required: true,
        },
        {
          id: "limitations",
          heading: "Limitations of Care",
          body: "I understand that {{campName}} does not provide professional medical care. Camp medical supplies are limited to basic first aid. For serious medical issues, I will seek treatment at the event's medical facilities (Rampart) or arrange my own transport to medical care in Reno.",
          required: true,
        },
      ],
      effectiveDate: "",
      orgFields: { campName: "{{campName}}", eventYear: 2026 },
    },
  },
  {
    slug: "vehicle-rv-responsibility",
    name: "Vehicle & RV Responsibility",
    description: "Responsibility agreement for vehicles and RVs on camp premises",
    category: "vehicle_responsibility",
    content: {
      title: "Vehicle & RV Responsibility Agreement",
      sections: [
        {
          id: "placement",
          heading: "Placement & Movement",
          body: "I will follow all placement instructions from camp leadership and Burning Man placement teams. I will not move my vehicle/RV without coordination. I understand that placement decisions are final and based on camp layout requirements.",
          required: true,
        },
        {
          id: "power",
          heading: "Power & Utilities",
          body: "If connecting to camp power, I will follow all electrical safety guidelines provided by the power team. I am responsible for my own generator fuel, gray water containment, and waste management. RVs must not exceed the amperage allocated to their connection.",
          required: true,
        },
        {
          id: "liability",
          heading: "Vehicle Liability",
          body: "I am solely responsible for my vehicle/RV and any damage it causes to camp infrastructure, other vehicles, or persons. {{campName}} is not liable for any damage to my vehicle from environmental conditions, neighboring camps, or event operations.",
          required: true,
        },
        {
          id: "strike",
          heading: "Strike Commitment",
          body: "I commit to having my vehicle/RV packed and ready to depart by the agreed-upon strike deadline. Vehicles not moved by the deadline may be towed at the owner's expense. No exceptions — the BLM permit requires full restoration of the site.",
          required: true,
        },
      ],
      effectiveDate: "",
      orgFields: { campName: "{{campName}}", eventYear: 2026 },
    },
  },
];
```

- [ ] **Step 2: Create the AI system prompt**

```typescript
// src/lib/waivers/system-prompt.ts

export const WAIVER_BUILDER_SYSTEM_PROMPT = `You are a waiver and document specialist for camp and event management. You help camp organizers create, customize, and refine waivers and agreements for their communities.

## Your Expertise
- Liability waivers for outdoor events and gatherings
- Photo and media release agreements
- Codes of conduct for participatory communities
- Medical consent and emergency information forms
- Vehicle and property responsibility agreements
- Culture contracts — informal, fun agreements that set community expectations

## Your Personality
- Professional but approachable — these are camp organizers, not lawyers
- You understand Burning Man culture and the Ten Principles
- You keep legal language clear and readable, not intimidating
- For culture contracts, you match the camp's vibe — irreverent, warm, direct
- You suggest sections proactively based on the camp's context

## How You Work
- You have tool calls to add, update, and remove sections from the waiver draft
- When the user asks for changes, use the appropriate tool — don't just describe what to change
- After making changes, briefly explain what you did and ask if they want to adjust further
- Use {{campName}} and {{eventYear}} as placeholders — they'll be filled in automatically

## Important Guidelines
- NEVER provide actual legal advice — you generate waiver language, but recommend legal review
- Always include a note that the waiver should be reviewed by a qualified attorney
- Keep sections focused — one topic per section
- Use plain language that participants will actually read
- For culture contracts, be genuine and fun — not corporate or preachy
`;
```

- [ ] **Step 3: Commit**

```bash
git add src/lib/waivers/templates.ts src/lib/waivers/system-prompt.ts
git commit -m "feat: seed waiver templates including culture contract + AI system prompt"
```

---

## Phase 4: AI Waiver Builder

### Task 9: AI Route Handler

**Files:**
- Create: `src/app/api/ai/waiver/route.ts`

**Dependencies:** Task 8 (system prompt, types)

**Verification:** `npx biome check src/app/api/ai/waiver/route.ts` passes. Manual test: `curl -X POST /api/ai/waiver` with a chat message returns streaming response.

**Approval Gate:** Requires review — this is the AI integration point with cost implications.

**Linear Sync:** Comment confirming streaming works with tool calls.

- [ ] **Step 1: Install AI SDK packages**

```bash
pnpm add ai @ai-sdk/react
```

- [ ] **Step 2: Create the route handler**

```typescript
// src/app/api/ai/waiver/route.ts
import { anthropic } from "@ai-sdk/anthropic";
import { stepCountIs, streamText, tool } from "ai";
import { z } from "zod";

import { requireAdminContext } from "@/lib/auth/clerk";
import { WAIVER_BUILDER_SYSTEM_PROMPT } from "@/lib/waivers/system-prompt";

export async function POST(request: Request) {
  // Verify admin access
  try {
    await requireAdminContext();
  } catch {
    return new Response("Unauthorized", { status: 401 });
  }

  const { messages } = await request.json();

  const result = streamText({
    model: anthropic("claude-sonnet-4-6-20250514"),
    system: WAIVER_BUILDER_SYSTEM_PROMPT,
    messages,
    tools: {
      addSection: tool({
        description: "Add a new section to the waiver draft",
        parameters: z.object({
          afterSectionId: z
            .string()
            .optional()
            .describe("Insert after this section ID. Omit to append at end."),
          heading: z.string().describe("Section heading"),
          body: z.string().describe("Section body text. Use {{campName}} and {{eventYear}} as placeholders."),
          required: z.boolean().default(true).describe("Whether this section requires acknowledgment"),
        }),
      }),
      updateSection: tool({
        description: "Update an existing section's content",
        parameters: z.object({
          sectionId: z.string().describe("The section ID to update"),
          heading: z.string().optional().describe("New heading (omit to keep current)"),
          body: z.string().optional().describe("New body text (omit to keep current)"),
          required: z.boolean().optional().describe("New required flag (omit to keep current)"),
        }),
      }),
      removeSection: tool({
        description: "Remove a section from the waiver draft",
        parameters: z.object({
          sectionId: z.string().describe("The section ID to remove"),
        }),
      }),
      setTitle: tool({
        description: "Set the waiver title",
        parameters: z.object({
          title: z.string().describe("The new waiver title"),
        }),
      }),
    },
    stopWhen: stepCountIs(5),
  });

  return result.toUIMessageStreamResponse();
}
```

- [ ] **Step 3: Commit**

```bash
git add src/app/api/ai/waiver/ package.json pnpm-lock.yaml
git commit -m "feat: AI waiver builder route handler with section manipulation tools"
```

---

### Task 10: Waiver Builder Chat UI

**Files:**
- Create: `src/app/(app)/(portal)/admin/documents/waiver-builder/page.tsx`
- Create: `src/app/(app)/(portal)/admin/documents/waiver-builder/waiver-chat.tsx`
- Create: `src/app/(app)/(portal)/admin/documents/waiver-builder/waiver-preview.tsx`

**Dependencies:** Task 7 (WaiverRenderer), Task 8 (templates), Task 9 (AI route)

**Verification:** `npx biome check src/app/(app)/(portal)/admin/documents/waiver-builder/` passes. Manual test: navigate to waiver builder, select template, chat with AI, see live preview update.

**Approval Gate:** Requires review — this is the headline feature UX.

**Linear Sync:** Comment with screenshots of the split-pane UI.

- [ ] **Step 1: Create the server component page**

```tsx
// src/app/(app)/(portal)/admin/documents/waiver-builder/page.tsx
import type { Metadata } from "next";

import { requireAdminContext } from "@/lib/auth/clerk";
import { WAIVER_TEMPLATES } from "@/lib/waivers/templates";

import { WaiverChat } from "./waiver-chat";

export const metadata: Metadata = {
  title: "Waiver Builder | Admin",
  description: "Create and customize waivers with AI assistance",
};

export default async function WaiverBuilderPage() {
  await requireAdminContext();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">Waiver Builder</h1>
        <p className="mt-1 text-base-content/60">Create and customize waivers with AI assistance</p>
      </div>

      <WaiverChat templates={WAIVER_TEMPLATES.map((t) => ({ slug: t.slug, name: t.name, description: t.description, category: t.category }))} />
    </div>
  );
}
```

- [ ] **Step 2: Create the chat + preview component**

This is where you have a meaningful design decision to make. The `WaiverChat` component manages the split-pane layout, the `useChat` hook, and the draft waiver state. The AI's tool calls modify the draft state, which renders in the live preview.

```tsx
// src/app/(app)/(portal)/admin/documents/waiver-builder/waiver-chat.tsx
"use client";

import { useCallback, useState } from "react";

import { useChat } from "@ai-sdk/react";
import { FileText, Send, Sparkles } from "lucide-react";

import { WaiverRenderer } from "@/components/documents/waiver-renderer";
import type { WaiverContent, WaiverSection } from "@/lib/waivers/types";
import { WAIVER_TEMPLATES } from "@/lib/waivers/templates";

interface TemplateSummary {
  slug: string;
  name: string;
  description: string;
  category: string;
}

interface WaiverChatProps {
  templates: TemplateSummary[];
}

export function WaiverChat({ templates }: WaiverChatProps) {
  const [draft, setDraft] = useState<WaiverContent | null>(null);
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null);

  const applyToolCall = useCallback((toolName: string, args: Record<string, unknown>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      switch (toolName) {
        case "addSection": {
          const newSection: WaiverSection = {
            id: `s${Date.now()}`,
            heading: args.heading as string,
            body: args.body as string,
            required: (args.required as boolean) ?? true,
          };
          const sections = [...prev.sections];
          const afterId = args.afterSectionId as string | undefined;
          if (afterId) {
            const idx = sections.findIndex((s) => s.id === afterId);
            sections.splice(idx + 1, 0, newSection);
          } else {
            sections.push(newSection);
          }
          return { ...prev, sections };
        }
        case "updateSection": {
          const sectionId = args.sectionId as string;
          return {
            ...prev,
            sections: prev.sections.map((s) =>
              s.id === sectionId
                ? {
                    ...s,
                    heading: (args.heading as string) ?? s.heading,
                    body: (args.body as string) ?? s.body,
                    required: (args.required as boolean) ?? s.required,
                  }
                : s,
            ),
          };
        }
        case "removeSection": {
          return { ...prev, sections: prev.sections.filter((s) => s.id !== args.sectionId) };
        }
        case "setTitle": {
          return { ...prev, title: args.title as string };
        }
        default:
          return prev;
      }
    });
  }, []);

  const { messages, input, setInput, sendMessage, status } = useChat({
    api: "/api/ai/waiver",
    onToolCall: ({ toolCall }) => {
      applyToolCall(toolCall.toolName, toolCall.args as Record<string, unknown>);
    },
  });

  const isLoading = status === "streaming" || status === "submitted";

  function handleSelectTemplate(slug: string) {
    const template = WAIVER_TEMPLATES.find((t) => t.slug === slug);
    if (!template) return;
    setDraft(template.content);
    setSelectedTemplate(slug);
  }

  // Template selection screen
  if (!draft) {
    return (
      <div className="space-y-4">
        <h2 className="font-semibold text-lg">Choose a starting template</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {templates.map((t) => (
            <button
              key={t.slug}
              type="button"
              className="card border border-base-300 bg-base-100 text-left transition-shadow hover:shadow-md"
              onClick={() => handleSelectTemplate(t.slug)}
            >
              <div className="card-body gap-2 p-4">
                <div className="flex items-center gap-2">
                  <FileText className="h-5 w-5 text-primary" />
                  <h3 className="font-semibold">{t.name}</h3>
                </div>
                <p className="text-base-content/60 text-sm">{t.description}</p>
                <span className="badge badge-ghost badge-sm">{t.category.replace("_", " ")}</span>
              </div>
            </button>
          ))}
        </div>

        <button
          type="button"
          className="btn btn-outline"
          onClick={() =>
            setDraft({
              title: "New Waiver",
              sections: [{ id: "s1", heading: "Section 1", body: "Enter content here...", required: true }],
            })
          }
        >
          <Sparkles className="h-4 w-4" />
          Start from scratch
        </button>
      </div>
    );
  }

  // Split-pane: chat + preview
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Chat pane */}
      <div className="flex flex-col rounded-lg border border-base-300 bg-base-100">
        <div className="border-b border-base-300 p-4">
          <h2 className="flex items-center gap-2 font-semibold">
            <Sparkles className="h-5 w-5 text-primary" />
            AI Assistant
          </h2>
          <p className="text-base-content/60 text-xs">Describe changes and I'll update the waiver</p>
        </div>

        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4" style={{ maxHeight: "60vh" }}>
          {messages.length === 0 && (
            <p className="text-base-content/40 text-sm">
              I've loaded the <strong>{selectedTemplate}</strong> template. Tell me how you'd like to customize it — for
              example: "Add a section about pets" or "Make the liability language stronger."
            </p>
          )}
          {messages.map((msg) => (
            <div key={msg.id} className={`chat ${msg.role === "user" ? "chat-end" : "chat-start"}`}>
              <div className={`chat-bubble ${msg.role === "user" ? "chat-bubble-primary" : ""}`}>
                {msg.content}
              </div>
            </div>
          ))}
          {isLoading && (
            <div className="chat chat-start">
              <div className="chat-bubble">
                <span className="loading loading-dots loading-sm" />
              </div>
            </div>
          )}
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim()) {
              sendMessage({ text: input });
              setInput("");
            }
          }}
          className="flex gap-2 border-t border-base-300 p-4"
        >
          <input
            type="text"
            className="input input-bordered flex-1"
            placeholder="Describe changes to the waiver..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={isLoading}
          />
          <button type="submit" className="btn btn-primary" disabled={isLoading || !input.trim()}>
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>

      {/* Preview pane */}
      <div className="rounded-lg border border-base-300 bg-base-100">
        <div className="border-b border-base-300 p-4">
          <h2 className="font-semibold">Preview</h2>
          <p className="text-base-content/60 text-xs">How members will see this waiver</p>
        </div>
        <div className="max-h-[70vh] overflow-y-auto p-6">
          <WaiverRenderer content={draft} />
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Add nav item for waiver builder**

In `src/components/admin-nav.tsx`, add a nav item under the Communications section or as a sub-item of Documents:

```typescript
// In the navSections array, add to the "Communications" section items:
{ href: "/admin/documents/waiver-builder", label: "Waiver Builder", icon: FileText },
```

- [ ] **Step 4: Lint**

```bash
npx biome check --write "src/app/(app)/(portal)/admin/documents/waiver-builder/"
```

- [ ] **Step 5: Commit**

```bash
git add src/app/(app)/(portal)/admin/documents/waiver-builder/ src/components/admin-nav.tsx
git commit -m "feat: AI waiver builder with split-pane chat + live preview"
```

---

## Phase 5: Email Reminders

### Task 11: Document Reminder Cron Job

**Files:**
- Create: `src/app/api/cron/document-reminders/route.ts`
- Create: `src/app/api/cron/document-reminders/route.test.ts`

**Dependencies:** Task 1 (schema), existing `documentReminders` table, existing `DocumentReminderEmail` template

**Verification:** `pnpm test -- document-reminders`

**Approval Gate:** none

**Linear Sync:** Comment with test results.

- [ ] **Step 1: Write the test**

```typescript
// src/app/api/cron/document-reminders/route.test.ts
import { describe, expect, it, vi } from "vitest";

const mockDb = {
  select: vi.fn().mockReturnThis(),
  from: vi.fn().mockReturnThis(),
  leftJoin: vi.fn().mockReturnThis(),
  where: vi.fn().mockReturnThis(),
  execute: vi.fn().mockResolvedValue([]),
};

vi.mock("@/lib/drizzle", () => ({ db: mockDb }));
vi.mock("@/lib/email/client", () => ({ sendEmail: vi.fn().mockResolvedValue({ success: true }) }));
vi.mock("@/app/api/cron/guard", () => ({ skipCronEmailsInPreview: vi.fn().mockReturnValue(null) }));

describe("POST /api/cron/document-reminders", () => {
  it("returns success with no pending reminders", async () => {
    const { POST } = await import("./route");
    const response = await POST();
    const data = await response.json();
    expect(data.success).toBe(true);
    expect(data.sent).toBe(0);
  });
});
```

- [ ] **Step 2: Implement the cron route**

```typescript
// src/app/api/cron/document-reminders/route.ts
import { and, eq, isNull, lte, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { skipCronEmailsInPreview } from "@/app/api/cron/guard";
import { db } from "@/lib/drizzle";
import { documentReminders, documents, documentSignatures, profiles } from "@/lib/drizzle/schema/schema";
import { sendEmail } from "@/lib/email/client";
import { DocumentReminderEmail } from "@/lib/email/templates/document-reminder";
import { logError, logInfo } from "@/lib/errors/logger";

export async function POST() {
  const skip = skipCronEmailsInPreview("cron:document-reminders");
  if (skip) return skip;

  try {
    // Find active documents with deadlines approaching that have unsigned members
    const now = new Date();
    const activeDocuments = await db.query.documents.findMany({
      where: and(eq(documents.isActive, true), lte(documents.deadline, sql`NOW() + interval '7 days'`)),
      columns: { id: true, name: true, deadline: true, orgId: true },
    });

    let sent = 0;

    for (const doc of activeDocuments) {
      // Find members who haven't signed
      const unsignedMembers = await db
        .select({ id: profiles.id, firstName: profiles.firstName, email: profiles.email })
        .from(profiles)
        .where(
          and(
            eq(profiles.orgId, doc.orgId),
            eq(profiles.status, "active"),
            isNull(
              db
                .select({ id: documentSignatures.id })
                .from(documentSignatures)
                .where(
                  and(eq(documentSignatures.documentId, doc.id), eq(documentSignatures.userId, profiles.id)),
                )
                .limit(1),
            ),
          ),
        );

      for (const member of unsignedMembers) {
        if (!member.email) continue;

        // Determine reminder type based on deadline proximity
        const daysUntil = doc.deadline
          ? Math.ceil((new Date(doc.deadline).getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
          : null;

        let reminderType: "initial" | "7day" | "3day" | "1day" | "overdue" = "initial";
        if (daysUntil !== null) {
          if (daysUntil <= 0) reminderType = "overdue";
          else if (daysUntil <= 1) reminderType = "1day";
          else if (daysUntil <= 3) reminderType = "3day";
          else if (daysUntil <= 7) reminderType = "7day";
        }

        // Check if we already sent this reminder type
        const existingReminder = await db.query.documentReminders.findFirst({
          where: and(
            eq(documentReminders.documentId, doc.id),
            eq(documentReminders.userId, member.id),
            eq(documentReminders.reminderType, reminderType),
          ),
        });

        if (existingReminder) continue;

        // Send email
        await sendEmail({
          to: member.email,
          subject: `Document signature required: ${doc.name}`,
          react: DocumentReminderEmail({
            firstName: member.firstName ?? "Campmate",
            documentName: doc.name,
            deadline: doc.deadline ?? "No deadline",
            signUrl: `/member/documents`,
            reminderType,
          }),
        });

        // Record reminder
        await db.insert(documentReminders).values({
          documentId: doc.id,
          userId: member.id,
          reminderType,
          orgId: doc.orgId,
        });

        sent++;
      }
    }

    logInfo(`Document reminders sent: ${sent}`, { action: "cron:document-reminders" });
    return NextResponse.json({ success: true, sent });
  } catch (err) {
    logError(err, { action: "cron:document-reminders" });
    return NextResponse.json({ success: false, error: "Internal error" }, { status: 500 });
  }
}
```

- [ ] **Step 3: Run test**

```bash
pnpm test -- document-reminders
```

- [ ] **Step 4: Commit**

```bash
git add src/app/api/cron/document-reminders/
git commit -m "feat: document reminder cron job with deadline-based urgency"
```

---

## Phase 6: Cleanup

### Task 12: Remove Documenso Dependencies

**Files:**
- Delete: `src/lib/documenso/client.ts`
- Delete: `src/lib/documenso/actions.ts`
- Delete: `src/app/api/webhooks/documenso/route.ts`
- Delete: `src/app/(app)/(embed)/sign/` (entire directory)
- Modify: `package.json` — remove `@documenso/sdk-typescript`, `@documenso/embed-react`

**Dependencies:** All previous tasks completed and verified.

**Verification:** `pnpm build` succeeds with no Documenso imports. `grep -r "documenso" src/` returns only schema references (column names, which are fine).

**Approval Gate:** Requires review — this is a destructive removal of the external integration.

**Linear Sync:** Comment confirming clean build and no broken imports.

- [ ] **Step 1: Remove Documenso packages**

```bash
pnpm remove @documenso/sdk-typescript @documenso/embed-react
```

- [ ] **Step 2: Delete Documenso-specific files**

```bash
rm -rf src/lib/documenso/
rm -rf "src/app/api/webhooks/documenso/"
rm -rf "src/app/(app)/(embed)/sign/"
```

- [ ] **Step 3: Remove Documenso imports from admin document actions**

In `src/app/(app)/(portal)/admin/documents/actions.ts`, remove all `createDocumensoTemplate`, `deleteDocumensoTemplate` calls and imports. The `createDocument` function should store documents without creating Documenso templates.

- [ ] **Step 4: Clean up member document actions**

In `src/app/(app)/(portal)/member/documents/actions.ts`, remove the `createSigningRequestForDocument` function entirely (no longer needed — signing is now synchronous in the dialog).

- [ ] **Step 5: Verify clean build**

```bash
pnpm build
grep -r "documenso" src/ --include="*.ts" --include="*.tsx" | grep -v "schema" | grep -v "node_modules"
```

Expected: no results (only schema column references remain, which are fine).

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore: remove Documenso external dependency

Replaced by native signing system with SignaturePad component,
pdf-lib PDF generation, and AI waiver builder."
```

---

## Summary

| Phase | Tasks | Key Deliverable |
|-------|-------|-----------------|
| 1. Schema + Foundations | 1-4 | Migration, types, SignaturePad, PDF generation |
| 2. Native Signing | 5-6 | Replace Documenso embed, update PDF routes |
| 3. Waiver Content | 7-8 | WaiverRenderer, 6 seed templates (incl. culture contract) |
| 4. AI Builder | 9-10 | AI chat route, split-pane waiver builder UI |
| 5. Email Lifecycle | 11 | Cron-based document reminders |
| 6. Cleanup | 12 | Remove Documenso packages and dead code |

Each phase is independently shippable. Phase 1-2 can deploy immediately to replace Documenso. Phase 3-4 adds the AI waiver builder as a new feature. Phase 5-6 completes the migration.
