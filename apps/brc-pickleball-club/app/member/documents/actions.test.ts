import { ApiClientError } from "@playaos/api-client";
import { beforeEach, expect, it, vi } from "vitest";

const { session, year, page, source, signed, sign, capture } = vi.hoisted(() => ({
  session: vi.fn(),
  year: vi.fn(),
  page: vi.fn(),
  source: vi.fn(),
  signed: vi.fn(),
  sign: vi.fn(),
  capture: vi.fn(),
}));
vi.mock("@/lib/playaos/request-audit", () => ({
  readRequestAudit: vi.fn().mockResolvedValue({ ipAddress: "203.0.113.1", userAgent: "Browser" }),
}));
vi.mock("@/lib/playaos/session", () => ({ getMemberSession: session }));
vi.mock("@/lib/playaos/member-context", () => ({
  readMemberCampYear: year,
  MemberCampYearUnavailableError: class extends Error {},
}));
vi.mock("@sentry/nextjs", () => ({ captureException: capture }));
import {
  loadDocuments,
  getDocumentSourceUrl,
  getDocumentAttachmentUrl,
  getSignedDocumentUrl,
  signDocument,
} from "./actions";
import { MemberCampYearUnavailableError } from "@/lib/playaos/member-context";
const documentId = "11111111-1111-4111-8111-111111111111";
const signatureId = "22222222-2222-4222-8222-222222222222";
const agreement = {
  id: documentId,
  name: "Camp agreement",
  description: null,
  documentType: "required",
  deadline: null,
  filePath: null,
  externalUrl: null,
  htmlContent: "<p>Agreement</p>",
  isSigned: false,
  signatureId: null,
  signedAt: null,
};
const data = { defaultLegalName: "Ada", documents: [agreement], pastYearGroups: [], eventId: null };
beforeEach(() => {
  for (const mock of [session, year, page, source, signed, sign, capture]) mock.mockReset();
  session.mockResolvedValue({
    claims: { profileId: "verified", orgId: "camp" },
    client: {
      documents: { memberPage: page, sourceDownloadUrl: source, signatureDownloadUrl: signed, sign },
    },
  });
  year.mockResolvedValue(2031);
  page.mockResolvedValue(data);
  sign.mockResolvedValue({ id: signatureId });
  source.mockResolvedValue({ url: "https://example.test/source" });
  signed.mockResolvedValue({ url: "https://example.test/signed", fileName: "agreement.pdf" });
});
it("reads canonical documents through the guarded client and configured camp year", async () => {
  expect(await loadDocuments()).toEqual({ success: true, data });
  expect(page).toHaveBeenCalledExactlyOnceWith({ year: 2031 });
});
it("does not replace unavailable document/signature state with empty or unsigned records", async () => {
  page.mockRejectedValue(new Error("Upstream unavailable"));
  expect(await loadDocuments()).toMatchObject({ success: false });
  expect(capture).toHaveBeenCalledOnce();
});
it("requires a fresh member guard independently for every read, download and signing action", async () => {
  session.mockResolvedValue(null);
  for (const operation of [
    loadDocuments,
    () => getDocumentSourceUrl("file"),
    () => getDocumentAttachmentUrl("file"),
    () => getSignedDocumentUrl(signatureId),
    () => signDocument(documentId, "data:image/png;base64,drawn", "Ada"),
  ]) {
    expect(await operation()).toMatchObject({ success: false });
  }
  expect(session).toHaveBeenCalledTimes(5);
  for (const mock of [page, source, signed, sign]) expect(mock).not.toHaveBeenCalled();
});
it("signs only through the acting member endpoint without an application ID and returns the receipt ID", async () => {
  expect(await signDocument(documentId, "data:image/png;base64,drawn", " Ada ")).toEqual({
    success: true,
    data: { signatureId },
  });
  expect(year).toHaveBeenCalledOnce();
  expect(page).toHaveBeenCalledExactlyOnceWith({ year: 2031 });
  expect(page.mock.invocationCallOrder[0]).toBeLessThan(sign.mock.invocationCallOrder[0]);
  expect(sign).toHaveBeenCalledExactlyOnceWith(documentId, {
    signature: { dataUrl: "data:image/png;base64,drawn", type: "drawn", signerName: "Ada" },
    strict: true,
    audit: { ipAddress: "203.0.113.1", userAgent: "Browser" },
  });
});
it("signs in the event the member's page resolved to (#2364 review)", async () => {
  page.mockResolvedValue({ ...data, eventId: "11111111-1111-4111-8111-111111111111" });
  expect(await signDocument(documentId, "data:image/png;base64,drawn", "Ada")).toMatchObject({ success: true });
  expect(sign).toHaveBeenCalledWith(documentId, expect.objectContaining({ eventId: "11111111-1111-4111-8111-111111111111" }));
});
it("keeps API publication/ownership/duplicate rejection authoritative", async () => {
  sign.mockRejectedValue(new ApiClientError(409, "already_signed", "Already signed"));
  expect(await signDocument(documentId, "data:image/png;base64,drawn", "Ada")).toMatchObject({ success: false });
  expect(sign).toHaveBeenCalledOnce();
});
it("uses authorized source, attachment and signature receipt operations", async () => {
  await getDocumentSourceUrl("camp/path.pdf");
  await getDocumentAttachmentUrl("camp/path.pdf");
  expect(source.mock.calls).toEqual([[{ filePath: "camp/path.pdf" }], [{ filePath: "camp/path.pdf", download: true }]]);
  await getSignedDocumentUrl(signatureId);
  expect(signed).toHaveBeenCalledWith(signatureId);
});
it("does not issue a signing or receipt request for malformed identifiers/signatures", async () => {
  expect(await signDocument("other", "not-a-signature", "")).toMatchObject({ success: false });
  expect(await getSignedDocumentUrl("foreign/path")).toMatchObject({ success: false });
  expect(sign).not.toHaveBeenCalled();
  expect(signed).not.toHaveBeenCalled();
});
it("returns serializable failure when identity verification is unavailable", async () => {
  session.mockRejectedValue(new Error("Identity unavailable"));
  expect(await loadDocuments()).toMatchObject({ success: false });
  expect(page).not.toHaveBeenCalled();
});

it("keeps missing configured camp year unavailable without a calendar fallback or exception noise", async () => {
  year.mockRejectedValue(new MemberCampYearUnavailableError());
  expect(await loadDocuments()).toMatchObject({ success: false, error: expect.stringContaining("unavailable") });
  expect(page).not.toHaveBeenCalled();
  expect(capture).not.toHaveBeenCalled();
});

it("rejects an old agreement after the configured camp year rolls over", async () => {
  expect(await loadDocuments()).toMatchObject({ success: true });
  year.mockResolvedValue(2032);
  page.mockResolvedValue({ ...data, documents: [{ ...agreement, id: "33333333-3333-4333-8333-333333333333" }] });
  expect(await signDocument(documentId, "data:image/png;base64,drawn", "Ada")).toMatchObject({
    success: false,
    error: expect.stringContaining("Refresh documents"),
  });
  expect(page).toHaveBeenLastCalledWith({ year: 2032 });
  expect(sign).not.toHaveBeenCalled();
  expect(capture).not.toHaveBeenCalled();
});
it.each([{ documentType: "resource" }, { isSigned: true, signatureId }])(
  "rejects current documents that are not unsigned required agreements: %o",
  async (changes) => {
    page.mockResolvedValue({ ...data, documents: [{ ...agreement, ...changes }] });
    expect(await signDocument(documentId, "data:image/png;base64,drawn", "Ada")).toMatchObject({ success: false });
    expect(sign).not.toHaveBeenCalled();
  },
);
it("retains legacy waiver signing through the current published member-page projection", async () => {
  page.mockResolvedValue({ ...data, documents: [{ ...agreement, documentType: "waiver" }] });
  expect(await signDocument(documentId, "data:image/png;base64,drawn", "Ada")).toMatchObject({ success: true });
  expect(sign).toHaveBeenCalledOnce();
});
it("does not sign when current configured-year membership cannot be established", async () => {
  page.mockRejectedValue(new Error("Document state unavailable"));
  expect(await signDocument(documentId, "data:image/png;base64,drawn", "Ada")).toMatchObject({ success: false });
  expect(sign).not.toHaveBeenCalled();
});
