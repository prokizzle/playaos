# PLA-488/(1) Foundation — schema + `buildSignedPdf` + member-sign retrofit

> **For agentic workers:** REQUIRED SUB-SKILL: Use `/linear-superpowers subagent-driven-development` (recommended) or `/linear-superpowers executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every task includes Dependencies, Verification, Approval Gate, and Linear Sync instructions.
>
> **Implementation note (PR #273):** During execution, Tasks 1, 4, and 5 were revised. The `@react-pdf/renderer` dependency listed in Task 1 was briefly installed then removed once the team decided to reuse the existing pdf-lib utilities (`generateWaiverPdf` + `generateSignedPdf` in `src/lib/signatures/generate-pdf.ts`). The final `buildSignedPdf` is a thin wrapper over those utilities — see the actual implementation in `src/lib/documents/signed-pdf.ts`. The React-PDF code snippets below in Tasks 4 and 5 should be treated as historical design context, not the final implementation.

**Goal:** Land the schema + storage + PDF helper that the rest of PLA-488 builds on. Migration adds `application_id` anchor + relaxes `user_id NOT NULL` on `document_signatures` with partial-unique indexes preserving the single-sign invariant. Add `buildSignedPdf` so every signature row gets a downloadable PDF. Retrofit `/api/member/documents/sign` to call it. No admin/embed/SDK surface — that comes in (2) and (3).

**Architecture:** Schema change in a single Supabase migration → `pnpm db:pull` + post-pull fixes via the `db-regen` skill. `buildSignedPdf` lives at `src/lib/documents/signed-pdf.ts` with two render paths keyed off `document.source` (`generated` → React-PDF renders `WaiverContent`; `uploaded` → `pdf-lib` stamps a signature page onto the existing file). Storage uses two new private buckets (`signature-images`, `signed-pdfs`) created via the same migration's `storage.buckets` insert. The member-sign route retrofit calls `buildSignedPdf` and UPDATEs the row with the returned path — ~5 lines of new code plus a `try/catch` so a PDF failure does not roll back the signature.

**Tech Stack:** Supabase Postgres + Drizzle ORM, `@react-pdf/renderer` (declarative React → PDF, pure Node), `pdf-lib` (stamping existing PDFs), Supabase Storage client (`src/lib/storage/client.ts`), Vitest.

**Source spec:** `docs/superpowers/specs/2026-05-19-pla-488-waiver-sign-flow-design.md`

---

## File structure

| File | Status | Responsibility |
|---|---|---|
| `supabase/migrations/<stamp>_pla_488_document_signatures_anchor.sql` | Create | `application_id` column, relax `user_id`, partial unique indexes, check constraint, storage buckets |
| `packages/db/src/schema/schema.ts` | Modify (via `pnpm db:pull`) | Reflect migration; post-pull fixes per `db-regen` skill |
| `packages/db/src/schema/relations.ts` | Modify (via `pnpm db:pull`) | Add `application` relation on `documentSignatures` |
| `src/lib/documents/signed-pdf.ts` | Create | `buildSignedPdf` helper — two paths by `document.source` |
| `src/lib/documents/signed-pdf.test.ts` | Create | Unit tests — generated path, uploaded path, storage upload, returned path shape |
| `src/app/api/member/documents/sign/route.ts` | Modify | Call `buildSignedPdf`, UPDATE row with `signedPdfPath`, no rollback on PDF failure |
| `src/app/api/member/documents/sign/route.test.ts` | Create | PDF path written on success; signature still inserted when PDF generation fails |
| `package.json` (root) | Modify | Add `@react-pdf/renderer` + `pdf-lib` deps |

---

## Task 1: Add `@react-pdf/renderer` + `pdf-lib`

**Files:**
- Modify: `package.json` (root)

**Dependencies:** None

**Verification:** `pnpm install` succeeds; `pnpm --filter @playa-os/portal exec tsc --noEmit` clean (no usages yet so this is a smoke check).

**Approval Gate:** none

**Linear Sync:** Move PLA-488/(1) to **In Progress**, comment "Starting foundation work: schema + buildSignedPdf + member-sign retrofit."

- [ ] **Step 1.1: Install deps**

```bash
pnpm add -w @react-pdf/renderer pdf-lib
```

`-w` installs at the workspace root because `buildSignedPdf` lives under `src/lib/documents/` (portal app code path, but the root `package.json` is where portal deps go — root `src/` *is* the portal per CLAUDE.md).

- [ ] **Step 1.2: Verify install**

```bash
pnpm --filter @playa-os/portal exec tsc --noEmit
```

Expected: clean. New deps register in `pnpm-lock.yaml`.

- [ ] **Step 1.3: Commit**

```bash
git add package.json pnpm-lock.yaml
git commit -m "chore(deps): add @react-pdf/renderer + pdf-lib for buildSignedPdf (PLA-488)"
```

---

## Task 2: Schema migration

**Files:**
- Create: `supabase/migrations/<fresh-stamp>_pla_488_document_signatures_anchor.sql`

**Dependencies:** Task 1

**Verification:**
- `supabase db push` against local Supabase succeeds
- `psql` (or Supabase Studio) confirms: `application_id` column exists, `user_id` is nullable, two partial unique indexes exist, check constraint enforces "at least one anchor", `signature-images` and `signed-pdfs` buckets exist

**Approval Gate:** **PAUSE** — schema migrations touch `document_signatures` which is RLS-policied + has cross-org constraints. Confirm the partial-unique-index swap is acceptable (drops the existing `document_signatures_document_id_user_id_key` constraint and replaces it with two `WHERE` clauses).

**Linear Sync:** Comment on PLA-488/(1): "Migration scaffolded; awaiting approval before `supabase db push`. Notes: drops existing unique constraint on `(document_id, user_id)` and replaces with two partial unique indexes — one for member sigs (`user_id IS NOT NULL`), one for embed sigs (`application_id IS NOT NULL`)."

- [ ] **Step 2.1: Create migration file**

```bash
supabase migration new pla_488_document_signatures_anchor
```

This will print the generated filename (e.g. `supabase/migrations/20260520123045_pla_488_document_signatures_anchor.sql`). Open it.

- [ ] **Step 2.2: Write migration SQL**

```sql
-- PLA-488: relax document_signatures to support embed-anonymous applicants.
-- Every row keeps at least one anchor (member profile and/or application).
-- Existing rows are member-anchored — unaffected.

ALTER TABLE document_signatures
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN application_id uuid REFERENCES applications(id) ON DELETE CASCADE;

ALTER TABLE document_signatures
  ADD CONSTRAINT document_signatures_anchor_chk
    CHECK (user_id IS NOT NULL OR application_id IS NOT NULL);

-- Replace the unique(document_id, user_id) constraint with two partial uniques.
-- The original constraint name comes from the schema dump: document_signatures_document_id_user_id_key.
ALTER TABLE document_signatures
  DROP CONSTRAINT document_signatures_document_id_user_id_key;

CREATE UNIQUE INDEX document_signatures_doc_user_uq
  ON document_signatures (document_id, user_id) WHERE user_id IS NOT NULL;

CREATE UNIQUE INDEX document_signatures_doc_application_uq
  ON document_signatures (document_id, application_id) WHERE application_id IS NOT NULL;

CREATE INDEX idx_document_signatures_application
  ON document_signatures (application_id) WHERE application_id IS NOT NULL;

-- Storage buckets. Both private. Existing /api/{member,admin}/documents/signed-pdf
-- endpoints already auth-gate downloads, so no policy work needed yet.
INSERT INTO storage.buckets (id, name, public)
VALUES ('signature-images', 'signature-images', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('signed-pdfs', 'signed-pdfs', false)
ON CONFLICT (id) DO NOTHING;
```

- [ ] **Step 2.3: Apply locally**

```bash
supabase db push
```

Expected: migration applies cleanly.

- [ ] **Step 2.4: Verify shape via Supabase SQL editor (or `psql`)**

Run:

```sql
\d+ document_signatures
SELECT id FROM storage.buckets WHERE id IN ('signature-images','signed-pdfs');
```

Confirm: `user_id` shows nullable, `application_id` column exists, two `_uq` indexes appear, `document_signatures_anchor_chk` check constraint listed, both bucket rows returned.

- [ ] **Step 2.5: Commit**

```bash
git add supabase/migrations/
git commit -m "feat(db): document_signatures application_id anchor + storage buckets (PLA-488)"
```

---

## Task 3: Regenerate Drizzle schema (`pnpm db:pull` + post-pull fixes)

**Files:**
- Modify: `packages/db/src/schema/schema.ts`
- Modify: `packages/db/src/schema/relations.ts`

**Dependencies:** Task 2

**Verification:**
- `pnpm --filter @playa-os/db exec tsc --noEmit` clean
- `git diff packages/db/src/schema/schema.ts` shows: `userId` is no longer `.notNull()`, new `applicationId: uuid("application_id")` column with FK + ON DELETE CASCADE, the legacy `unique("document_signatures_document_id_user_id_key")` line is gone

**Approval Gate:** none

**Linear Sync:** none

- [ ] **Step 3.1: Pull schema**

```bash
pnpm db:pull
```

This regenerates `packages/db/src/schema/schema.ts` + `relations.ts`.

- [ ] **Step 3.2: Apply post-pull fixes per the `db-regen` skill**

Follow `.claude/skills/db-regen/SKILL.md` end-to-end:
- `.default(')` → `.default("")` (broken default literal output)
- `pgStatStatements` / `pgStatStatementsInfo` system views → remove if pulled
- Lost-orgId views → add `orgId: uuid("org_id")` back to any views per the existing 5-view fix list (cross-check with the project's MEMORY note: `inventoryShoppingList`, `rvAmperageTotals`, `shelterOccupancy`, `shelterTypeDistribution`, `userPaymentStatus`)
- `unknown("email") // failed to parse database type 'citext'` → `citext("email")` from `./citext`
- Array `.default([""""""])` → `.default([""])`
- OID `unknown()` on pg_stat_statements view → `integer()`
- Shelter relation: `profile` → `profile_ownerUserId` (disambiguated since `rv_dues_payer` FK was added in migration 011)

- [ ] **Step 3.3: Verify the `documentSignatures` block specifically**

Open `packages/db/src/schema/schema.ts` and confirm the block at the document_signatures table reads (the `userId` line MUST be nullable; the `applicationId` line is new):

```ts
export const documentSignatures = pgTable(
  "document_signatures",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    documentId: uuid("document_id").notNull(),
    signedAt: timestamp("signed_at", { withTimezone: true, mode: "string" }).defaultNow(),
    ipAddress: text("ip_address"),
    userId: uuid("user_id"),                                              // was .notNull()
    applicationId: uuid("application_id"),                                // NEW
    signedPdfPath: text("signed_pdf_path"),
    documensoDocumentId: text("documenso_document_id"),
    orgId: uuid("org_id").notNull(),
    signatureImagePath: text("signature_image_path"),
    signatureType: text("signature_type").default("checkbox").notNull(),
    signerName: text("signer_name"),
  },
  (table) => [
    // ...indexes, foreignKeys for org/user/document...
    foreignKey({
      columns: [table.applicationId],
      foreignColumns: [applications.id],
      name: "document_signatures_application_id_fkey",
    }).onDelete("cascade"),
    // partial uniques may not be reflected by drizzle-kit — manual restore if missing
    check(
      "document_signatures_anchor_chk",
      sql`user_id IS NOT NULL OR application_id IS NOT NULL`,
    ),
    check(
      "document_signatures_signature_type_check",
      sql`signature_type = ANY (ARRAY['checkbox'::text, 'drawn'::text, 'typed'::text])`,
    ),
  ],
);
```

If drizzle-kit lost the partial unique indexes or the check constraint, hand-restore them — they belong in the schema even when drizzle-kit can't reflect partial indexes from `pg_index`.

- [ ] **Step 3.4: Add the application relation in `relations.ts`**

```ts
// inside documentSignaturesRelations
export const documentSignaturesRelations = relations(documentSignatures, ({ one }) => ({
  document: one(documents, {
    fields: [documentSignatures.documentId],
    references: [documents.id],
  }),
  organization: one(organizations, {
    fields: [documentSignatures.orgId],
    references: [organizations.id],
  }),
  profile: one(profiles, {
    fields: [documentSignatures.userId],
    references: [profiles.id],
  }),
  application: one(applications, {                                        // NEW
    fields: [documentSignatures.applicationId],
    references: [applications.id],
  }),
}));
```

- [ ] **Step 3.5: Typecheck the db package**

```bash
pnpm --filter @playa-os/db exec tsc --noEmit
```

Expected: clean. If any other table broke from generic `db:pull` churn, fix per the skill.

- [ ] **Step 3.6: Build the db package**

```bash
pnpm --filter @playa-os/db run build
```

Expected: clean. Downstream packages need fresh `.d.ts`.

- [ ] **Step 3.7: Commit**

```bash
git add packages/db/src/schema/
git commit -m "chore(db): db:pull + post-pull fixes for document_signatures.application_id (PLA-488)"
```

---

## Task 4: `buildSignedPdf` helper — generated-document path (TDD)

**Files:**
- Create: `src/lib/documents/signed-pdf.ts`
- Create: `src/lib/documents/signed-pdf.test.ts`

**Dependencies:** Task 3

**Verification:** `pnpm exec vitest run src/lib/documents/signed-pdf.test.ts` — generated-path cases pass.

**Approval Gate:** none

**Linear Sync:** none

- [ ] **Step 4.1: Write failing test for generated path** in `src/lib/documents/signed-pdf.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/storage/client", () => ({
  uploadFile: vi.fn(),
  getSignedDownloadUrl: vi.fn(),
}));

vi.mock("@react-pdf/renderer", async () => {
  const actual = await vi.importActual<typeof import("@react-pdf/renderer")>("@react-pdf/renderer");
  return {
    ...actual,
    // pdf().toBuffer() is the public entrypoint we exercise; mock it to a fixed buffer.
    pdf: vi.fn(() => ({
      toBuffer: vi.fn().mockResolvedValue(Buffer.from("fake-generated-pdf")),
    })),
  };
});

import { uploadFile, getSignedDownloadUrl } from "@/lib/storage/client";
import { buildSignedPdf } from "./signed-pdf";

const GENERATED_DOC = {
  id: "doc-1",
  orgId: "org-1",
  source: "generated" as const,
  filePath: null,
  content: {
    title: "2026 Camp Waiver",
    sections: [
      { id: "s1", heading: "Acknowledgement of risk", body: "I understand.", required: true },
    ],
  },
};

const SIGNATURE = {
  id: "sig-1",
  signerName: "Ada Lovelace",
  signedAt: "2026-05-19T12:00:00Z",
  ipAddress: "1.2.3.4",
  signatureType: "drawn" as const,
  signatureImagePath: "signature-images/org-1/sig-1.png",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(uploadFile).mockResolvedValue({ path: "signed-pdfs/org-1/doc-1/sig-1.pdf" });
  vi.mocked(getSignedDownloadUrl).mockResolvedValue("https://signed.example/image.png");
});

describe("buildSignedPdf (generated)", () => {
  it("renders WaiverContent → PDF → uploads to signed-pdfs/{orgId}/{documentId}/{signatureId}.pdf", async () => {
    const result = await buildSignedPdf({ document: GENERATED_DOC, signature: SIGNATURE });

    expect(uploadFile).toHaveBeenCalledTimes(1);
    expect(uploadFile).toHaveBeenCalledWith(
      "signed-pdfs",
      "org-1/doc-1/sig-1.pdf",
      expect.any(Buffer),
      "application/pdf",
    );
    expect(result).toEqual({ pdfPath: "signed-pdfs/org-1/doc-1/sig-1.pdf" });
  });

  it("includes signer name + signedAt + ip in the PDF body (smoke: passes through to renderer)", async () => {
    // We don't decode the PDF here; just confirm the renderer was invoked with non-empty content.
    // The @react-pdf/renderer mock returns a fixed buffer; the assertion is that buildSignedPdf
    // does NOT short-circuit when signature fields are present.
    await buildSignedPdf({ document: GENERATED_DOC, signature: SIGNATURE });
    expect(uploadFile).toHaveBeenCalled();
  });

  it("works without signatureImagePath (typed-only signature)", async () => {
    const result = await buildSignedPdf({
      document: GENERATED_DOC,
      signature: { ...SIGNATURE, signatureImagePath: undefined, signatureType: "typed" },
    });
    expect(result.pdfPath).toBe("signed-pdfs/org-1/doc-1/sig-1.pdf");
    // No signed-image download attempted when path absent
    expect(getSignedDownloadUrl).not.toHaveBeenCalled();
  });

  it("fetches signature image via signed URL when signatureImagePath is set", async () => {
    await buildSignedPdf({ document: GENERATED_DOC, signature: SIGNATURE });
    expect(getSignedDownloadUrl).toHaveBeenCalledWith("signature-images", "org-1/sig-1.png");
  });
});
```

- [ ] **Step 4.2: Run; expect FAIL (module does not exist)**

```bash
pnpm exec vitest run src/lib/documents/signed-pdf.test.ts
```

Expected: 4 failures, "Cannot find module './signed-pdf'".

- [ ] **Step 4.3: Implement the generated path**

Create `src/lib/documents/signed-pdf.ts`:

```ts
import { Document, Image, Page, StyleSheet, Text, View, pdf } from "@react-pdf/renderer";

import { getSignedDownloadUrl, uploadFile } from "@/lib/storage/client";
import type { WaiverContent } from "@/lib/waivers/types";

export interface SignedPdfDocument {
  id: string;
  orgId: string;
  source: "generated" | "uploaded";
  filePath: string | null;
  content: WaiverContent | null;
}

export interface SignedPdfSignature {
  id: string;
  signerName: string;
  signedAt: string;
  ipAddress: string | null;
  signatureType: "checkbox" | "drawn" | "typed";
  signatureImagePath?: string;
}

export interface BuildSignedPdfInput {
  document: SignedPdfDocument;
  signature: SignedPdfSignature;
  applicantContext?: { name?: string; email?: string };
}

export interface BuildSignedPdfResult {
  pdfPath: string;
}

const styles = StyleSheet.create({
  page: { padding: 48, fontSize: 11, lineHeight: 1.5, fontFamily: "Helvetica" },
  title: { fontSize: 18, marginBottom: 16, fontFamily: "Helvetica-Bold" },
  sectionHeading: { fontSize: 13, marginTop: 12, marginBottom: 4, fontFamily: "Helvetica-Bold" },
  sectionBody: { marginBottom: 8 },
  panel: { marginTop: 24, borderTop: "1pt solid #555", paddingTop: 12 },
  panelRow: { marginBottom: 4 },
  panelLabel: { fontFamily: "Helvetica-Bold" },
  signatureImage: { width: 180, height: 64, marginTop: 8 },
});

function GeneratedPdf({
  content,
  signature,
  signatureImageUrl,
}: {
  content: WaiverContent;
  signature: SignedPdfSignature;
  signatureImageUrl?: string;
}) {
  return (
    <Document>
      <Page size="LETTER" style={styles.page}>
        <Text style={styles.title}>{content.title}</Text>
        {content.sections.map((s) => (
          <View key={s.id} wrap={false}>
            <Text style={styles.sectionHeading}>{s.heading}</Text>
            <Text style={styles.sectionBody}>{s.body}</Text>
          </View>
        ))}
        <View style={styles.panel}>
          <Text style={styles.panelRow}>
            <Text style={styles.panelLabel}>Signed by: </Text>
            {signature.signerName}
          </Text>
          <Text style={styles.panelRow}>
            <Text style={styles.panelLabel}>Date: </Text>
            {signature.signedAt}
          </Text>
          {signature.ipAddress ? (
            <Text style={styles.panelRow}>
              <Text style={styles.panelLabel}>IP: </Text>
              {signature.ipAddress}
            </Text>
          ) : null}
          {signatureImageUrl ? <Image src={signatureImageUrl} style={styles.signatureImage} /> : null}
        </View>
      </Page>
    </Document>
  );
}

async function fetchSignatureImageUrl(signature: SignedPdfSignature): Promise<string | undefined> {
  if (!signature.signatureImagePath) return undefined;
  // signatureImagePath stored as "{orgId}/{signatureId}.png" — strip the bucket prefix if any.
  const key = signature.signatureImagePath.replace(/^signature-images\//, "");
  return await getSignedDownloadUrl("signature-images", key);
}

export async function buildSignedPdf(input: BuildSignedPdfInput): Promise<BuildSignedPdfResult> {
  const { document, signature } = input;
  const targetPath = `${document.orgId}/${document.id}/${signature.id}.pdf`;

  if (document.source === "generated") {
    if (!document.content) {
      throw new Error("Generated document missing content");
    }
    const signatureImageUrl = await fetchSignatureImageUrl(signature);
    const buffer = await pdf(
      <GeneratedPdf content={document.content} signature={signature} signatureImageUrl={signatureImageUrl} />,
    ).toBuffer();
    const { path } = await uploadFile("signed-pdfs", targetPath, buffer, "application/pdf");
    return { pdfPath: path };
  }

  // 'uploaded' path implemented in Task 5.
  throw new Error("buildSignedPdf: uploaded source not yet implemented");
}
```

- [ ] **Step 4.4: Run; expect generated-path tests PASS**

```bash
pnpm exec vitest run src/lib/documents/signed-pdf.test.ts -t "generated"
```

Expected: 4 green.

- [ ] **Step 4.5: Commit**

```bash
git add src/lib/documents/signed-pdf.ts src/lib/documents/signed-pdf.test.ts
git commit -m "feat(documents): buildSignedPdf generated-source path (PLA-488)"
```

---

## Task 5: `buildSignedPdf` — uploaded-document path (TDD)

**Files:**
- Modify: `src/lib/documents/signed-pdf.ts`
- Modify: `src/lib/documents/signed-pdf.test.ts`

**Dependencies:** Task 4

**Verification:** `pnpm exec vitest run src/lib/documents/signed-pdf.test.ts -t uploaded`

**Approval Gate:** none

**Linear Sync:** none

- [ ] **Step 5.1: Add failing tests for the uploaded path** — append to `signed-pdf.test.ts`:

```ts
import { PDFDocument, StandardFonts } from "pdf-lib";

vi.mock("pdf-lib", async () => {
  const actual = await vi.importActual<typeof import("pdf-lib")>("pdf-lib");
  return actual; // use the real lib; the test-side PDF is small
});

const UPLOADED_DOC = {
  id: "doc-2",
  orgId: "org-1",
  source: "uploaded" as const,
  filePath: "documents/org-1/doc-2/contract.pdf",
  content: null,
};

async function makeTinyPdfBytes(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("Pre-existing camper contract", { x: 50, y: 700, size: 12, font });
  return doc.save();
}

describe("buildSignedPdf (uploaded)", () => {
  it("downloads the source PDF, stamps a signature page, and uploads to signed-pdfs/{orgId}/{documentId}/{signatureId}.pdf", async () => {
    const sourceBytes = await makeTinyPdfBytes();

    // Mock fetch for the downloaded source PDF
    const fetchMock = vi.spyOn(global, "fetch").mockResolvedValueOnce(
      new Response(sourceBytes, { headers: { "content-type": "application/pdf" } }),
    );
    vi.mocked(getSignedDownloadUrl).mockResolvedValueOnce("https://signed.example/contract.pdf");

    const result = await buildSignedPdf({ document: UPLOADED_DOC, signature: SIGNATURE });

    expect(getSignedDownloadUrl).toHaveBeenCalledWith("documents", "org-1/doc-2/contract.pdf");
    expect(fetchMock).toHaveBeenCalledWith("https://signed.example/contract.pdf");
    expect(uploadFile).toHaveBeenCalledWith(
      "signed-pdfs",
      "org-1/doc-2/sig-1.pdf",
      expect.any(Buffer),
      "application/pdf",
    );
    expect(result.pdfPath).toBe("signed-pdfs/org-1/doc-1/sig-1.pdf"); // matches uploadFile mock from beforeEach
  });

  it("throws if uploaded document has no filePath", async () => {
    const broken = { ...UPLOADED_DOC, filePath: null };
    await expect(buildSignedPdf({ document: broken, signature: SIGNATURE })).rejects.toThrow(/filePath/);
  });
});
```

- [ ] **Step 5.2: Run; expect FAIL (uploaded path not implemented)**

```bash
pnpm exec vitest run src/lib/documents/signed-pdf.test.ts -t uploaded
```

Expected: "uploaded source not yet implemented".

- [ ] **Step 5.3: Implement the uploaded path** — replace the `if (document.source === "generated")` block tail in `signed-pdf.ts`:

```ts
// ... existing generated branch ...

if (document.source === "uploaded") {
  if (!document.filePath) {
    throw new Error("Uploaded document missing filePath");
  }
  const downloadUrl = await getSignedDownloadUrl("documents", document.filePath.replace(/^documents\//, ""));
  const res = await fetch(downloadUrl);
  if (!res.ok) {
    throw new Error(`Failed to download source PDF: ${res.status}`);
  }
  const sourceBytes = new Uint8Array(await res.arrayBuffer());

  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const pdfDoc = await PDFDocument.load(sourceBytes);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const page = pdfDoc.addPage([612, 792]);
  let y = 720;
  page.drawText("Signature", { x: 48, y, size: 16, font: bold });
  y -= 28;
  page.drawText(`Signed by: ${signature.signerName}`, { x: 48, y, size: 11, font });
  y -= 16;
  page.drawText(`Date: ${signature.signedAt}`, { x: 48, y, size: 11, font });
  if (signature.ipAddress) {
    y -= 16;
    page.drawText(`IP: ${signature.ipAddress}`, { x: 48, y, size: 11, font });
  }
  if (signature.signatureImagePath) {
    const sigKey = signature.signatureImagePath.replace(/^signature-images\//, "");
    const sigUrl = await getSignedDownloadUrl("signature-images", sigKey);
    const sigRes = await fetch(sigUrl);
    if (sigRes.ok) {
      const sigBytes = new Uint8Array(await sigRes.arrayBuffer());
      const sigImg = await pdfDoc.embedPng(sigBytes);
      y -= 80;
      page.drawImage(sigImg, { x: 48, y, width: 180, height: 64 });
    }
  }

  const stampedBytes = await pdfDoc.save();
  const { path } = await uploadFile("signed-pdfs", targetPath, Buffer.from(stampedBytes), "application/pdf");
  return { pdfPath: path };
}

throw new Error(`Unknown document.source: ${document.source}`);
```

- [ ] **Step 5.4: Run; expect PASS**

```bash
pnpm exec vitest run src/lib/documents/signed-pdf.test.ts
```

Expected: all green (generated + uploaded).

- [ ] **Step 5.5: Commit**

```bash
git commit -am "feat(documents): buildSignedPdf uploaded-source path with pdf-lib stamping (PLA-488)"
```

---

## Task 6: Member-sign route retrofit (TDD)

**Files:**
- Modify: `src/app/api/member/documents/sign/route.ts`
- Create: `src/app/api/member/documents/sign/route.test.ts`

**Dependencies:** Task 5

**Verification:** `pnpm exec vitest run src/app/api/member/documents/sign/route.test.ts`

**Approval Gate:** **PAUSE** — production member-sign endpoint changes. Confirm the no-rollback-on-PDF-failure behavior (signature inserts even if PDF fails; admins regenerate later via the signed-pdf download route).

**Linear Sync:** Comment on PLA-488/(1): "Member-sign retrofit adds PDF generation. PDF failure does NOT roll back the signature (matches member-flow expectations — signing succeeds, downloadable PDF gets regenerated later if needed)."

- [ ] **Step 6.1: Write failing tests** in `src/app/api/member/documents/sign/route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/auth", () => ({
  apiError: vi.fn((msg: string, status: number) => new Response(JSON.stringify({ error: msg }), { status })),
  apiSuccess: vi.fn(
    (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  ),
  getAuthenticatedUser: vi.fn(),
}));

const findFirstDocument = vi.fn();
const findFirstSignature = vi.fn();
const insertReturning = vi.fn();
const insertValues = vi.fn(() => ({ returning: insertReturning }));
const insert = vi.fn(() => ({ values: insertValues }));
const updateWhere = vi.fn();
const updateSet = vi.fn(() => ({ where: updateWhere }));
const update = vi.fn(() => ({ set: updateSet }));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      documents: { findFirst: (...a: unknown[]) => findFirstDocument(...a) },
      documentSignatures: { findFirst: (...a: unknown[]) => findFirstSignature(...a) },
    },
    insert: (...a: unknown[]) => insert(...a),
    update: (...a: unknown[]) => update(...a),
  },
}));

vi.mock("@/lib/documents/signed-pdf", () => ({
  buildSignedPdf: vi.fn(),
}));

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

import { getAuthenticatedUser } from "@/lib/api/auth";
import { buildSignedPdf } from "@/lib/documents/signed-pdf";
import { logError } from "@/lib/errors/logger";
import type { NextRequest } from "next/server";
import { POST } from "./route";

function makeRequest(body: unknown = { documentId: "doc-1" }) {
  return new Request("https://test.playaos.app/api/member/documents/sign", {
    method: "POST",
    headers: { authorization: "Bearer good", "content-type": "application/json", "x-forwarded-for": "1.2.3.4" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: { id: "user-1", orgId: "org-1", role: "member", email: "a@example.com" } as never,
    error: null,
  });
  findFirstDocument.mockResolvedValue({ id: "doc-1", documentType: "waiver", isActive: true });
  findFirstSignature.mockResolvedValue(null);
  insertReturning.mockResolvedValue([{ id: "sig-1" }]);
  updateWhere.mockResolvedValue(undefined);
  vi.mocked(buildSignedPdf).mockResolvedValue({ pdfPath: "signed-pdfs/org-1/doc-1/sig-1.pdf" });
});

describe("POST /api/member/documents/sign", () => {
  it("inserts signature, calls buildSignedPdf, UPDATEs signed_pdf_path", async () => {
    const res = await POST(makeRequest());
    expect(res.status).toBe(201);
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ documentId: "doc-1", userId: "user-1", orgId: "org-1", ipAddress: "1.2.3.4" }),
    );
    expect(buildSignedPdf).toHaveBeenCalledWith(
      expect.objectContaining({
        document: expect.objectContaining({ id: "doc-1" }),
        signature: expect.objectContaining({ id: "sig-1" }),
      }),
    );
    expect(updateSet).toHaveBeenCalledWith({ signedPdfPath: "signed-pdfs/org-1/doc-1/sig-1.pdf" });
  });

  it("still returns 201 when buildSignedPdf throws (signature inserted, error logged, no UPDATE)", async () => {
    vi.mocked(buildSignedPdf).mockRejectedValueOnce(new Error("PDF render failed"));
    const res = await POST(makeRequest());
    expect(res.status).toBe(201);
    expect(insertValues).toHaveBeenCalled();
    expect(updateSet).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalled();
  });

  it("returns 409 when signature already exists", async () => {
    findFirstSignature.mockResolvedValueOnce({ id: "existing" });
    const res = await POST(makeRequest());
    expect(res.status).toBe(409);
    expect(buildSignedPdf).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 6.2: Run; expect FAIL**

```bash
pnpm exec vitest run src/app/api/member/documents/sign/route.test.ts
```

Expected: assertion failures — `buildSignedPdf` not called, `updateSet` not called.

- [ ] **Step 6.3: Modify `route.ts`** to call `buildSignedPdf` and UPDATE on success. Replace the existing insert block + the trailing `return apiSuccess` with:

```ts
// ... existing imports ...
import { buildSignedPdf } from "@/lib/documents/signed-pdf";

// inside POST, after the duplicate-check, replace the insert call with returning + PDF + UPDATE:

const [inserted] = await db
  .insert(documentSignatures)
  .values({
    documentId,
    userId: user.id,
    ipAddress: request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip"),
    orgId,
  })
  .returning({ id: documentSignatures.id, signedAt: documentSignatures.signedAt });

// Fetch fields needed by buildSignedPdf — the duplicate-check query loaded only id/type/isActive.
const fullDocument = await db.query.documents.findFirst({
  columns: { id: true, orgId: true, source: true, filePath: true, content: true },
  where: and(eq(documents.id, documentId), eq(documents.orgId, orgId)),
});

if (fullDocument) {
  try {
    const { pdfPath } = await buildSignedPdf({
      document: {
        id: fullDocument.id,
        orgId: fullDocument.orgId,
        source: (fullDocument.source ?? "uploaded") as "generated" | "uploaded",
        filePath: fullDocument.filePath ?? null,
        content: (fullDocument.content ?? null) as never,
      },
      signature: {
        id: inserted.id,
        signerName: user.email ?? "Member",
        signedAt: inserted.signedAt ?? new Date().toISOString(),
        ipAddress: request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip"),
        signatureType: "checkbox",
      },
    });
    await db
      .update(documentSignatures)
      .set({ signedPdfPath: pdfPath })
      .where(eq(documentSignatures.id, inserted.id));
  } catch (pdfError) {
    // Intentionally not rolling back the signature — the row is still valid; the
    // PDF can be regenerated later. Surface the failure to logs only.
    logError(pdfError, { action: "member/documents/sign/buildSignedPdf", signatureId: inserted.id });
  }
}

return apiSuccess({ success: true, signatureId: inserted.id }, 201);
```

- [ ] **Step 6.4: Run; expect PASS**

```bash
pnpm exec vitest run src/app/api/member/documents/sign/route.test.ts
```

Expected: 3 green.

- [ ] **Step 6.5: Commit**

```bash
git commit -am "feat(api/member): generate signed PDF on document sign (PLA-488)"
```

---

## Task 7: Build + final verification

**Dependencies:** Task 6

**Verification:**
- `pnpm --filter @playa-os/portal exec tsc --noEmit` clean
- `pnpm --filter @playa-os/portal run build` clean (Turbopack-strict)
- `npx biome check src/lib/documents src/app/api/member/documents` clean
- `pnpm exec vitest run src/lib/documents src/app/api/member/documents` green

**Approval Gate:** **PAUSE** — final review of diffs before PR.

**Linear Sync:** Open draft PR; comment URL on PLA-488/(1); flag that Plan (2) (admin publish) is independent (parallel-safe) and Plan (3) (embed surface) is blocked on this merging.

- [ ] **Step 7.1: Run all verifications**

```bash
pnpm --filter @playa-os/portal exec tsc --noEmit
pnpm --filter @playa-os/portal run build
npx biome check "src/lib/documents" "src/app/api/member/documents"
pnpm exec vitest run "src/lib/documents" "src/app/api/member/documents"
```

All four must be green.

- [ ] **Step 7.2: Open draft PR**

```bash
linear-cli git pr PLA-488 --draft --title "feat(PLA-488/1): foundation — document_signatures application_id + buildSignedPdf"
```

Body must explicitly list:
- Migration shape (`application_id`, partial unique indexes, check constraint, storage buckets)
- `buildSignedPdf` two-path design (`generated` vs `uploaded`)
- Member-sign retrofit + the "no rollback on PDF failure" decision
- Unblocks Plan (3); independent of Plan (2)

- [ ] **Step 7.3: Comment on Linear**

```bash
linear-cli comments create PLA-488 --body "Foundation PR opened (draft): <URL>. Schema + buildSignedPdf + member-sign retrofit all included. Plan (2) admin-publish can proceed in parallel; Plan (3) embed surface is blocked on this merging."
```

- [ ] **Step 7.4: Leave PLA-488/(1) In Progress** until Copilot review + CI pass. Per project memory, do not `gh pr merge --auto`; wait for Copilot's pass and merge manually on the second consecutive clean check.

---

## Self-Review

### 1. Spec coverage check

| Spec section | Tasks |
|---|---|
| §1 Schema migration (`application_id`, partial uniques, anchor check) | Task 2 + Task 3 (db:pull) |
| §3.A `buildSignedPdf` helper — generated path | Task 4 |
| §3.A `buildSignedPdf` helper — uploaded path | Task 5 |
| §3 (small) Member sign endpoint retrofit (~5 lines) | Task 6 |
| Storage buckets `signature-images` + `signed-pdfs` | Task 2 |
| npm deps `@react-pdf/renderer` + `pdf-lib` | Task 1 |
| Post-pull schema fixes | Task 3 (references `.claude/skills/db-regen/SKILL.md`) |

Not covered (out of scope per spec): admin publish action (→ Plan 2), embed endpoints / SDK / hooks (→ Plan 3), `<WaiverSignature>` component (→ Plan 4).

### 2. Placeholder scan

Searched all tasks for "TODO", "TBD", "implement later", "similar to": none found. Each step has full inline code or a concrete shell command.

### 3. Type consistency check (cross-references)

- Column names: `application_id` (SQL) / `applicationId` (Drizzle) — matches Plans 2/3 contract.
- Helper name: `buildSignedPdf` — used by Plan 3 embed-sign route.
- Storage paths:
  - `signature-images/{orgId}/{signatureId}.png` — referenced as the upload target in Plan 3.
  - `signed-pdfs/{orgId}/{documentId}/{signatureId}.pdf` — referenced as the `signed_pdf_path` value in Plans 2's verification step and Plan 3's response.
- `SignedPdfDocument.source` union (`"generated" | "uploaded"`) matches the existing `documents.source` text column; spec confirms only these two values.
- `WaiverContent` import path: `@/lib/waivers/types` — must remain stable; Plan 3 references the same path from the SDK side via a future shared package (open question in spec, not blocking).
- `dbAdmin` is not used here — `db` (the existing alias) is sufficient for the member-sign route since member flow is Bearer-authed already. The embed route in Plan 3 also uses `db`/`dbAdmin` (per spec §1: "Embed inserts continue to flow through `dbAdmin` (service_role)"). No mismatch.
