/**
 * Regenerate Signed PDFs for Section-Based Contracts
 *
 * ╔══════════════════════════════════════════════════════════════════════════╗
 * ║  CONTEXT — read before running:                                         ║
 * ║                                                                          ║
 * ║  Until migration 00246 + the saveDocumentSignature fix shipped,          ║
 * ║  signing a "section-based" contract (one whose body lives in             ║
 * ║  contract_sections, not in documents.html_content / file_path /          ║
 * ║  external_url) produced a PDF that fell through to                       ║
 * ║  buildFallbackCoverPdf — i.e. only "Electronic acceptance record."       ║
 * ║  plus the signature page. The contract terms were never embedded.        ║
 * ║                                                                          ║
 * ║  This script re-renders the source HTML from the document's              ║
 * ║  contract_sections + app_config letterhead, downloads the original       ║
 * ║  signature PNG, and overwrites the existing signed_pdf_path object       ║
 * ║  in storage. DB rows are not modified — same path, new bytes.            ║
 * ║                                                                          ║
 * ║  Idempotent: a section-based signature whose PDF already contains the    ║
 * ║  rendered html will be regenerated with identical content.               ║
 * ║                                                                          ║
 * ║  CONTENT SNAPSHOT SAFETY                                                 ║
 * ║  New signatures store the exact rendered HTML in                         ║
 * ║  document_signatures.signed_html_content. This script prefers that       ║
 * ║  immutable snapshot, so regenerated PDFs do not depend on current        ║
 * ║  contract_sections / app_config rows. Legacy signatures without a        ║
 * ║  snapshot still use the old current-row fallback, protected by the       ║
 * ║  content-drift guard unless --allow-content-drift is passed.             ║
 * ╚══════════════════════════════════════════════════════════════════════════╝
 *
 * Prerequisites:
 *   - NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY env vars
 *   - Migration 00246 applied (so contract_sections is queryable; not strictly required
 *     here because we use the service role, but recommended so the gate works first)
 *
 * Usage:
 *   npx tsx scripts/regenerate-section-based-signed-pdfs.ts --dry-run
 *   npx tsx scripts/regenerate-section-based-signed-pdfs.ts
 *   npx tsx scripts/regenerate-section-based-signed-pdfs.ts --document-id <uuid>
 *   npx tsx scripts/regenerate-section-based-signed-pdfs.ts --allow-content-drift  (override)
 */

import { config } from "dotenv";

config({ path: process.env.ENV_FILE || ".env.local" });

import { createClient } from "@supabase/supabase-js";

import { hasHtmlContent } from "../src/lib/documents/contract-html";
import { renderContractHtml } from "../src/lib/documents/contract-template";
import { SIGNED_AT_LABEL_FORMATTER } from "../src/lib/documents/signatures";
import { buildSignedPdf } from "../src/lib/documents/signed-pdf";

const DRY_RUN = process.argv.includes("--dry-run");
const ALLOW_CONTENT_DRIFT = process.argv.includes("--allow-content-drift");
const documentIdFlagIndex = process.argv.indexOf("--document-id");
const ONLY_DOCUMENT_ID = ((): string | null => {
  if (documentIdFlagIndex === -1) return null;
  const value = process.argv[documentIdFlagIndex + 1];
  // Refuse silent over-broad behavior: if --document-id is the last arg or is
  // immediately followed by another flag, exit instead of writing every PDF.
  if (!value || value.startsWith("--")) {
    console.error("ERROR: --document-id requires a value (e.g. --document-id <uuid>)");
    process.exit(1);
  }
  return value;
})();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error("ERROR: NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY must be set");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false },
});

interface AffectedRow {
  signatureId: string;
  documentId: string;
  documentName: string;
  documentUpdatedAt: string | null;
  userId: string;
  signedAt: string;
  legalName: string;
  signaturePngPath: string;
  signedPdfPath: string;
  signedHtmlContent: string | null;
}

interface SectionRow {
  document_id: string;
  title: string;
  body_html: string;
  sort_order: number;
  updated_at: string | null;
}

interface LetterheadConfig {
  camp_name: string | null;
  legal_entity: string | null;
  logo_path: string | null;
  address_lines: string[] | null;
  contract_footer_text: string | null;
}

interface AffectedSignaturesResult {
  rows: AffectedRow[];
  skipped: { signatureId: string; reason: string }[];
}

async function findAffectedSignatures(): Promise<AffectedSignaturesResult> {
  // The DB-side filter only catches NULL html_content. The runtime resolver
  // uses hasHtmlContent() (trim-aware), so a doc with whitespace-only
  // html_content is still section-based and was missed by the original query.
  // We narrow on file_path / external_url here and apply hasHtmlContent below
  // in JS so the filter matches the runtime semantics exactly.
  let query = supabase
    .from("documents")
    .select(
      `
      id,
      name,
      html_content,
      file_path,
      external_url,
      updated_at,
      document_signatures(id, user_id, signed_at, legal_name, signature_image_path, signed_pdf_path, signed_html_content)
    `,
    )
    .is("file_path", null)
    .is("external_url", null);

  if (ONLY_DOCUMENT_ID) {
    query = query.eq("id", ONLY_DOCUMENT_ID);
  }

  const { data, error } = await query;
  if (error) throw error;

  const rows: AffectedRow[] = [];
  const skipped: { signatureId: string; reason: string }[] = [];
  for (const doc of data ?? []) {
    if (hasHtmlContent(doc)) continue;
    for (const sig of doc.document_signatures ?? []) {
      const result = toAffectedRow(doc, sig);
      if ("row" in result) rows.push(result.row);
      else skipped.push(result.skipped);
    }
  }
  return { rows, skipped };
}

type DocRow = { id: string; name: string; updated_at: string | null };
type SigRow = {
  id: string;
  user_id: string;
  signed_at: string | null;
  legal_name: string | null;
  signature_image_path: string | null;
  signed_pdf_path: string | null;
  signed_html_content: string | null;
};

function toAffectedRow(
  doc: DocRow,
  sig: SigRow,
): { row: AffectedRow } | { skipped: { signatureId: string; reason: string } } {
  // Older rows can have missing labels or storage paths. Skip cleanly
  // rather than producing a PDF with "Invalid Date" or missing assets.
  if (!sig.signed_pdf_path || !sig.signature_image_path) {
    return { skipped: { signatureId: sig.id, reason: "missing storage path" } };
  }
  if (!sig.legal_name?.trim()) {
    return { skipped: { signatureId: sig.id, reason: "missing legal_name" } };
  }
  if (!sig.signed_at) {
    return { skipped: { signatureId: sig.id, reason: "missing signed_at" } };
  }
  return {
    row: {
      signatureId: sig.id,
      documentId: doc.id,
      documentName: doc.name,
      documentUpdatedAt: doc.updated_at ?? null,
      userId: sig.user_id,
      signedAt: sig.signed_at,
      legalName: sig.legal_name,
      signaturePngPath: sig.signature_image_path,
      signedPdfPath: sig.signed_pdf_path,
      signedHtmlContent: sig.signed_html_content?.trim() ? sig.signed_html_content : null,
    },
  };
}

async function loadSectionsByDocument(documentIds: string[]): Promise<Map<string, SectionRow[]>> {
  const byDoc = new Map<string, SectionRow[]>();
  if (documentIds.length === 0) return byDoc;

  const { data, error } = await supabase
    .from("contract_sections")
    .select("document_id, title, body_html, sort_order, updated_at")
    .in("document_id", documentIds)
    .order("sort_order", { ascending: true });
  if (error) throw error;

  for (const s of data ?? []) {
    const list = byDoc.get(s.document_id) ?? [];
    list.push(s);
    byDoc.set(s.document_id, list);
  }
  return byDoc;
}

async function loadLetterhead(): Promise<LetterheadConfig | null> {
  const { data, error } = await supabase
    .from("app_config")
    .select("camp_name, legal_entity, logo_path, address_lines, contract_footer_text")
    .eq("id", "default")
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

async function downloadSignaturePng(path: string): Promise<Buffer> {
  const { data, error } = await supabase.storage.from("signatures").download(path);
  if (error || !data) {
    throw new Error(`Could not download signature PNG at ${path}: ${error?.message ?? "unknown error"}`);
  }
  return Buffer.from(await data.arrayBuffer());
}

// Mirrors getSignedCopyUrl: paths starting with `signed/` live in the
// `documents` bucket; everything else lives in `signatures`. No current rows
// use the `signed/` prefix, but the regen script must respect it for any
// future migration that does.
function bucketForSignedPdfPath(path: string): "documents" | "signatures" {
  return path.startsWith("signed/") ? "documents" : "signatures";
}

async function uploadSignedPdf(path: string, bytes: Uint8Array): Promise<void> {
  const bucket = bucketForSignedPdfPath(path);
  const { error } = await supabase.storage.from(bucket).upload(path, Buffer.from(bytes), {
    contentType: "application/pdf",
    upsert: true,
  });
  if (error) {
    throw new Error(`Failed to upload regenerated PDF to ${bucket}/${path}: ${error.message}`);
  }
}

function formatSignedAtLabel(iso: string): string {
  // Reuse the runtime formatter so regenerated PDFs match what the live signing
  // path produces — pinned to the camp's home timezone, host-independent.
  return SIGNED_AT_LABEL_FORMATTER.format(new Date(iso));
}

interface RenderTemplate {
  campName: string;
  legalEntity: string;
  logoUrl: string | null;
  addressLines: string[];
  footerText: string | null;
}

type ProcessResult =
  | { status: "regenerated" }
  | { status: "skipped_no_sections" }
  | { status: "skipped_content_drift"; reason: string }
  | { status: "failed"; reason: string };

/**
 * Returns the most recent timestamp at which the document's signable content
 * changed — either the documents row itself or any of its contract_sections.
 * If we can't tell (no updated_at on either side), returns null and the caller
 * should treat that as "unknown drift" (safe default = skip).
 */
function latestContentChange(row: AffectedRow, sections: SectionRow[]): Date | null {
  const candidates: string[] = [];
  if (row.documentUpdatedAt) candidates.push(row.documentUpdatedAt);
  for (const s of sections) {
    if (s.updated_at) candidates.push(s.updated_at);
  }
  if (candidates.length === 0) return null;
  return new Date(Math.max(...candidates.map((t) => new Date(t).getTime())));
}

async function processSignature(
  row: AffectedRow,
  sectionsByDoc: Map<string, SectionRow[]>,
  template: RenderTemplate | null,
): Promise<ProcessResult> {
  try {
    let html = row.signedHtmlContent;

    if (!html) {
      if (!template) {
        return { status: "failed", reason: "legacy contract template was not loaded" };
      }

      const sections = sectionsByDoc.get(row.documentId) ?? [];
      if (sections.length === 0) {
        console.warn(`  ⚠ Skipping signature ${row.signatureId} — document ${row.documentId} has no sections`);
        return { status: "skipped_no_sections" };
      }

      // Legacy fallback for signatures created before signed_html_content
      // existed. Current mutable rows are only trusted when they have not drifted
      // since the original sign event, unless the operator explicitly overrides.
      if (!ALLOW_CONTENT_DRIFT) {
        const signedAt = new Date(row.signedAt);
        const contentChange = latestContentChange(row, sections);

        if (Number.isNaN(signedAt.getTime())) {
          const reason = `invalid signed_at ${row.signedAt}`;
          console.warn(`  ⚠ Skipping signature ${row.signatureId} — ${reason} (use --allow-content-drift to override)`);
          return { status: "skipped_content_drift", reason };
        }
        if (!contentChange) {
          const reason = "content timestamps unavailable";
          console.warn(`  ⚠ Skipping signature ${row.signatureId} — ${reason} (use --allow-content-drift to override)`);
          return { status: "skipped_content_drift", reason };
        }
        if (contentChange.getTime() > signedAt.getTime()) {
          const reason = `content edited at ${contentChange.toISOString()} after signed_at ${signedAt.toISOString()}`;
          console.warn(`  ⚠ Skipping signature ${row.signatureId} — ${reason} (use --allow-content-drift to override)`);
          return { status: "skipped_content_drift", reason };
        }
      }

      html = renderContractHtml({
        template,
        documentName: row.documentName,
        sections: sections.map((s, i) => ({
          id: `${row.documentId}-${i}`,
          title: s.title,
          bodyHtml: s.body_html,
          sortOrder: s.sort_order,
        })),
      });
    }

    if (DRY_RUN) {
      console.log(
        `  · Would regenerate sig=${row.signatureId} doc="${row.documentName}" user=${row.userId} signedAt=${row.signedAt}`,
      );
      return { status: "regenerated" };
    }

    const signaturePngBuffer = await downloadSignaturePng(row.signaturePngPath);
    const pdfBytes = await buildSignedPdf({
      documentName: row.documentName,
      htmlContent: html,
      filePath: null,
      externalUrl: null,
      signaturePngBuffer,
      legalName: row.legalName,
      signedAtLabel: formatSignedAtLabel(row.signedAt),
      // The original-content path doesn't need filesystem access — null is fine.
      downloadDocumentsFile: async () => {
        throw new Error("downloadDocumentsFile should not be called for section-based regeneration");
      },
    });

    await uploadSignedPdf(row.signedPdfPath, pdfBytes);
    console.log(`  ✓ Regenerated sig=${row.signatureId} doc="${row.documentName}" user=${row.userId}`);
    return { status: "regenerated" };
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    console.error(`  ✗ Failed sig=${row.signatureId}: ${reason}`);
    return { status: "failed", reason };
  }
}

async function main() {
  console.log(`▶ Regenerate section-based signed PDFs ${DRY_RUN ? "(DRY RUN)" : ""}`);
  if (ONLY_DOCUMENT_ID) console.log(`  Filter: document_id = ${ONLY_DOCUMENT_ID}`);

  const { rows: affected, skipped: preSkipped } = await findAffectedSignatures();
  console.log(`  Found ${affected.length} signature(s) on section-based documents`);
  if (preSkipped.length > 0) {
    console.warn(`  ⚠ Skipping ${preSkipped.length} signature(s) with missing label/storage data:`);
    for (const s of preSkipped) {
      console.warn(`    - sig=${s.signatureId} reason=${s.reason}`);
    }
  }

  if (affected.length === 0) {
    console.log("✓ Nothing to do");
    return;
  }

  const legacyRows = affected.filter((row) => !row.signedHtmlContent);
  const sectionsByDoc =
    legacyRows.length > 0
      ? await loadSectionsByDocument([...new Set(legacyRows.map((r) => r.documentId))])
      : new Map<string, SectionRow[]>();
  const letterhead = legacyRows.length > 0 ? await loadLetterhead() : null;
  const template: RenderTemplate | null =
    legacyRows.length > 0
      ? {
          campName: letterhead?.camp_name ?? "Waffles & House",
          legalEntity: letterhead?.legal_entity ?? "Waffles & House LLC",
          logoUrl: letterhead?.logo_path ?? null,
          addressLines: letterhead?.address_lines ?? [],
          footerText: letterhead?.contract_footer_text ?? null,
        }
      : null;

  let regenerated = 0;
  let skippedNoSections = 0;
  const driftSkipped: { signatureId: string; reason: string }[] = [];
  const failures: { signatureId: string; reason: string }[] = [];

  for (const row of affected) {
    const result = await processSignature(row, sectionsByDoc, template);
    switch (result.status) {
      case "regenerated":
        regenerated++;
        break;
      case "skipped_no_sections":
        skippedNoSections++;
        break;
      case "skipped_content_drift":
        driftSkipped.push({ signatureId: row.signatureId, reason: result.reason });
        break;
      case "failed":
        failures.push({ signatureId: row.signatureId, reason: result.reason });
        break;
    }
  }

  console.log("");
  console.log(`Summary:`);
  console.log(`  Regenerated:                  ${regenerated}`);
  console.log(`  Skipped (no sections):        ${skippedNoSections}`);
  console.log(`  Skipped (missing label/path): ${preSkipped.length}`);
  console.log(`  Skipped (content drift):      ${driftSkipped.length}`);
  console.log(`  Failed:                       ${failures.length}`);
  if (driftSkipped.length > 0) {
    console.log(`\nContent drift detected for ${driftSkipped.length} signature(s):`);
    for (const d of driftSkipped) console.log(`  - sig=${d.signatureId} ${d.reason}`);
    console.log(`To regenerate these anyway, re-run with --allow-content-drift.`);
  }
  if (failures.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error("Fatal:", e);
  process.exit(1);
});
