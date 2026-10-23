# Contract System Phase 2: Admin UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform contract management from freeform HTML to a section-based system with letterhead branding, a 3-tab document detail page, and a settings page for template configuration.

**Architecture:** A `contract_sections` table stores named, ordered content sections per document. A pure `renderContractHtml()` function combines letterhead config (from `app_config`) with sections to produce final HTML. The document detail page uses a 3-tab layout (Details, Editor, Signatures). Existing `html_content` is auto-migrated to sections. The signing flow and PDF generation receive rendered HTML unchanged.

**Tech Stack:** TypeScript, React, TipTap v3, Supabase (PostgREST), DaisyUI, Zod, Vitest

**Spec:** `docs/superpowers/specs/2026-04-10-contract-system-phase2-design.md`

---

## File Structure

| File | Action | Responsibility |
|------|--------|---------------|
| `supabase/migrations/00231_contract_sections_and_letterhead.sql` | Create | New table + app_config columns + data migration |
| `src/types/documents.ts` | Modify | Add ContractSectionRow, ContractSection, LetterheadConfig |
| `src/lib/documents/contract-template.ts` | Create | `renderContractHtml()` pure function |
| `src/lib/documents/contract-template.test.ts` | Create | Template rendering tests |
| `src/app/(portal)/admin/documents/actions.ts` | Modify | Add section CRUD + metadata update + rendered contract actions |
| `src/app/(portal)/admin/documents/[id]/page.tsx` | Modify | Fetch sections + template, render tabs |
| `src/app/(portal)/admin/documents/[id]/document-detail-tabs.tsx` | Create | 3-tab client shell |
| `src/app/(portal)/admin/documents/[id]/details-tab.tsx` | Create | Metadata editing form |
| `src/app/(portal)/admin/documents/[id]/editor-tab.tsx` | Create | Section-based editor |
| `src/app/(portal)/admin/documents/[id]/signatures-tab.tsx` | Create | Filtered signatures + progress |
| `src/app/(portal)/admin/settings/contracts/page.tsx` | Create | Letterhead settings page |
| `src/app/(portal)/admin/settings/contracts/actions.ts` | Create | Settings server actions |
| `src/app/(portal)/admin/settings/page.tsx` | Modify | Add Contracts card to settings grid |
| `supabase/seeds/html_contracts.sql` | Modify | Create sections instead of raw html_content |
| `scripts/generate-html-contracts-seed.ts` | Modify | Generate sections-based seed SQL |

---

## Task 1: Database Migration

**Files:**
- Create: `supabase/migrations/00231_contract_sections_and_letterhead.sql`

- [ ] **Step 1: Create the migration file**

```sql
-- Contract sections: named, ordered content blocks within a contract document
CREATE TABLE contract_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID REFERENCES documents(id) ON DELETE CASCADE NOT NULL,
  title TEXT NOT NULL,
  body_html TEXT NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_contract_sections_document ON contract_sections(document_id);
CREATE INDEX idx_contract_sections_sort ON contract_sections(document_id, sort_order);

CREATE TRIGGER contract_sections_updated_at
  BEFORE UPDATE ON contract_sections
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();

-- RLS: admin-only CRUD
ALTER TABLE contract_sections ENABLE ROW LEVEL SECURITY;

CREATE POLICY "contract_sections_admin_all" ON contract_sections
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role IN ('admin', 'super_admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
        AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- Letterhead config on existing app_config singleton
ALTER TABLE app_config ADD COLUMN IF NOT EXISTS camp_name TEXT NOT NULL DEFAULT 'Waffles & House';
ALTER TABLE app_config ADD COLUMN IF NOT EXISTS legal_entity TEXT NOT NULL DEFAULT 'Waffles & House LLC';
ALTER TABLE app_config ADD COLUMN IF NOT EXISTS logo_path TEXT;
ALTER TABLE app_config ADD COLUMN IF NOT EXISTS address_lines TEXT[] DEFAULT '{}';
ALTER TABLE app_config ADD COLUMN IF NOT EXISTS contract_footer_text TEXT;

-- Migrate existing html_content into contract_sections.
-- Each document with html_content gets one section titled "Contract Terms".
-- Full-page HTML (<!DOCTYPE...) has its body extracted; fragments are used as-is.
INSERT INTO contract_sections (document_id, title, body_html, sort_order)
SELECT
  d.id,
  'Contract Terms',
  CASE
    WHEN d.html_content ~* '^\s*<!DOCTYPE' OR d.html_content ~* '^\s*<html'
    THEN COALESCE(
      substring(d.html_content FROM '<body[^>]*>(.*)</body>' ),
      d.html_content
    )
    ELSE d.html_content
  END,
  0
FROM documents d
WHERE d.html_content IS NOT NULL
  AND trim(d.html_content) <> '';
```

- [ ] **Step 2: Apply the migration locally**

Run: `supabase db reset`
Expected: Migration applies, tables created, existing contracts have one section each.

- [ ] **Step 3: Regenerate TypeScript types**

Run: `pnpm db:types`
Expected: `src/types/database.ts` updated with `contract_sections` table and new `app_config` columns.

- [ ] **Step 4: Verify the migration data**

Run: `supabase db reset && psql postgresql://postgres:postgres@localhost:54322/postgres -c "SELECT d.name, cs.title, length(cs.body_html) as html_len FROM contract_sections cs JOIN documents d ON d.id = cs.document_id;"`
Expected: Two rows — one for "Camp Contract & Good Vibes Agreement" and one for "Liability Waiver & Release", each with title "Contract Terms" and non-zero html_len.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/00231_contract_sections_and_letterhead.sql src/types/database.ts
git commit -m "feat: add contract_sections table and letterhead config migration"
```

---

## Task 2: Add TypeScript Types

**Files:**
- Modify: `src/types/documents.ts`

- [ ] **Step 1: Add the new types**

Add after the existing `SignatureRecord` interface at the end of the file:

```typescript
// ---------------------------------------------------------------------------
// Contract sections
// ---------------------------------------------------------------------------

export type ContractSectionRow = Tables<"contract_sections">;

export interface ContractSection {
  readonly id: string;
  readonly title: string;
  readonly bodyHtml: string;
  readonly sortOrder: number;
}

// ---------------------------------------------------------------------------
// Letterhead / template config (from app_config)
// ---------------------------------------------------------------------------

export interface LetterheadConfig {
  readonly campName: string;
  readonly legalEntity: string;
  readonly logoUrl: string | null;
  readonly addressLines: string[];
  readonly footerText: string | null;
}
```

- [ ] **Step 2: Verify compilation**

Run: `npx tsc --noEmit src/types/documents.ts`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/types/documents.ts
git commit -m "feat: add ContractSection and LetterheadConfig types"
```

---

## Task 3: Create `renderContractHtml` with TDD

**Files:**
- Create: `src/lib/documents/contract-template.ts`
- Create: `src/lib/documents/contract-template.test.ts`

- [ ] **Step 1: Write the failing tests**

```typescript
// src/lib/documents/contract-template.test.ts
import { describe, expect, it } from "vitest";

import { renderContractHtml } from "./contract-template";

const defaultTemplate = {
  campName: "Waffles & House",
  legalEntity: "Waffles & House LLC",
  logoUrl: null,
  addressLines: ["123 Camp Road", "Black Rock City, NV"],
  footerText: "Questions? Email camp@wafflecamp.com",
};

describe("renderContractHtml", () => {
  it("renders letterhead with camp name and legal entity", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Test Contract",
      sections: [],
    });

    expect(html).toContain("Waffles &amp; House");
    expect(html).toContain("Waffles &amp; House LLC");
  });

  it("renders address lines", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Test Contract",
      sections: [],
    });

    expect(html).toContain("123 Camp Road");
    expect(html).toContain("Black Rock City, NV");
  });

  it("renders document title as h1", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "2026 Liability Waiver",
      sections: [],
    });

    expect(html).toContain("<h1");
    expect(html).toContain("2026 Liability Waiver");
  });

  it("renders sections with titles as h2 and sanitized body", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Contract",
      sections: [
        { id: "s1", title: "Liability Release", bodyHtml: "<p>You agree to...</p>", sortOrder: 0 },
        { id: "s2", title: "Medical Auth", bodyHtml: "<p>I authorize...</p>", sortOrder: 1 },
      ],
    });

    expect(html).toContain("<h2");
    expect(html).toContain("Liability Release");
    expect(html).toContain("Medical Auth");
    expect(html).toContain("You agree to...");
    expect(html).toContain("I authorize...");
  });

  it("renders sections in sortOrder", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Contract",
      sections: [
        { id: "s2", title: "Second", bodyHtml: "<p>B</p>", sortOrder: 1 },
        { id: "s1", title: "First", bodyHtml: "<p>A</p>", sortOrder: 0 },
      ],
    });

    const firstIdx = html.indexOf("First");
    const secondIdx = html.indexOf("Second");
    expect(firstIdx).toBeLessThan(secondIdx);
  });

  it("sanitizes section body HTML (strips scripts)", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Contract",
      sections: [
        { id: "s1", title: "Test", bodyHtml: '<p>Safe</p><script>alert("xss")</script>', sortOrder: 0 },
      ],
    });

    expect(html).toContain("Safe");
    expect(html).not.toContain("<script");
  });

  it("includes signature-section placeholder", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Contract",
      sections: [],
    });

    expect(html).toContain("signature-section");
    expect(html).toContain("Signature");
    expect(html).toContain("Legal Name");
    expect(html).toContain("Date");
  });

  it("renders footer text when provided", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Contract",
      sections: [],
    });

    expect(html).toContain("Questions? Email camp@wafflecamp.com");
  });

  it("omits footer when footerText is null", () => {
    const html = renderContractHtml({
      template: { ...defaultTemplate, footerText: null },
      documentName: "Contract",
      sections: [],
    });

    expect(html).not.toContain("footer");
  });

  it("includes logo img when logoUrl is provided", () => {
    const html = renderContractHtml({
      template: { ...defaultTemplate, logoUrl: "https://example.com/logo.png" },
      documentName: "Contract",
      sections: [],
    });

    expect(html).toContain('<img');
    expect(html).toContain("https://example.com/logo.png");
  });

  it("omits logo img when logoUrl is null", () => {
    const html = renderContractHtml({
      template: defaultTemplate,
      documentName: "Contract",
      sections: [],
    });

    expect(html).not.toContain("<img");
  });

  it("escapes HTML entities in template text fields", () => {
    const html = renderContractHtml({
      template: { ...defaultTemplate, campName: "Camp <script>evil</script>" },
      documentName: "Contract",
      sections: [],
    });

    expect(html).not.toContain("<script>evil</script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test -- src/lib/documents/contract-template.test.ts`
Expected: FAIL — `Cannot find module './contract-template'`

- [ ] **Step 3: Implement `renderContractHtml`**

```typescript
// src/lib/documents/contract-template.ts
import { sanitizeContractHtml } from "@/lib/documents/contract-html";
import type { ContractSection, LetterheadConfig } from "@/types/documents";

export interface RenderContractInput {
  readonly template: LetterheadConfig;
  readonly documentName: string;
  readonly sections: readonly ContractSection[];
}

/**
 * Renders a complete contract HTML document from letterhead config + ordered sections.
 * Pure function — no DB calls, no side effects.
 *
 * {Pre: sections may be empty; template fields may contain HTML-unsafe characters}
 * {Post: returns self-contained HTML with inline CSS, sanitized section bodies,
 *        and a signature-section placeholder (class="signature-section")}
 */
export function renderContractHtml(input: RenderContractInput): string {
  const { template, documentName, sections } = input;
  const sorted = [...sections].sort((a, b) => a.sortOrder - b.sortOrder);

  const logoHtml = template.logoUrl
    ? `<img src="${escapeAttr(template.logoUrl)}" alt="${escapeHtml(template.campName)} logo" style="max-height:60px;max-width:200px;margin-bottom:8px;" />`
    : "";

  const addressHtml = template.addressLines
    .map((line) => escapeHtml(line))
    .join("<br />");

  const sectionsHtml = sorted
    .map(
      (section) => `
      <div style="margin-bottom:24px;">
        <h2 style="font-size:18px;font-weight:700;color:#1a1a1a;margin:0 0 12px 0;padding-bottom:8px;border-bottom:1px solid #e5e5e5;">
          ${escapeHtml(section.title)}
        </h2>
        <div style="font-size:14px;line-height:1.7;color:#333;">
          ${sanitizeContractHtml(section.bodyHtml)}
        </div>
      </div>`,
    )
    .join("\n");

  const footerHtml = template.footerText
    ? `<div class="contract-footer" style="margin-top:32px;padding-top:16px;border-top:1px solid #ccc;font-size:12px;color:#666;text-align:center;">${escapeHtml(template.footerText)}</div>`
    : "";

  return `<div style="max-width:800px;margin:0 auto;font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#333;line-height:1.6;padding:32px;">
  <!-- Letterhead -->
  <div style="margin-bottom:24px;padding-bottom:16px;border-bottom:2px solid #333;">
    ${logoHtml}
    <div style="font-size:20px;font-weight:700;color:#1a1a1a;">${escapeHtml(template.campName)}</div>
    <div style="font-size:13px;color:#555;">${escapeHtml(template.legalEntity)}</div>
    ${addressHtml ? `<div style="font-size:12px;color:#777;margin-top:4px;">${addressHtml}</div>` : ""}
  </div>

  <!-- Document title -->
  <h1 style="font-size:24px;font-weight:700;color:#1a1a1a;margin:0 0 24px 0;text-align:center;">
    ${escapeHtml(documentName)}
  </h1>

  <!-- Sections -->
  ${sectionsHtml}

  <!-- Signature placeholder -->
  <div class="signature-section" style="margin-top:40px;padding-top:24px;border-top:2px solid #333;">
    <div style="margin-bottom:20px;">
      <div style="font-size:13px;color:#555;margin-bottom:4px;">Signature:</div>
      <div style="border-bottom:1px solid #333;width:300px;height:40px;"></div>
    </div>
    <div style="margin-bottom:20px;">
      <div style="font-size:13px;color:#555;margin-bottom:4px;">Legal Name:</div>
      <div style="border-bottom:1px solid #333;width:300px;height:24px;"></div>
    </div>
    <div>
      <div style="font-size:13px;color:#555;margin-bottom:4px;">Date:</div>
      <div style="border-bottom:1px solid #333;width:200px;height:24px;"></div>
    </div>
  </div>

  ${footerHtml}
</div>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(text: string): string {
  return escapeHtml(text).replace(/'/g, "&#39;");
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test -- src/lib/documents/contract-template.test.ts`
Expected: All 11 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/documents/contract-template.ts src/lib/documents/contract-template.test.ts
git commit -m "feat: add renderContractHtml template renderer with TDD"
```

---

## Task 4: Add Section CRUD and Metadata Server Actions

**Files:**
- Modify: `src/app/(portal)/admin/documents/actions.ts`

This adds the server actions for section management and document metadata updates.

- [ ] **Step 1: Add Zod schemas for new actions**

After the existing schemas at the top of `src/app/(portal)/admin/documents/actions.ts`, add:

```typescript
import type { ContractSection } from "@/types/documents";

const updateDocumentMetadataSchema = z.object({
  name: z.string().trim().min(1, "Document name is required"),
  description: z.string().nullable(),
  document_type: z.enum(["required", "resource", "bike_waiver"]),
  deadline: z.string().date().nullable(),
  is_active: z.boolean(),
});

const saveSectionSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1, "Section title is required"),
  bodyHtml: z.string(),
  sortOrder: z.number().int().min(0),
});

const saveSectionsSchema = z.array(saveSectionSchema).min(1, "At least one section is required");

const updateContractSettingsSchema = z.object({
  campName: z.string().trim().min(1, "Camp name is required"),
  legalEntity: z.string().trim().min(1, "Legal entity is required"),
  addressLines: z.array(z.string()),
  footerText: z.string().nullable(),
  logoPath: z.string().nullable().optional(),
});
```

- [ ] **Step 2: Add `updateDocumentMetadata` action**

```typescript
export async function updateDocumentMetadata(
  id: string,
  data: z.input<typeof updateDocumentMetadataSchema>,
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const supabase = await requireAdminSupabase();
      const parsed = updateDocumentMetadataSchema.parse(data);

      const { error } = await supabase
        .from("documents")
        .update({
          name: parsed.name,
          description: parsed.description,
          document_type: parsed.document_type,
          deadline: parsed.deadline,
          is_active: parsed.is_active,
        })
        .eq("id", id);

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.adminDocuments();
    },
    { action: "updateDocumentMetadata" },
  );
}
```

- [ ] **Step 3: Add `getDocumentSections` action**

```typescript
export async function getDocumentSections(documentId: string): Promise<Result<ContractSection[]>> {
  return withErrorHandling(
    async () => {
      const supabase = await requireAdminSupabase();

      const { data, error } = await supabase
        .from("contract_sections")
        .select("id, title, body_html, sort_order")
        .eq("document_id", documentId)
        .order("sort_order", { ascending: true });

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      return (data || []).map((row) => ({
        id: row.id,
        title: row.title,
        bodyHtml: row.body_html,
        sortOrder: row.sort_order,
      }));
    },
    { action: "getDocumentSections" },
  );
}
```

- [ ] **Step 4: Add `saveDocumentSections` action**

```typescript
export async function saveDocumentSections(
  documentId: string,
  sections: z.input<typeof saveSectionsSchema>,
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const supabase = await requireAdminSupabase();
      const parsed = saveSectionsSchema.parse(sections);

      // Verify document exists
      const { data: doc, error: docError } = await supabase
        .from("documents")
        .select("id")
        .eq("id", documentId)
        .single();

      if (docError || !doc) {
        throw new NotFoundError("Document", documentId);
      }

      // Get existing section IDs for this document
      const { data: existingSections, error: existingError } = await supabase
        .from("contract_sections")
        .select("id")
        .eq("document_id", documentId);

      if (existingError) {
        throw new ActionError(existingError.message, "DATABASE");
      }

      const existingIds = new Set((existingSections || []).map((s) => s.id));
      const incomingIds = new Set(parsed.filter((s) => s.id).map((s) => s.id as string));

      // Delete sections that were removed
      const toDelete = [...existingIds].filter((id) => !incomingIds.has(id));
      if (toDelete.length > 0) {
        const { error: deleteError } = await supabase
          .from("contract_sections")
          .delete()
          .in("id", toDelete);

        if (deleteError) {
          throw new ActionError(deleteError.message, "DATABASE");
        }
      }

      // Upsert remaining sections
      for (const section of parsed) {
        if (section.id && existingIds.has(section.id)) {
          // Update existing
          const { error: updateError } = await supabase
            .from("contract_sections")
            .update({
              title: section.title,
              body_html: section.bodyHtml,
              sort_order: section.sortOrder,
            })
            .eq("id", section.id);

          if (updateError) {
            throw new ActionError(updateError.message, "DATABASE");
          }
        } else {
          // Insert new
          const { error: insertError } = await supabase.from("contract_sections").insert({
            document_id: documentId,
            title: section.title,
            body_html: section.bodyHtml,
            sort_order: section.sortOrder,
          });

          if (insertError) {
            throw new ActionError(insertError.message, "DATABASE");
          }
        }
      }

      invalidate.adminDocuments();
    },
    { action: "saveDocumentSections" },
  );
}
```

- [ ] **Step 5: Add `getRenderedContract` action**

```typescript
import { renderContractHtml } from "@/lib/documents/contract-template";

export async function getRenderedContract(documentId: string): Promise<Result<{ html: string }>> {
  return withErrorHandling(
    async () => {
      const supabase = await requireAdminSupabase();

      const { data: doc, error: docError } = await supabase
        .from("documents")
        .select("name")
        .eq("id", documentId)
        .single();

      if (docError || !doc) {
        throw new NotFoundError("Document", documentId);
      }

      const { data: sections, error: sectionsError } = await supabase
        .from("contract_sections")
        .select("id, title, body_html, sort_order")
        .eq("document_id", documentId)
        .order("sort_order", { ascending: true });

      if (sectionsError) {
        throw new ActionError(sectionsError.message, "DATABASE");
      }

      const { data: config, error: configError } = await supabase
        .from("app_config")
        .select("camp_name, legal_entity, logo_path, address_lines, contract_footer_text")
        .eq("id", "default")
        .single();

      if (configError || !config) {
        throw new ActionError("Failed to load contract settings", "DATABASE");
      }

      const template = {
        campName: config.camp_name,
        legalEntity: config.legal_entity,
        logoUrl: config.logo_path || null,
        addressLines: config.address_lines || [],
        footerText: config.contract_footer_text || null,
      };

      const mapped = (sections || []).map((s) => ({
        id: s.id,
        title: s.title,
        bodyHtml: s.body_html,
        sortOrder: s.sort_order,
      }));

      const html = renderContractHtml({
        template,
        documentName: doc.name,
        sections: mapped,
      });

      return { html };
    },
    { action: "getRenderedContract" },
  );
}
```

- [ ] **Step 6: Run the full test suite**

Run: `pnpm test`
Expected: All tests pass

- [ ] **Step 7: Commit**

```bash
git add src/app/(portal)/admin/documents/actions.ts
git commit -m "feat: add section CRUD and metadata server actions"
```

---

## Task 5: Create Document Detail Tabs Shell

**Files:**
- Create: `src/app/(portal)/admin/documents/[id]/document-detail-tabs.tsx`

- [ ] **Step 1: Create the tab shell component**

```typescript
// src/app/(portal)/admin/documents/[id]/document-detail-tabs.tsx
"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";
import type { ContractSection, DocumentRow, LetterheadConfig } from "@/types/documents";

import { DetailsTab } from "./details-tab";
import { EditorTab } from "./editor-tab";
import { SignaturesTab } from "./signatures-tab";

type Tab = "details" | "editor" | "signatures";

interface DocumentDetailTabsProps {
  readonly document: DocumentRow;
  readonly sections: ContractSection[];
  readonly template: LetterheadConfig;
  readonly signedCount: number;
  readonly totalMembers: number;
  readonly signatures: SignatureForTab[];
  readonly pendingMembers: PendingMember[];
  readonly actions: DocumentDetailActions;
}

export interface SignatureForTab {
  readonly id: string;
  readonly memberName: string;
  readonly memberEmail: string;
  readonly signedAt: string;
  readonly signedPdfPath: string | null;
  readonly signatureImagePath: string | null;
  readonly legalName: string | null;
}

export interface PendingMember {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

export interface DocumentDetailActions {
  readonly updateMetadata: (data: {
    name: string;
    description: string | null;
    document_type: "required" | "resource" | "bike_waiver";
    deadline: string | null;
    is_active: boolean;
  }) => Promise<import("@/lib/errors/result").Result<void>>;
  readonly saveSections: (
    sections: { id?: string; title: string; bodyHtml: string; sortOrder: number }[],
  ) => Promise<import("@/lib/errors/result").Result<void>>;
  readonly getRenderedContract: () => Promise<import("@/lib/errors/result").Result<{ html: string }>>;
  readonly deleteDocument: () => Promise<import("@/lib/errors/result").Result<void>>;
  readonly deleteSignature: (id: string) => Promise<import("@/lib/errors/result").Result<void>>;
  readonly getSignatureDownloadUrl?: (
    signatureId: string,
  ) => Promise<import("@/lib/errors/result").Result<{ url: string; fileName: string }>>;
}

export function DocumentDetailTabs({
  document,
  sections,
  template,
  signedCount,
  totalMembers,
  signatures,
  pendingMembers,
  actions,
}: DocumentDetailTabsProps) {
  const [activeTab, setActiveTab] = useState<Tab>("details");
  const hasEditor = document.html_content != null || sections.length > 0;

  return (
    <div>
      <div role="tablist" className="tabs tabs-bordered tabs-sm sm:tabs-md">
        <button
          type="button"
          role="tab"
          className={cn("tab", activeTab === "details" && "tab-active")}
          onClick={() => setActiveTab("details")}
        >
          Details
        </button>
        {hasEditor && (
          <button
            type="button"
            role="tab"
            className={cn("tab", activeTab === "editor" && "tab-active")}
            onClick={() => setActiveTab("editor")}
          >
            Contract Editor
          </button>
        )}
        <button
          type="button"
          role="tab"
          className={cn("tab", activeTab === "signatures" && "tab-active")}
          onClick={() => setActiveTab("signatures")}
        >
          Signatures
          {document.document_type === "required" && (
            <span className="badge badge-sm ml-2">
              {signedCount}/{totalMembers}
            </span>
          )}
        </button>
      </div>

      <div className="mt-4">
        {activeTab === "details" && (
          <DetailsTab document={document} actions={actions} />
        )}
        {activeTab === "editor" && hasEditor && (
          <EditorTab
            documentId={document.id}
            documentName={document.name}
            initialSections={sections}
            template={template}
            actions={actions}
          />
        )}
        {activeTab === "signatures" && (
          <SignaturesTab
            documentName={document.name}
            signedCount={signedCount}
            totalMembers={totalMembers}
            signatures={signatures}
            pendingMembers={pendingMembers}
            actions={actions}
          />
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verify compilation**

Run: `npx tsc --noEmit src/app/(portal)/admin/documents/[id]/document-detail-tabs.tsx`
Expected: Errors about missing `details-tab`, `editor-tab`, `signatures-tab` — expected, they're built in Tasks 6-8.

- [ ] **Step 3: Commit**

```bash
git add src/app/(portal)/admin/documents/[id]/document-detail-tabs.tsx
git commit -m "feat: add DocumentDetailTabs shell with 3-tab layout"
```

---

## Task 6: Create Details Tab

**Files:**
- Create: `src/app/(portal)/admin/documents/[id]/details-tab.tsx`

- [ ] **Step 1: Create the details tab component**

```typescript
// src/app/(portal)/admin/documents/[id]/details-tab.tsx
"use client";

import { useState } from "react";

import { logError } from "@/lib/errors/logger";
import type { DocumentRow } from "@/types/documents";

import type { DocumentDetailActions } from "./document-detail-tabs";

interface DetailsTabProps {
  readonly document: DocumentRow;
  readonly actions: Pick<DocumentDetailActions, "updateMetadata" | "deleteDocument">;
}

export function DetailsTab({ document, actions }: DetailsTabProps) {
  const [name, setName] = useState(document.name);
  const [description, setDescription] = useState(document.description ?? "");
  const [documentType, setDocumentType] = useState(document.document_type);
  const [deadline, setDeadline] = useState(document.deadline ?? "");
  const [isActive, setIsActive] = useState(document.is_active ?? true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSuccess(false);

    try {
      const result = await actions.updateMetadata({
        name: name.trim(),
        description: description.trim() || null,
        document_type: documentType as "required" | "resource" | "bike_waiver",
        deadline: deadline || null,
        is_active: isActive,
      });

      if (result.success) {
        setSuccess(true);
        setTimeout(() => setSuccess(false), 3000);
      } else {
        setError(result.error);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to save";
      setError(message);
      logError(e, { action: "DetailsTab.save" });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!confirm("Delete this document and all its signatures? This cannot be undone.")) return;
    setDeleting(true);
    setError(null);

    try {
      const result = await actions.deleteDocument();
      if (!result.success) {
        setError(result.error);
        setDeleting(false);
      }
      // On success, the page will redirect (server action handles invalidation)
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to delete";
      setError(message);
      logError(e, { action: "DetailsTab.delete" });
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          {error && (
            <div role="alert" className="alert alert-error mb-4 text-sm">
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div role="alert" className="alert alert-success mb-4 text-sm">
              <span>Changes saved!</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <fieldset className="fieldset">
              <label htmlFor="doc-name" className="fieldset-legend">
                Document Name
              </label>
              <input
                id="doc-name"
                type="text"
                className="input input-bordered w-full"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="doc-type" className="fieldset-legend">
                Document Type
              </label>
              <select
                id="doc-type"
                className="select select-bordered w-full"
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value)}
              >
                <option value="required">Required (Signature)</option>
                <option value="resource">Resource</option>
                <option value="bike_waiver">Bike Waiver</option>
              </select>
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="doc-deadline" className="fieldset-legend">
                Deadline
              </label>
              <input
                id="doc-deadline"
                type="date"
                className="input input-bordered w-full"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </fieldset>

            <fieldset className="fieldset">
              <span className="fieldset-legend">Status</span>
              <label className="flex cursor-pointer items-center gap-3 py-2">
                <input
                  type="checkbox"
                  className="toggle toggle-primary"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                <span className="text-sm">{isActive ? "Active" : "Inactive"}</span>
              </label>
            </fieldset>
          </div>

          <fieldset className="fieldset mt-4">
            <label htmlFor="doc-desc" className="fieldset-legend">
              Description
            </label>
            <textarea
              id="doc-desc"
              className="textarea textarea-bordered w-full"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description shown to members..."
            />
          </fieldset>

          <div className="mt-2 text-base-content/40 text-xs">
            Year: {document.year} · Created: {document.created_at ? new Date(document.created_at).toLocaleDateString() : "—"}
          </div>

          <div className="mt-4 flex gap-2 border-base-300 border-t pt-4">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSave}
              disabled={!name.trim() || saving}
            >
              {saving ? (
                <>
                  <span className="loading loading-spinner loading-sm" />
                  Saving...
                </>
              ) : (
                "Save Changes"
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Danger zone */}
      <div className="card border border-error/30 bg-base-100 shadow">
        <div className="card-body flex-row items-center justify-between">
          <div>
            <h4 className="font-semibold text-error text-sm">Danger Zone</h4>
            <p className="text-base-content/60 text-xs">Permanently delete this document and all signatures</p>
          </div>
          <button
            type="button"
            className="btn btn-error btn-sm"
            onClick={handleDelete}
            disabled={deleting}
          >
            {deleting ? (
              <>
                <span className="loading loading-spinner loading-xs" />
                Deleting...
              </>
            ) : (
              "Delete Document"
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Verify compilation**

Run: `npx tsc --noEmit src/app/(portal)/admin/documents/[id]/details-tab.tsx`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add src/app/(portal)/admin/documents/[id]/details-tab.tsx
git commit -m "feat: add DetailsTab with full metadata editing and danger zone"
```

---

## Task 7: Create Editor Tab

**Files:**
- Create: `src/app/(portal)/admin/documents/[id]/editor-tab.tsx`

This is the section-based contract editor with add, edit, reorder, delete, preview, and save.

- [ ] **Step 1: Create the editor tab component**

```typescript
// src/app/(portal)/admin/documents/[id]/editor-tab.tsx
"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ArrowDown, ArrowUp, Eye, Plus, Trash2 } from "lucide-react";

import { ContractEditor } from "@/components/contracts/contract-editor";
import { renderContractHtml } from "@/lib/documents/contract-template";
import { logError } from "@/lib/errors/logger";
import type { ContractSection, LetterheadConfig } from "@/types/documents";

import type { DocumentDetailActions } from "./document-detail-tabs";

interface EditorTabProps {
  readonly documentId: string;
  readonly documentName: string;
  readonly initialSections: ContractSection[];
  readonly template: LetterheadConfig;
  readonly actions: Pick<DocumentDetailActions, "saveSections" | "getRenderedContract">;
}

interface EditableSection {
  readonly clientId: string;
  readonly serverId: string | null;
  title: string;
  bodyHtml: string;
  sortOrder: number;
  collapsed: boolean;
}

let nextClientId = 1;
function makeClientId(): string {
  return `client-${nextClientId++}`;
}

function toEditable(section: ContractSection): EditableSection {
  return {
    clientId: makeClientId(),
    serverId: section.id,
    title: section.title,
    bodyHtml: section.bodyHtml,
    sortOrder: section.sortOrder,
    collapsed: false,
  };
}

export function EditorTab({ documentId, documentName, initialSections, template, actions }: EditorTabProps) {
  const [sections, setSections] = useState<EditableSection[]>(() =>
    initialSections.map(toEditable),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const previewDialogRef = useRef<HTMLDialogElement>(null);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Navigation guard for unsaved changes
  useEffect(() => {
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      if (dirty) {
        e.preventDefault();
      }
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    return () => {
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    };
  }, []);

  const markDirty = useCallback(() => setDirty(true), []);

  function updateSection(clientId: string, updates: Partial<Pick<EditableSection, "title" | "bodyHtml" | "collapsed">>) {
    setSections((prev) =>
      prev.map((s) => (s.clientId === clientId ? { ...s, ...updates } : s)),
    );
    if (updates.title !== undefined || updates.bodyHtml !== undefined) {
      markDirty();
    }
  }

  function addSection() {
    setSections((prev) => [
      ...prev,
      {
        clientId: makeClientId(),
        serverId: null,
        title: "",
        bodyHtml: "",
        sortOrder: prev.length,
        collapsed: false,
      },
    ]);
    markDirty();
  }

  function removeSection(clientId: string) {
    if (!confirm("Delete this section? This cannot be undone after saving.")) return;
    setSections((prev) => {
      const filtered = prev.filter((s) => s.clientId !== clientId);
      return filtered.map((s, i) => ({ ...s, sortOrder: i }));
    });
    markDirty();
  }

  function moveSection(clientId: string, direction: "up" | "down") {
    setSections((prev) => {
      const idx = prev.findIndex((s) => s.clientId === clientId);
      if (idx === -1) return prev;
      const swapIdx = direction === "up" ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= prev.length) return prev;

      const next = [...prev];
      const temp = next[idx];
      next[idx] = next[swapIdx];
      next[swapIdx] = temp;
      return next.map((s, i) => ({ ...s, sortOrder: i }));
    });
    markDirty();
  }

  async function handleSave() {
    if (sections.length === 0) {
      setError("At least one section is required");
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(false);

    try {
      const payload = sections.map((s, i) => ({
        id: s.serverId ?? undefined,
        title: s.title.trim() || `Section ${i + 1}`,
        bodyHtml: s.bodyHtml,
        sortOrder: i,
      }));

      const result = await actions.saveSections(payload);

      if (result.success) {
        setDirty(false);
        setSuccess(true);
        if (successTimerRef.current) clearTimeout(successTimerRef.current);
        successTimerRef.current = setTimeout(() => setSuccess(false), 3000);
      } else {
        setError(result.error);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to save sections";
      setError(message);
      logError(e, { action: "EditorTab.save", extra: { documentId } });
    } finally {
      setSaving(false);
    }
  }

  function handleDiscard() {
    if (!confirm("Discard all unsaved changes?")) return;
    setSections(initialSections.map(toEditable));
    setDirty(false);
    setError(null);
  }

  function handlePreview() {
    const mapped: ContractSection[] = sections.map((s, i) => ({
      id: s.serverId ?? s.clientId,
      title: s.title.trim() || `Section ${i + 1}`,
      bodyHtml: s.bodyHtml,
      sortOrder: i,
    }));

    const html = renderContractHtml({
      template,
      documentName,
      sections: mapped,
    });

    setPreviewHtml(html);
    previewDialogRef.current?.showModal();
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex items-center justify-between">
        <p className="text-base-content/60 text-sm">
          Edit contract sections. Use arrows to reorder.
          {dirty && <span className="ml-2 font-medium text-warning">Unsaved changes</span>}
        </p>
        <button type="button" className="btn btn-outline btn-sm" onClick={handlePreview}>
          <Eye className="h-4 w-4" />
          Preview
        </button>
      </div>

      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div role="alert" className="alert alert-success text-sm">
          <span>All sections saved!</span>
        </div>
      )}

      {/* Section cards */}
      {sections.map((section, idx) => (
        <div key={section.clientId} className="card border border-base-300 bg-base-100 shadow-sm">
          {/* Section header */}
          <div
            className="flex cursor-pointer items-center justify-between border-base-300 border-b bg-base-200/50 px-4 py-2"
            onClick={() => updateSection(section.clientId, { collapsed: !section.collapsed })}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                updateSection(section.clientId, { collapsed: !section.collapsed });
              }
            }}
            role="button"
            tabIndex={0}
            aria-expanded={!section.collapsed}
          >
            <div className="flex items-center gap-3">
              <span className="text-base-content/30 text-sm">⠿</span>
              <span className="font-mono text-base-content/40 text-xs">SECTION {idx + 1}</span>
              <input
                type="text"
                className="input input-sm input-ghost w-64 font-semibold"
                value={section.title}
                onChange={(e) => updateSection(section.clientId, { title: e.target.value })}
                onClick={(e) => e.stopPropagation()}
                placeholder={`Section ${idx + 1} title`}
              />
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={(e) => { e.stopPropagation(); moveSection(section.clientId, "up"); }}
                disabled={idx === 0}
                aria-label="Move up"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={(e) => { e.stopPropagation(); moveSection(section.clientId, "down"); }}
                disabled={idx === sections.length - 1}
                aria-label="Move down"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-error btn-xs"
                onClick={(e) => { e.stopPropagation(); removeSection(section.clientId); }}
                aria-label="Delete section"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Section body (collapsible) */}
          {!section.collapsed && (
            <div className="p-4">
              <ContractEditor
                content={section.bodyHtml}
                onChange={(html) => updateSection(section.clientId, { bodyHtml: html })}
                placeholder="Write section content..."
              />
            </div>
          )}
        </div>
      ))}

      {/* Add section */}
      <button
        type="button"
        className="flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-base-300 p-4 text-base-content/50 transition-colors hover:border-primary hover:text-primary"
        onClick={addSection}
      >
        <Plus className="h-4 w-4" />
        Add Section
      </button>

      {/* Save bar */}
      <div className="flex gap-2 border-base-300 border-t pt-4">
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleSave}
          disabled={saving || sections.length === 0}
        >
          {saving ? (
            <>
              <span className="loading loading-spinner loading-sm" />
              Saving...
            </>
          ) : (
            "Save All Sections"
          )}
        </button>
        {dirty && (
          <button type="button" className="btn btn-ghost" onClick={handleDiscard}>
            Discard Changes
          </button>
        )}
      </div>

      {/* Preview dialog */}
      <dialog ref={previewDialogRef} className="modal modal-bottom sm:modal-middle">
        <div className="modal-box flex max-h-[90vh] max-w-4xl flex-col p-0">
          <div className="flex items-center justify-between border-base-300 border-b px-6 py-3">
            <h3 className="font-bold text-lg">Contract Preview</h3>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              onClick={() => previewDialogRef.current?.close()}
              aria-label="Close preview"
            >
              ✕
            </button>
          </div>
          <div className="flex-1 overflow-auto">
            {previewHtml && (
              <iframe
                title="Contract preview"
                srcDoc={previewHtml}
                className="h-full min-h-[60vh] w-full border-0 bg-white"
                sandbox=""
              />
            )}
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </div>
  );
}
```

- [ ] **Step 2: Verify compilation**

Run: `npx tsc --noEmit src/app/(portal)/admin/documents/[id]/editor-tab.tsx`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add src/app/(portal)/admin/documents/[id]/editor-tab.tsx
git commit -m "feat: add EditorTab with section cards, reorder, preview, and save"
```

---

## Task 8: Create Signatures Tab

**Files:**
- Create: `src/app/(portal)/admin/documents/[id]/signatures-tab.tsx`

- [ ] **Step 1: Create the signatures tab component**

```typescript
// src/app/(portal)/admin/documents/[id]/signatures-tab.tsx
"use client";

import { useState } from "react";

import { Download, Eye, Trash2 } from "lucide-react";

import type { DocumentDetailActions, PendingMember, SignatureForTab } from "./document-detail-tabs";

type Filter = "all" | "signed" | "pending";

interface SignaturesTabProps {
  readonly documentName: string;
  readonly signedCount: number;
  readonly totalMembers: number;
  readonly signatures: SignatureForTab[];
  readonly pendingMembers: PendingMember[];
  readonly actions: Pick<DocumentDetailActions, "deleteSignature" | "getSignatureDownloadUrl">;
}

export function SignaturesTab({
  documentName,
  signedCount,
  totalMembers,
  signatures,
  pendingMembers,
  actions,
}: SignaturesTabProps) {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [downloading, setDownloading] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const percent = totalMembers > 0 ? Math.round((signedCount / totalMembers) * 100) : 0;

  const filteredSignatures = signatures.filter((sig) => {
    if (filter === "pending") return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return sig.memberName.toLowerCase().includes(q) || sig.memberEmail.toLowerCase().includes(q);
  });

  const filteredPending = pendingMembers.filter((m) => {
    if (filter === "signed") return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q);
  });

  async function handleView(sig: SignatureForTab) {
    if (!sig.signedPdfPath && !sig.signatureImagePath) return;
    setViewing(sig.id);
    try {
      const result = await actions.getSignatureDownloadUrl?.(sig.id);
      if (!result?.success || !result.data) {
        alert("Failed to load file");
        return;
      }
      window.open(result.data.url, "_blank", "noopener,noreferrer");
    } catch {
      alert("Failed to load file");
    } finally {
      setViewing(null);
    }
  }

  async function handleDownload(sig: SignatureForTab) {
    if (!sig.signedPdfPath && !sig.signatureImagePath) return;
    setDownloading(sig.id);
    try {
      const result = await actions.getSignatureDownloadUrl?.(sig.id);
      if (!result?.success || !result.data) {
        alert("Failed to get download URL");
        return;
      }
      const response = await fetch(result.data.url);
      if (!response.ok) {
        alert("Failed to download file");
        return;
      }
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      try {
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = result.data.fileName;
        a.click();
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    } catch {
      alert("Failed to download file");
    } finally {
      setDownloading(null);
    }
  }

  async function handleDelete(sig: SignatureForTab) {
    if (!confirm(`Remove ${sig.memberName}'s signature on "${documentName}"? They will need to re-sign.`)) return;
    setDeleting(sig.id);
    try {
      const result = await actions.deleteSignature(sig.id);
      if (!result.success) {
        alert(result.error);
      }
    } catch {
      alert("Failed to delete signature");
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Progress */}
      <div className="card bg-base-100 shadow">
        <div className="card-body p-4">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">Signature Progress</span>
            <span className="text-base-content/60">
              {signedCount} of {totalMembers} ({percent}%)
            </span>
          </div>
          <progress className="progress progress-primary h-3 w-full" value={percent} max="100" />
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-4">
        <div role="tablist" className="tabs tabs-boxed tabs-sm">
          <button
            type="button"
            role="tab"
            className={`tab ${filter === "all" ? "tab-active" : ""}`}
            onClick={() => setFilter("all")}
          >
            All
          </button>
          <button
            type="button"
            role="tab"
            className={`tab ${filter === "signed" ? "tab-active" : ""}`}
            onClick={() => setFilter("signed")}
          >
            Signed ({signedCount})
          </button>
          <button
            type="button"
            role="tab"
            className={`tab ${filter === "pending" ? "tab-active" : ""}`}
            onClick={() => setFilter("pending")}
          >
            Pending ({totalMembers - signedCount})
          </button>
        </div>
        <fieldset className="fieldset flex-1">
          <input
            type="text"
            className="input input-bordered input-sm w-full max-w-xs"
            placeholder="Search by name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </fieldset>
      </div>

      {/* Signed table */}
      {filteredSignatures.length > 0 && (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Member</th>
                <th className="hidden sm:table-cell">Signed</th>
                <th className="hidden sm:table-cell">Legal Name</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredSignatures.map((sig) => (
                <tr key={sig.id}>
                  <td>
                    <div>
                      <p className="font-medium">{sig.memberName}</p>
                      <p className="text-base-content/60 text-xs">{sig.memberEmail}</p>
                      <p className="text-base-content/60 text-xs sm:hidden">
                        {new Date(sig.signedAt).toLocaleDateString()} · {sig.legalName || "—"}
                      </p>
                    </div>
                  </td>
                  <td className="hidden text-sm sm:table-cell">
                    {new Date(sig.signedAt).toLocaleDateString("en-US", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </td>
                  <td className="hidden text-sm sm:table-cell">{sig.legalName || "—"}</td>
                  <td>
                    <div className="flex gap-1">
                      {(sig.signedPdfPath || sig.signatureImagePath) && actions.getSignatureDownloadUrl && (
                        <>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-square"
                            onClick={() => handleView(sig)}
                            disabled={viewing === sig.id}
                            aria-label="View signed document"
                          >
                            {viewing === sig.id ? <span className="loading loading-spinner loading-xs" /> : <Eye className="h-4 w-4" />}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-square"
                            onClick={() => handleDownload(sig)}
                            disabled={downloading === sig.id}
                            aria-label="Download signed document"
                          >
                            {downloading === sig.id ? <span className="loading loading-spinner loading-xs" /> : <Download className="h-4 w-4" />}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-error btn-sm btn-square"
                        onClick={() => handleDelete(sig)}
                        disabled={deleting === sig.id}
                        aria-label="Delete signature"
                      >
                        {deleting === sig.id ? <span className="loading loading-spinner loading-xs" /> : <Trash2 className="h-4 w-4" />}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pending members */}
      {filteredPending.length > 0 && (
        <div>
          <h4 className="mb-2 font-medium text-base-content/60 text-sm">
            Pending ({filteredPending.length})
          </h4>
          <div className="grid gap-2">
            {filteredPending.map((member) => (
              <div key={member.id} className="flex items-center gap-3 rounded-lg border border-base-200 bg-base-100/50 px-4 py-2">
                <div className="h-2 w-2 rounded-full bg-warning" />
                <div>
                  <p className="text-sm">{member.name}</p>
                  <p className="text-base-content/40 text-xs">{member.email}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {filteredSignatures.length === 0 && filteredPending.length === 0 && (
        <div className="py-12 text-center text-base-content/60">
          {search ? "No members match your search." : "No signature data yet."}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Verify compilation**

Run: `npx tsc --noEmit src/app/(portal)/admin/documents/[id]/signatures-tab.tsx`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add src/app/(portal)/admin/documents/[id]/signatures-tab.tsx
git commit -m "feat: add SignaturesTab with progress bar, filter, and pending members"
```

---

## Task 9: Wire Up Document Detail Page

**Files:**
- Modify: `src/app/(portal)/admin/documents/[id]/page.tsx`

Replace the existing bare edit forms with the tabbed layout, fetching sections, template config, and signatures.

- [ ] **Step 1: Rewrite the page component**

Replace the entire contents of `src/app/(portal)/admin/documents/[id]/page.tsx` with:

```typescript
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ArrowLeft } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { createServiceClient } from "@/lib/supabase/server";

import {
  deleteDocument,
  deleteSignature,
  getDocumentById,
  getDocumentSections,
  getRenderedContract,
  getSignatureDownloadUrl,
  saveDocumentSections,
  updateDocumentMetadata,
} from "../actions";
import { DocumentDetailTabs } from "./document-detail-tabs";
import type { DocumentDetailActions, PendingMember, SignatureForTab } from "./document-detail-tabs";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function DocumentDetailPage({ params }: PageProps) {
  const { id } = await params;
  const result = await getDocumentById(id);

  if (!result.success) {
    notFound();
  }

  const document = result.data.document;
  if (!document || !document.id || !document.name) {
    notFound();
  }

  const supabase = createServiceClient();

  // Fetch sections, signatures, and pending members in parallel
  const [sectionsResult, signaturesData, membersData, configData] = await Promise.all([
    getDocumentSections(id),
    supabase
      .from("document_signatures")
      .select("id, signed_at, signed_pdf_path, signature_image_path, legal_name, profiles!user_id(name, email)")
      .eq("document_id", id)
      .order("signed_at", { ascending: false }),
    supabase
      .from("profiles")
      .select("id, name, email")
      .eq("status", "active")
      .order("name", { ascending: true }),
    supabase
      .from("app_config")
      .select("camp_name, legal_entity, logo_path, address_lines, contract_footer_text")
      .eq("id", "default")
      .single(),
  ]);

  const sections = sectionsResult.success ? sectionsResult.data : [];

  const signatures: SignatureForTab[] = (signaturesData.data || []).map((sig) => ({
    id: sig.id,
    memberName: (sig.profiles as { name: string | null } | null)?.name || "Unknown",
    memberEmail: (sig.profiles as { email: string | null } | null)?.email || "",
    signedAt: sig.signed_at ?? "",
    signedPdfPath: sig.signed_pdf_path,
    signatureImagePath: sig.signature_image_path,
    legalName: sig.legal_name,
  }));

  const signedUserIds = new Set(
    (signaturesData.data || []).map((sig) => {
      // user_id is on the row but not in our select — get it from the FK
      // Actually we need user_id. Let me fix the query.
      return "";
    }),
  );

  // We need user_id in the signatures query — let me add it
  const { data: sigUserIds } = await supabase
    .from("document_signatures")
    .select("user_id")
    .eq("document_id", id);

  const signedIds = new Set((sigUserIds || []).map((s) => s.user_id));

  const pendingMembers: PendingMember[] = (membersData.data || [])
    .filter((m) => !signedIds.has(m.id))
    .map((m) => ({
      id: m.id,
      name: m.name || m.email || "Unknown",
      email: m.email || "",
    }));

  const totalMembers = membersData.data?.length || 0;
  const signedCount = signatures.length;

  const template = {
    campName: configData.data?.camp_name || "Waffles & House",
    legalEntity: configData.data?.legal_entity || "Waffles & House LLC",
    logoUrl: configData.data?.logo_path || null,
    addressLines: configData.data?.address_lines || [],
    footerText: configData.data?.contract_footer_text || null,
  };

  const actions: DocumentDetailActions = {
    updateMetadata: updateDocumentMetadata.bind(null, id),
    saveSections: saveDocumentSections.bind(null, id),
    getRenderedContract: getRenderedContract.bind(null, id),
    deleteDocument: async () => {
      "use server";
      const result = await deleteDocument(id);
      if (result.success) {
        redirect("/admin/documents");
      }
      return result;
    },
    deleteSignature,
    getSignatureDownloadUrl,
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/admin/documents" className="btn btn-ghost btn-sm">
          <ArrowLeft className="h-4 w-4" />
          Back to Documents
        </Link>
      </div>

      <PageHeader
        title={document.name}
        subtitle={`${document.document_type === "required" ? "Required" : document.document_type} · ${document.is_active ? "Active" : "Inactive"} · ${document.year}`}
      />

      <DocumentDetailTabs
        document={document}
        sections={sections}
        template={template}
        signedCount={signedCount}
        totalMembers={totalMembers}
        signatures={signatures}
        pendingMembers={pendingMembers}
        actions={actions}
      />
    </div>
  );
}
```

- [ ] **Step 2: Delete the old `contract-client-editor.tsx`**

The `ContractClientEditorForm` is replaced by the EditorTab. Check for remaining imports first:

```bash
grep -r "contract-client-editor\|ContractClientEditorForm" src/ --include="*.ts" --include="*.tsx" -l
```

If only `[id]/page.tsx` references it (which we just rewrote), delete it:

```bash
rm src/app/(portal)/admin/documents/[id]/contract-client-editor.tsx
```

- [ ] **Step 3: Run the full test suite**

Run: `pnpm test`
Expected: All tests pass

- [ ] **Step 4: Run the build**

Run: `pnpm run build`
Expected: Build succeeds

- [ ] **Step 5: Commit**

```bash
git add src/app/(portal)/admin/documents/[id]/
git commit -m "feat: wire document detail page with 3-tab layout"
```

---

## Task 10: Create Contract Settings Page

**Files:**
- Create: `src/app/(portal)/admin/settings/contracts/actions.ts`
- Create: `src/app/(portal)/admin/settings/contracts/page.tsx`
- Modify: `src/app/(portal)/admin/settings/page.tsx`

- [ ] **Step 1: Create settings server actions**

```typescript
// src/app/(portal)/admin/settings/contracts/actions.ts
"use server";

import { z } from "zod";

import { invalidate } from "@/lib/cache";
import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { requireAdminProfile } from "@/lib/queries/profiles";
import { createServiceClient } from "@/lib/supabase/server";
import type { LetterheadConfig } from "@/types/documents";

const updateSettingsSchema = z.object({
  campName: z.string().trim().min(1, "Camp name is required"),
  legalEntity: z.string().trim().min(1, "Legal entity is required"),
  addressLines: z.array(z.string()),
  footerText: z.string().nullable(),
  logoPath: z.string().nullable().optional(),
});

async function requireSuperAdminSupabase() {
  const user = await requireAuth();
  const supabase = createServiceClient();
  const profile = await requireAdminProfile(supabase, user.id);
  if (profile.role !== "super_admin") {
    throw new ActionError("Super admin access required", "FORBIDDEN");
  }
  return supabase;
}

export async function getContractSettings(): Promise<Result<LetterheadConfig>> {
  return withErrorHandling(
    async () => {
      const supabase = await requireSuperAdminSupabase();

      const { data, error } = await supabase
        .from("app_config")
        .select("camp_name, legal_entity, logo_path, address_lines, contract_footer_text")
        .eq("id", "default")
        .single();

      if (error || !data) {
        throw new ActionError("Failed to load contract settings", "DATABASE");
      }

      return {
        campName: data.camp_name,
        legalEntity: data.legal_entity,
        logoUrl: data.logo_path || null,
        addressLines: data.address_lines || [],
        footerText: data.contract_footer_text || null,
      };
    },
    { action: "getContractSettings" },
  );
}

export async function updateContractSettings(
  data: z.input<typeof updateSettingsSchema>,
): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const supabase = await requireSuperAdminSupabase();
      const parsed = updateSettingsSchema.parse(data);

      const { error } = await supabase
        .from("app_config")
        .update({
          camp_name: parsed.campName,
          legal_entity: parsed.legalEntity,
          address_lines: parsed.addressLines.filter((l) => l.trim()),
          contract_footer_text: parsed.footerText,
          logo_path: parsed.logoPath ?? null,
        })
        .eq("id", "default");

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.adminDocuments();
    },
    { action: "updateContractSettings" },
  );
}
```

- [ ] **Step 2: Create settings page**

```typescript
// src/app/(portal)/admin/settings/contracts/page.tsx
import { redirect } from "next/navigation";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/page-header";
import { getAdminRolesFromProfile, isSuperAdmin } from "@/lib/auth/abilities";
import { createClient } from "@/lib/supabase/server";

import { getContractSettings } from "./actions";
import { ContractSettingsForm } from "./contract-settings-form";

export default async function ContractSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, admin_roles, is_developer")
    .eq("id", user.id)
    .single();

  if (!profile || !isSuperAdmin(getAdminRolesFromProfile(profile), profile.is_developer === true)) {
    redirect("/admin/settings");
  }

  const result = await getContractSettings();
  const settings = result.success ? result.data : {
    campName: "Waffles & House",
    legalEntity: "Waffles & House LLC",
    logoUrl: null,
    addressLines: [],
    footerText: null,
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/admin/settings" className="btn btn-ghost btn-sm">
          <ArrowLeft className="h-4 w-4" />
          Back to Settings
        </Link>
      </div>

      <PageHeader
        title="Contract Letterhead"
        subtitle="Configure the branding that appears on all contracts and waivers"
      />

      <ContractSettingsForm initialSettings={settings} />
    </div>
  );
}
```

- [ ] **Step 3: Create the settings form component**

```typescript
// src/app/(portal)/admin/settings/contracts/contract-settings-form.tsx
"use client";

import { useMemo, useRef, useState } from "react";

import { Plus, Trash2 } from "lucide-react";

import { renderContractHtml } from "@/lib/documents/contract-template";
import { logError } from "@/lib/errors/logger";
import type { LetterheadConfig } from "@/types/documents";

import { updateContractSettings } from "./actions";

interface ContractSettingsFormProps {
  readonly initialSettings: LetterheadConfig;
}

export function ContractSettingsForm({ initialSettings }: ContractSettingsFormProps) {
  const [campName, setCampName] = useState(initialSettings.campName);
  const [legalEntity, setLegalEntity] = useState(initialSettings.legalEntity);
  const [addressLines, setAddressLines] = useState<string[]>(
    initialSettings.addressLines.length > 0 ? initialSettings.addressLines : [""],
  );
  const [footerText, setFooterText] = useState(initialSettings.footerText ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const previewHtml = useMemo(() => {
    return renderContractHtml({
      template: {
        campName,
        legalEntity,
        logoUrl: null,
        addressLines: addressLines.filter((l) => l.trim()),
        footerText: footerText.trim() || null,
      },
      documentName: "Sample Contract Title",
      sections: [
        { id: "preview-1", title: "Section Title", bodyHtml: "<p>Section content would appear here...</p>", sortOrder: 0 },
      ],
    });
  }, [campName, legalEntity, addressLines, footerText]);

  function addAddressLine() {
    setAddressLines((prev) => [...prev, ""]);
  }

  function removeAddressLine(index: number) {
    setAddressLines((prev) => prev.filter((_, i) => i !== index));
  }

  function updateAddressLine(index: number, value: string) {
    setAddressLines((prev) => prev.map((line, i) => (i === index ? value : line)));
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSuccess(false);

    try {
      const result = await updateContractSettings({
        campName: campName.trim(),
        legalEntity: legalEntity.trim(),
        addressLines: addressLines.filter((l) => l.trim()),
        footerText: footerText.trim() || null,
      });

      if (result.success) {
        setSuccess(true);
        if (successTimerRef.current) clearTimeout(successTimerRef.current);
        successTimerRef.current = setTimeout(() => setSuccess(false), 3000);
      } else {
        setError(result.error);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to save settings";
      setError(message);
      logError(e, { action: "ContractSettingsForm.save" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Form */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          {error && (
            <div role="alert" className="alert alert-error mb-4 text-sm">
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div role="alert" className="alert alert-success mb-4 text-sm">
              <span>Settings saved!</span>
            </div>
          )}

          <fieldset className="fieldset">
            <label htmlFor="camp-name" className="fieldset-legend">Camp Name</label>
            <input
              id="camp-name"
              type="text"
              className="input input-bordered w-full"
              value={campName}
              onChange={(e) => setCampName(e.target.value)}
              required
            />
          </fieldset>

          <fieldset className="fieldset mt-4">
            <label htmlFor="legal-entity" className="fieldset-legend">Legal Entity</label>
            <input
              id="legal-entity"
              type="text"
              className="input input-bordered w-full"
              value={legalEntity}
              onChange={(e) => setLegalEntity(e.target.value)}
              required
            />
          </fieldset>

          <fieldset className="fieldset mt-4">
            <span className="fieldset-legend">Address</span>
            <div className="space-y-2">
              {addressLines.map((line, i) => (
                <div key={i} className="flex gap-2">
                  <input
                    type="text"
                    className="input input-bordered flex-1"
                    value={line}
                    onChange={(e) => updateAddressLine(i, e.target.value)}
                    placeholder={`Line ${i + 1}`}
                  />
                  {addressLines.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm btn-square"
                      onClick={() => removeAddressLine(i)}
                      aria-label="Remove line"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
              <button type="button" className="btn btn-ghost btn-sm" onClick={addAddressLine}>
                <Plus className="h-4 w-4" />
                Add Line
              </button>
            </div>
          </fieldset>

          <fieldset className="fieldset mt-4">
            <label htmlFor="footer-text" className="fieldset-legend">Footer Text</label>
            <textarea
              id="footer-text"
              className="textarea textarea-bordered w-full"
              rows={2}
              value={footerText}
              onChange={(e) => setFooterText(e.target.value)}
              placeholder="Questions? Email camp@wafflecamp.com"
            />
          </fieldset>

          <div className="mt-6 flex gap-2 border-base-300 border-t pt-4">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSave}
              disabled={!campName.trim() || !legalEntity.trim() || saving}
            >
              {saving ? (
                <>
                  <span className="loading loading-spinner loading-sm" />
                  Saving...
                </>
              ) : (
                "Save Changes"
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Live preview */}
      <div className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b p-4">
          <h3 className="font-semibold text-sm">Live Preview</h3>
        </div>
        <div className="p-0">
          <iframe
            title="Letterhead preview"
            srcDoc={previewHtml}
            className="h-[60vh] min-h-[400px] w-full border-0 bg-white"
            sandbox=""
          />
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Add Contracts card to settings page**

In `src/app/(portal)/admin/settings/page.tsx`, add after the Cron & Reminders card (around line 101):

```typescript
import { FileText } from "lucide-react";
```

Add to the imports at the top, then add this card in the grid:

```tsx
{/* Contract Letterhead */}
<div className="card bg-base-100 shadow">
  <div className="card-body">
    <h2 className="card-title flex items-center gap-2">
      <FileText className="h-5 w-5" />
      Contract Letterhead
    </h2>
    <p className="text-base-content/60 text-sm">Branding for contracts and waivers</p>
    <p className="mb-4 text-base-content/60 text-sm">
      Configure camp name, legal entity, address, and footer shown on all contracts.
    </p>
    <Link href="/admin/settings/contracts" className="text-primary text-sm hover:underline">
      Configure Letterhead &rarr;
    </Link>
  </div>
</div>
```

- [ ] **Step 5: Run the build**

Run: `pnpm run build`
Expected: Build succeeds

- [ ] **Step 6: Commit**

```bash
git add src/app/(portal)/admin/settings/contracts/ src/app/(portal)/admin/settings/page.tsx
git commit -m "feat: add contract letterhead settings page"
```

---

## Task 11: Update Seed Scripts

**Files:**
- Modify: `supabase/seeds/html_contracts.sql`
- Modify: `scripts/generate-html-contracts-seed.ts`

The seed scripts should create `contract_sections` rows instead of raw `html_content`. The migration already handled existing data, but the seed needs to work on fresh `db reset`.

- [ ] **Step 1: Update the seed generator script**

Read the current `scripts/generate-html-contracts-seed.ts` and `data/waivers/*.html` files to understand the structure. The script reads HTML files and generates SQL. Update it to:

1. Parse the HTML content into sections by splitting on `<h2>` tags
2. Generate `INSERT INTO contract_sections` statements instead of putting HTML in `html_content`
3. Still create the `documents` row but with `html_content = NULL`

The implementer should read the full current script and the HTML source files before making changes, then adapt the generation to output section-based SQL.

- [ ] **Step 2: Run the seed generator**

Run: `pnpm exec tsx scripts/generate-html-contracts-seed.ts`
Expected: `supabase/seeds/html_contracts.sql` is updated with `contract_sections` inserts.

- [ ] **Step 3: Reset the database to test**

Run: `supabase db reset`
Expected: Seeds apply successfully, contracts have sections.

- [ ] **Step 4: Verify sections exist**

Run: `psql postgresql://postgres:postgres@localhost:54322/postgres -c "SELECT d.name, cs.title, cs.sort_order FROM contract_sections cs JOIN documents d ON d.id = cs.document_id ORDER BY d.name, cs.sort_order;"`
Expected: Multiple sections per contract, ordered correctly.

- [ ] **Step 5: Commit**

```bash
git add supabase/seeds/html_contracts.sql scripts/generate-html-contracts-seed.ts
git commit -m "feat: update seed scripts to generate contract sections"
```

---

## Task 12: Final Verification

- [ ] **Step 1: Run the full test suite**

Run: `pnpm test`
Expected: All tests pass

- [ ] **Step 2: Run the build**

Run: `pnpm run build`
Expected: Build succeeds

- [ ] **Step 3: Run Biome lint on changed files**

Run: `npx biome check src/types/documents.ts src/lib/documents/contract-template.ts src/app/(portal)/admin/documents/ src/app/(portal)/admin/settings/contracts/ src/app/(portal)/admin/settings/page.tsx`
Expected: No errors

- [ ] **Step 4: Manual smoke test**

Run: `supabase db reset && pnpm dev`
Visit: `http://localhost:3000/admin/documents`

Check:
1. Click a contract → 3 tabs appear (Details, Contract Editor, Signatures)
2. Details tab: edit name, type, deadline, active toggle, save
3. Editor tab: sections visible, add/remove/reorder, preview shows letterhead
4. Signatures tab: progress bar, filter by signed/pending
5. Settings → Contract Letterhead: edit camp name, see live preview
6. Member signing flow still works with rendered template

- [ ] **Step 5: Commit any remaining fixes**

```bash
git add -A
git commit -m "chore: final cleanup for Phase 2 contract system"
```
