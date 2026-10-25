import "server-only";

import type { PlayaOSClient } from "@playaos/api-client";

/** The API owns publication, current signature state, historical resources and signing eligibility. */
export async function readMemberDocuments(client: Pick<PlayaOSClient, "documents">, year: number) {
  const page = await client.documents.memberPage({ year });
  return {
    ...page,
    // Legacy waivers are published agreements in the same API-owned document/signature store.
    // This presentation alias preserves their canonical IDs and status; signing is rechecked by the API.
    documents: page.documents.map((document) =>
      document.documentType === "waiver" ? { ...document, documentType: "required" } : document,
    ),
  };
}
