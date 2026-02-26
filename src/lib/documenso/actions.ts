"use server";

import { getDocumensoClient, getDocumensoHost } from "./client";

interface SigningRequest {
  token: string;
  documensoDocumentId: number;
  host: string;
}

/**
 * Create a Documenso document from a template and return the signing token.
 * The token is used by EmbedSignDocument to render the inline signing UI.
 */
export async function createSigningRequest(
  templateId: string,
  recipientTemplateId: number,
  signerEmail: string,
  signerName: string,
): Promise<SigningRequest> {
  const documenso = getDocumensoClient();

  const result = await documenso.templates.use({
    templateId: Number(templateId),
    recipients: [
      {
        id: recipientTemplateId,
        email: signerEmail,
        name: signerName,
      },
    ],
    distributeDocument: true,
    override: {
      distributionMethod: "NONE",
    },
  });

  const recipient = result.recipients[0];
  if (!recipient?.token) {
    throw new Error("Failed to create signing request: no recipient token returned");
  }

  return {
    token: recipient.token,
    documensoDocumentId: result.id,
    host: getDocumensoHost(),
  };
}

/**
 * Create a Documenso template from a PDF file.
 * Uploads the file and adds a signer recipient.
 * Field placement is done interactively via EmbedUpdateTemplate.
 */
export async function createDocumensoTemplate(
  title: string,
  fileContent: ArrayBuffer,
  fileName: string,
): Promise<{ templateId: number }> {
  const documenso = getDocumensoClient();

  const template = await documenso.templates.create({
    payload: { title },
    file: { fileName, content: new Uint8Array(fileContent) },
  });

  // Add a signer recipient (placeholder — replaced when signing request is created)
  await documenso.templates.recipients.create({
    templateId: template.id,
    recipient: {
      email: "signer@placeholder.wafflecamp.com",
      name: "Member",
      role: "SIGNER",
    },
  });

  return { templateId: template.id };
}

/**
 * Get a presign token for embedding Documenso components.
 * Used by EmbedUpdateTemplate to authenticate the embedded iframe.
 */
export async function getPresignToken(): Promise<{ token: string; host: string }> {
  const documenso = getDocumensoClient();

  const result = await documenso.embedding.embeddingPresignCreateEmbeddingPresignToken({
    expiresIn: 3600, // 1 hour
  });

  return {
    token: result.token,
    host: getDocumensoHost(),
  };
}

/**
 * Delete a Documenso template. Called when an admin deletes a document
 * that has a linked e-signature template.
 */
export async function deleteDocumensoTemplate(templateId: string): Promise<void> {
  const documenso = getDocumensoClient();
  await documenso.templates.delete({ templateId: Number(templateId) });
}

/**
 * Get the first recipient template ID for a given Documenso template.
 * This is needed to map the signer to the correct template role.
 */
export async function getTemplateRecipientId(templateId: string): Promise<number> {
  const documenso = getDocumensoClient();

  const template = await documenso.templates.get({
    templateId: Number(templateId),
  });

  const recipient = (template as unknown as { recipients?: Array<{ id: number }> }).recipients?.[0];
  if (!recipient) {
    throw new Error("Template has no recipients configured");
  }

  return recipient.id;
}
