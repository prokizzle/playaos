import type { DocumentsDomain } from "@/lib/playaos";

/**
 * The member documents page the API serves this member. `GET /api/member/documents` lists it, and a
 * `POST /api/member/documents/sign` with no `eventId` signs in its scope, so both read the scope the
 * same way. On the PlayaOS backend the API resolves the scope (the active camp year) and the year
 * argument is ignored. Only the frozen legacy backend reads it, and it keys on the server clock year
 * like the rest of the legacy gates (`lib/gates/server.ts`).
 */
export function loadMemberDocumentPage(documents: Pick<DocumentsDomain, "getMemberPage">, memberId: string) {
  return documents.getMemberPage(new Date().getFullYear(), memberId);
}
