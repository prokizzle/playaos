/**
 * Migrate Signed PDFs from Documenso to Supabase Storage
 *
 * ╔══════════════════════════════════════════════════════════════════════════╗
 * ║  WARNING: Run this script while legacy Documenso data is still         ║
 * ║  available and the Documenso API remains accessible.                   ║
 * ║                                                                         ║
 * ║  This script queries legacy Documenso identifiers from                  ║
 * ║  `document_signatures` to locate and download signed PDFs from the      ║
 * ║  Documenso API. Run it before any future cleanup removes those          ║
 * ║  identifiers or before Documenso API access is decommissioned.          ║
 * ║                                                                         ║
 * ║  Migration 00229, as currently written, preserves                       ║
 * ║  `document_signatures.documenso_document_id`, so this script may run    ║
 * ║  either before or after applying migration 00229.                       ║
 * ╚══════════════════════════════════════════════════════════════════════════╝
 *
 * Downloads all signed PDFs from the Documenso API and uploads them
 * to the "documents" Supabase storage bucket, then updates the
 * document_signatures.signed_pdf_path column.
 *
 * Prerequisites:
 *   - DOCUMENSO_API_KEY and DOCUMENSO_HOST env vars must be set
 *   - SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY env vars must be set
 *   - The Documenso API must still be accessible
 *
 * Usage:
 *   npx tsx scripts/migrate-documenso-pdfs.ts              # Full migration
 *   npx tsx scripts/migrate-documenso-pdfs.ts --dry-run    # Preview only
 */

import { config } from "dotenv";

config({ path: process.env.ENV_FILE || ".env.local" });

import { createClient } from "@supabase/supabase-js";

const DRY_RUN = process.argv.includes("--dry-run");

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const documensoApiKey = process.env.DOCUMENSO_API_KEY;
const documensoHost = process.env.DOCUMENSO_HOST?.replace(/\/+$/, "");

if (!supabaseUrl || !supabaseKey) {
  console.error("ERROR: NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY must be set");
  process.exit(1);
}

if (!documensoApiKey || !documensoHost) {
  console.error("ERROR: DOCUMENSO_API_KEY and DOCUMENSO_HOST must be set");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false },
});

/**
 * Download a signed PDF from the Documenso API v2.
 * Endpoint: GET {host}/api/v2/documents/{documentId}/download?version=signed
 * Header:   Authorization: Bearer {apiKey}
 */
async function downloadSignedPdf(documentId: string): Promise<ArrayBuffer | null> {
  const url = `${documensoHost}/api/v2/documents/${documentId}/download?version=signed`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${documensoApiKey}`,
    },
  });

  if (!response.ok) {
    if (response.status === 404) {
      return null;
    }
    throw new Error(`Documenso API returned ${response.status}: ${response.statusText}`);
  }

  return response.arrayBuffer();
}

async function main() {
  console.log(`\n=== Documenso PDF Migration ${DRY_RUN ? "(DRY RUN)" : ""} ===\n`);

  const { data: signatures, error: fetchError } = await supabase
    .from("document_signatures")
    .select("id, document_id, user_id, documenso_document_id, signed_pdf_path")
    .not("documenso_document_id", "is", null)
    .is("signed_pdf_path", null);

  if (fetchError) {
    console.error("ERROR fetching signatures:", fetchError.message);
    process.exit(1);
  }

  if (!signatures || signatures.length === 0) {
    console.log("No signed PDFs to migrate. All records already have signed_pdf_path or no Documenso references.");
    return;
  }

  console.log(`Found ${signatures.length} signature(s) with Documenso PDFs to migrate.\n`);

  let migrated = 0;
  let failed = 0;

  for (const sig of signatures) {
    const docId = sig.documenso_document_id;
    if (!docId) continue;

    if (!sig.document_id || !sig.user_id) {
      console.error(`  SKIP: Missing document_id or user_id for signature ${sig.id}`);
      failed++;
      continue;
    }

    const storagePath = `signed-pdf/${sig.document_id}/${sig.user_id}.pdf`;

    if (DRY_RUN) {
      console.log(`[DRY RUN] Would migrate: signature=${sig.id} documenso_doc=${docId} -> storage=${storagePath}`);
      migrated++;
      continue;
    }

    try {
      console.log(`  Downloading Documenso document ${docId}...`);
      const pdfData = await downloadSignedPdf(String(docId));

      if (!pdfData || pdfData.byteLength === 0) {
        console.log(`  SKIP: No signed PDF data for document ${docId}`);
        failed++;
        continue;
      }

      console.log(`  Uploading to storage: ${storagePath} (${(pdfData.byteLength / 1024).toFixed(1)} KB)`);
      const { error: uploadError } = await supabase.storage.from("documents").upload(storagePath, pdfData, {
        contentType: "application/pdf",
        upsert: true,
      });

      if (uploadError) {
        console.error(`  ERROR uploading to storage: ${uploadError.message}`);
        failed++;
        continue;
      }

      const { error: updateError } = await supabase
        .from("document_signatures")
        .update({ signed_pdf_path: storagePath })
        .eq("id", sig.id);

      if (updateError) {
        console.error(`  ERROR updating signature record: ${updateError.message}`);
        failed++;
        continue;
      }

      console.log(`  OK: Migrated signature ${sig.id}`);
      migrated++;
    } catch (err) {
      console.error(`  ERROR: Failed to migrate Documenso doc ${docId}:`, err instanceof Error ? err.message : err);
      failed++;
    }
  }

  console.log("\n=== Migration Complete ===");
  console.log(`  Migrated: ${migrated}`);
  console.log(`  Failed:    ${failed}`);
  console.log(`  Total:     ${signatures.length}\n`);

  if (!DRY_RUN && failed > 0) {
    console.log("Re-run the script to retry failed migrations.\n");
  }

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
