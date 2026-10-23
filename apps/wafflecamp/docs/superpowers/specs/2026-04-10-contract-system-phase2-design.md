# Contract System Phase 2: Admin UX — Design Spec

**Goal:** Transform the contract editing experience from freeform HTML to a structured, section-based system with consistent camp branding, a 3-tab document detail page, and a settings page for letterhead configuration.

**Architecture:** Named content sections are stored in a `contract_sections` table. A pure `renderContractHtml()` function combines letterhead config (from `app_config`) with ordered sections to produce the final HTML. The document detail page uses a 3-tab layout (Details, Editor, Signatures) following the existing `AccountsTabs` pattern. The signing flow and PDF generation receive rendered HTML and require no changes.

**Tech Stack:** TypeScript, React, TipTap, Supabase, DaisyUI, Zod, Vitest

---

## 1. Data Model

### 1.1 New table: `contract_sections`

```sql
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

CREATE TRIGGER contract_sections_updated_at
  BEFORE UPDATE ON contract_sections
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at();
```

RLS: Admins can CRUD (select, insert, update, delete). Members do not need direct access — the signing flow renders contracts server-side using a service client, so no member-facing RLS policy is required.

### 1.2 New columns on `app_config`

```sql
ALTER TABLE app_config ADD COLUMN camp_name TEXT NOT NULL DEFAULT 'Waffles & House';
ALTER TABLE app_config ADD COLUMN legal_entity TEXT NOT NULL DEFAULT 'Waffles & House LLC';
ALTER TABLE app_config ADD COLUMN logo_path TEXT;
ALTER TABLE app_config ADD COLUMN address_lines TEXT[] DEFAULT '{}';
ALTER TABLE app_config ADD COLUMN contract_footer_text TEXT;
```

Existing RLS on `app_config` handles access: all authenticated can read, super_admin can update.

### 1.3 TypeScript types

```typescript
// Added to src/types/documents.ts
export type ContractSectionRow = Tables<"contract_sections">;

export interface ContractSection {
  readonly id: string;
  readonly title: string;
  readonly bodyHtml: string;
  readonly sortOrder: number;
}

export interface LetterheadConfig {
  readonly campName: string;
  readonly legalEntity: string;
  readonly logoUrl: string | null;
  readonly addressLines: string[];
  readonly footerText: string | null;
}
```

---

## 2. Template Rendering

### 2.1 `renderContractHtml(input)` — Pure function

**File:** `src/lib/documents/contract-template.ts`

```typescript
interface RenderContractInput {
  template: LetterheadConfig;
  documentName: string;
  sections: ContractSection[];
}

function renderContractHtml(input: RenderContractInput): string
```

**Produces:**

```
┌──────────────────────────────────┐
│ [Logo]  Camp Name                │  Letterhead
│ Legal Entity                     │
│ Address lines                    │
├──────────────────────────────────┤
│ Document Title (h1)              │
├──────────────────────────────────┤
│ § Section 1 Title (h2)          │  Sections
│ Section 1 body (sanitized HTML) │  (ordered by sort_order)
│                                  │
│ § Section 2 Title (h2)          │
│ Section 2 body                   │
├──────────────────────────────────┤
│ Signature: _______________       │  Signature placeholder
│ Legal Name: ______________       │  (class="signature-section",
│ Date: ____________________       │   stripped by stripSignatureSectionHtml)
├──────────────────────────────────┤
│ Footer text                      │
└──────────────────────────────────┘
```

**Design rules:**
- CSS is inline — must look good in iframe preview and convert cleanly to plain text for PDF.
- Section `bodyHtml` is sanitized with `sanitizeContractHtml()` before rendering. Template chrome (letterhead, headings, signature block) is trusted code.
- Signature placeholder uses the `signature-section` CSS class so `stripSignatureSectionHtml()` removes it before PDF text extraction (existing behavior).
- The function is pure — no DB calls, no side effects.

### 2.2 Integration with existing signing flow

For documents with `contract_sections`:
1. Server fetches sections + `app_config` letterhead
2. Calls `renderContractHtml()` to produce full HTML
3. Passes the result as `htmlContent` in the `DocumentContent.html` variant
4. `SignDialog` renders it as before — no changes
5. `buildSignedPdf` receives rendered HTML — no changes

`classifyContent()` is updated: if sections are present, returns `kind: "html"` with the rendered HTML. If no sections exist, falls back to existing `html_content` check.

---

## 3. Document Detail Page — 3-Tab Layout

### 3.1 Tab structure

Following the `AccountsTabs` pattern: `tabs-bordered`, client-side `useState<Tab>`, tab content components.

```
Tab type: "details" | "editor" | "signatures"
```

Signatures tab shows a badge with `signedCount/totalMembers`.

### 3.2 Details Tab

Full metadata editing for the document:

| Field | Input | Notes |
|-------|-------|-------|
| Document Name | text input | Required |
| Description | textarea | Optional |
| Document Type | select | `"required" \| "resource" \| "bike_waiver"` |
| Deadline | date input | Optional, shown for all types |
| Active | toggle/checkbox | Controls `is_active` |
| Year | read-only text | Display only |
| Created | read-only text | Display only |

Save button submits all fields via a single server action.

**Danger zone** at the bottom: "Delete Document" button with confirmation dialog. Warns about signature count if any exist.

### 3.3 Editor Tab

Section-based contract editor. Each section is a card with:

- **Drag handle** (⠿ icon) — visual indicator for future drag support; current implementation uses up/down arrow buttons
- **Section number label** — "SECTION 1", "SECTION 2", etc.
- **Editable title** — inline text input
- **Up/down arrow buttons** — reorder sections
- **Delete button** — with confirmation, removes section
- **TipTap editor** — same toolbar as current (H1-3, bold, italic, bullet/ordered lists, undo/redo)
- **Collapsible** — click section header to expand/collapse the editor body

Below the sections:
- **"+ Add Section" button** — dashed outline, appends a new empty section
- **Preview button** — opens a dialog showing the rendered contract (calls `renderContractHtml()`)
- **"Save All Sections" button** — saves all section titles, content, and order in one server action
- **"Discard Changes" button** — reverts to last saved state
- **Dirty state tracking** — unsaved changes indicator, navigation guard via `beforeunload`

For non-HTML documents (file uploads, external URLs), the Editor tab shows the current file preview with a "Replace File" upload widget, or the external URL with an edit input.

### 3.4 Signatures Tab

Shows signature completion for this specific document:

- **Progress bar** — `signedCount / totalMembers` with percentage
- **Filter** — All / Signed / Pending toggle
- **Search** — filter by member name or email
- **Signed members table** — reuses `SignaturesTable` column structure (Member, Signed date, Legal Name, Actions: view/download/delete)
- **Pending members list** — members with active status who haven't signed (from `profiles` left-joined with `document_signatures`)
- **Responsive** — same hidden column pattern as main signatures page

Data is fetched on the server and passed to the client tab component. No new server actions needed — uses existing `deleteSignature` and `getSignatureDownloadUrl`.

---

## 4. Contract Settings Page

**Route:** `/admin/settings/contracts`

### 4.1 Fields

| Field | Type | Default | Storage |
|-------|------|---------|---------|
| Camp Name | text | "Waffles & House" | `app_config.camp_name` |
| Legal Entity | text | "Waffles & House LLC" | `app_config.legal_entity` |
| Address Lines | dynamic text list | [] | `app_config.address_lines` (TEXT[]) |
| Footer Text | textarea | null | `app_config.contract_footer_text` |
| Logo | file upload | null | `app_config.logo_path` (Supabase storage) |

### 4.2 Live preview

Below the form, a preview panel shows how the letterhead will appear on contracts. Uses `renderContractHtml()` with the current field values and placeholder section content.

### 4.3 Access control

Super-admin only. Existing `app_config` RLS policy enforces this. The settings page checks role before rendering.

### 4.4 Server actions

- `getContractSettings()` — reads `app_config` letterhead fields
- `updateContractSettings(data)` — validates with Zod, updates `app_config`

---

## 5. Migration Strategy

### 5.1 Database migration

Sequential SQL migration that:
1. Creates `contract_sections` table with indexes, trigger, and RLS
2. Adds letterhead columns to `app_config` with defaults
3. Migrates existing `html_content` data:
   - For each document where `html_content IS NOT NULL`:
     - Extracts body content (strips `<!DOCTYPE>` / `<html>` / `<body>` wrappers for full-page HTML)
     - Inserts one `contract_sections` row: `title = 'Contract Terms'`, `body_html = extracted content`, `sort_order = 0`

### 5.2 Seed script updates

Existing seed scripts that create HTML contracts are updated to:
- Create `documents` rows without `html_content`
- Create `contract_sections` rows with proper titles and body content per section
- The seed data becomes the source of truth for initial contract content

### 5.3 Backward compatibility

- `html_content` column stays on `documents` — not dropped
- If a document has `contract_sections`, those take precedence over `html_content`
- If a document has no sections but has `html_content`, the old rendering path still works
- Rollback: drop `contract_sections` table, remove `app_config` columns, old `html_content` data is intact

---

## 6. Server Actions

### 6.1 New actions in `src/app/(portal)/admin/documents/actions.ts`

| Action | Input | Behavior |
|--------|-------|----------|
| `updateDocumentMetadata(id, data)` | `{ name, description, document_type, deadline, is_active }` | Updates document metadata fields. Zod validated. |
| `getDocumentSections(documentId)` | `string` | Returns ordered `ContractSection[]` for a document. |
| `saveDocumentSections(documentId, sections)` | `string, { id?, title, bodyHtml, sortOrder }[]` | Upserts all sections for a document in one transaction. Deletes removed sections, inserts new ones, updates existing. |
| `deleteDocumentSection(sectionId)` | `string` | Deletes a single section. |
| `getRenderedContract(documentId)` | `string` | Fetches sections + template, renders HTML. Used by signing flow. |

### 6.2 New actions in `src/app/(portal)/admin/settings/contracts/actions.ts`

| Action | Input | Behavior |
|--------|-------|----------|
| `getContractSettings()` | none | Reads letterhead fields from `app_config`. |
| `updateContractSettings(data)` | `{ campName, legalEntity, addressLines, footerText, logoPath? }` | Zod validated. Updates `app_config`. |

---

## 7. Scope Exclusions (YAGNI)

- **Drag-and-drop reorder** — up/down arrows are simpler, more accessible. Can add later.
- **Reusable section templates** — saving a section as a template for reuse across contracts. Future feature.
- **Version history / audit trail** — no edit history for contract changes.
- **Additional TipTap extensions** — no tables, links, blockquotes, or HR. Toolbar stays simple for non-technical admins.
- **Member-facing section navigation** — members see the full rendered contract, not individual sections.
- **Per-year template overrides** — letterhead is system-wide via `app_config`, not per-year.

---

## 8. File Structure

| File | Action | Responsibility |
|------|--------|---------------|
| `supabase/migrations/00231_contract_sections.sql` | Create | contract_sections table + app_config columns + data migration |
| `src/types/documents.ts` | Modify | Add ContractSectionRow, ContractSection, LetterheadConfig |
| `src/lib/documents/contract-template.ts` | Create | renderContractHtml() pure function |
| `src/lib/documents/contract-template.test.ts` | Create | Tests for template rendering |
| `src/lib/documents/classify-content.ts` | Modify | Check sections presence for classification |
| `src/app/(portal)/admin/documents/[id]/page.tsx` | Modify | Fetch sections + template, render tabs |
| `src/app/(portal)/admin/documents/[id]/document-detail-tabs.tsx` | Create | 3-tab client component |
| `src/app/(portal)/admin/documents/[id]/details-tab.tsx` | Create | Metadata editing form |
| `src/app/(portal)/admin/documents/[id]/editor-tab.tsx` | Create | Section-based contract editor |
| `src/app/(portal)/admin/documents/[id]/signatures-tab.tsx` | Create | Filtered signatures + progress |
| `src/app/(portal)/admin/documents/actions.ts` | Modify | Section CRUD + metadata update + rendered contract |
| `src/app/(portal)/admin/settings/contracts/page.tsx` | Create | Letterhead settings page |
| `src/app/(portal)/admin/settings/contracts/actions.ts` | Create | Settings server actions |
| `src/app/(portal)/admin/settings/page.tsx` | Modify | Add Contracts link to settings nav |
| `src/components/contracts/contract-editor.tsx` | Modify | Minor — used per-section, no new extensions |
| Seed scripts | Modify | Create sections instead of raw html_content |
