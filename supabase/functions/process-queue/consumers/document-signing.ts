import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { PDFDocument, StandardFonts, rgb } from "https://esm.sh/pdf-lib@1.17.1";

interface DocumentSigningMessage {
  signatureId: string;
  documentId: string;
  profileId: string;
  orgId: string;
  signatureImagePath: string;
  signerName: string;
  ipAddress: string;
  signedAt: string;
}

interface DocumentRow {
  file_path: string | null;
  content: Record<string, unknown> | null;
  source: "uploaded" | "generated";
}

interface WaiverSection {
  heading: string;
  body: string;
}

interface WaiverContent {
  title: string;
  sections: WaiverSection[];
}

async function generateWaiverPdf(content: WaiverContent): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 60;
  const lineHeight = 16;
  const maxWidth = pageWidth - margin * 2;

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  page.drawText(content.title, { x: margin, y, size: 20, font: boldFont, color: rgb(0, 0, 0) });
  y -= 36;

  for (const section of content.sections) {
    if (y < margin + 120) {
      page = doc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }

    page.drawText(section.heading, { x: margin, y, size: 14, font: boldFont, color: rgb(0, 0, 0) });
    y -= 24;

    const words = section.body.split(" ");
    let line = "";
    for (const word of words) {
      const testLine = line ? `${line} ${word}` : word;
      const textWidth = font.widthOfTextAtSize(testLine, 11);
      if (textWidth > maxWidth && line) {
        page.drawText(line, { x: margin, y, size: 11, font, color: rgb(0.15, 0.15, 0.15) });
        y -= lineHeight;
        line = word;
        if (y < margin + 100) {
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
    y -= 16;
  }

  return doc.save();
}

async function overlaySignature(
  sourcePdfBytes: Uint8Array,
  signatureBytes: Uint8Array,
  signerName: string,
  signedAt: string,
  ipAddress: string,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(sourcePdfBytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

  const signatureImage = await doc.embedPng(signatureBytes);

  const pages = doc.getPages();
  if (pages.length === 0) {
    throw new Error("Source PDF has no pages");
  }
  const page = pages[pages.length - 1];

  const sigBlockY = 80;
  const sigWidth = 200;
  const sigHeight = (signatureImage.height / signatureImage.width) * sigWidth;

  page.drawImage(signatureImage, {
    x: 60,
    y: sigBlockY + 20,
    width: sigWidth,
    height: Math.min(sigHeight, 60),
  });

  page.drawLine({
    start: { x: 60, y: sigBlockY + 16 },
    end: { x: 300, y: sigBlockY + 16 },
    thickness: 1,
    color: rgb(0, 0, 0),
  });

  page.drawText(signerName, {
    x: 60,
    y: sigBlockY,
    size: 10,
    font: boldFont,
    color: rgb(0, 0, 0),
  });

  const timestamp = new Date(signedAt).toLocaleString("en-US", {
    dateStyle: "long",
    timeStyle: "short",
  });
  page.drawText(`Signed: ${timestamp}  |  IP: ${ipAddress}`, {
    x: 60,
    y: sigBlockY - 14,
    size: 8,
    font,
    color: rgb(0.4, 0.4, 0.4),
  });

  return doc.save();
}

/** Process a single document-signing queue message by generating a signed PDF. */
export async function processDocumentSigningMessage(message: Record<string, unknown>): Promise<void> {
  const { signatureId, documentId, profileId, orgId, signatureImagePath, signerName, ipAddress, signedAt } =
    message as unknown as DocumentSigningMessage;

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);

  // Fetch document row
  const { data: document, error: docError } = await supabase
    .from("documents")
    .select("file_path, content, source")
    .eq("id", documentId)
    .eq("org_id", orgId)
    .single<DocumentRow>();

  if (docError || !document) {
    throw new Error(`Failed to fetch document ${documentId}: ${docError?.message ?? "not found"}`);
  }

  // Build source PDF bytes
  let sourcePdfBytes: Uint8Array;

  if (document.source === "uploaded" && document.file_path) {
    const { data: fileData, error: downloadError } = await supabase.storage
      .from("documents")
      .download(document.file_path);

    if (downloadError || !fileData) {
      throw new Error(`Failed to download source PDF from ${document.file_path}: ${downloadError?.message ?? "no data"}`);
    }

    sourcePdfBytes = new Uint8Array(await fileData.arrayBuffer());
  } else if (document.source === "generated" && document.content) {
    const content = document.content as unknown as WaiverContent;
    if (!content.title || !Array.isArray(content.sections)) {
      throw new Error(`Document ${documentId} has invalid content structure for PDF generation`);
    }
    sourcePdfBytes = await generateWaiverPdf(content);
  } else {
    throw new Error(
      `Document ${documentId} has source="${document.source}" but no usable file_path or content`,
    );
  }

  // Download signature PNG from storage
  const { data: sigData, error: sigError } = await supabase.storage
    .from("documents")
    .download(signatureImagePath);

  if (sigError || !sigData) {
    throw new Error(`Failed to download signature image from ${signatureImagePath}: ${sigError?.message ?? "no data"}`);
  }

  const signatureBytes = new Uint8Array(await sigData.arrayBuffer());

  // Overlay signature onto source PDF
  const signedPdfBytes = await overlaySignature(sourcePdfBytes, signatureBytes, signerName, signedAt, ipAddress);

  // Upload signed PDF to storage
  const signedPdfPath = `${orgId}/signed-documents/${profileId}/${documentId}.pdf`;

  const { error: uploadError } = await supabase.storage
    .from("documents")
    .upload(signedPdfPath, signedPdfBytes, {
      contentType: "application/pdf",
      upsert: true,
    });

  if (uploadError) {
    throw new Error(`Failed to upload signed PDF to ${signedPdfPath}: ${uploadError.message}`);
  }

  // Update document_signatures row with signed_pdf_path
  const { error: updateError } = await supabase
    .from("document_signatures")
    .update({ signed_pdf_path: signedPdfPath })
    .eq("id", signatureId);

  if (updateError) {
    throw new Error(`Failed to update document_signatures row ${signatureId}: ${updateError.message}`);
  }
}
