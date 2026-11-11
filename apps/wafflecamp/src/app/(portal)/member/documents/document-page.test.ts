import { beforeEach, expect, it, vi } from "vitest";

const { requireMember, getMemberPage } = vi.hoisted(() => ({
  requireMember: vi.fn(),
  getMemberPage: vi.fn(),
}));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosMember: requireMember }));
vi.mock("@/lib/analytics", () => ({ EVENTS: {}, track: vi.fn() }));
vi.mock("@/lib/cache", () => ({ invalidate: {} }));

import { loadMemberDocumentPage } from "./actions";

beforeEach(() => {
  requireMember.mockReset();
  getMemberPage.mockReset();
  requireMember.mockResolvedValue({ member: { id: "verified-profile" }, domains: { documents: { getMemberPage } } });
});

it("loads verified self documents and retains signing evidence, HTML and historical resources", async () => {
  getMemberPage.mockResolvedValue({
    defaultLegalName: "Ada Member",
    requiredDocuments: [
      {
        id: "agreement",
        name: "Agreement",
        description: null,
        document_type: "required",
        deadline: null,
        file_path: null,
        external_url: null,
        html_content: "<p>Current published terms</p>",
        is_signed: false,
        signed_at: null,
        signature_id: "prior-version-signature",
      },
    ],
    resourceDocuments: [
      {
        id: "manual",
        name: "Manual",
        description: "Camp guide",
        document_type: "resource",
        deadline: null,
        file_path: "org/manual.pdf",
        html_content: null,
        is_signed: false,
        signed_at: null,
        signature_id: null,
      },
    ],
    pastYearGroups: [
      {
        year: 2025,
        documents: [
          {
            id: "old",
            name: "Old guide",
            description: null,
            file_path: null,
            external_url: "https://example.com/old",
            html_content: null,
            event_id: "ev-2025",
            event_name: "Burn 2025",
          },
        ],
      },
    ],
  });
  const page = await loadMemberDocumentPage();
  expect(getMemberPage).toHaveBeenCalledWith(expect.any(Number), "verified-profile");
  expect(page.documents[0]).toMatchObject({
    documentType: "required",
    htmlContent: "<p>Current published terms</p>",
    isSigned: false,
    signatureId: "prior-version-signature",
  });
  expect(page.documents[1]).toMatchObject({ filePath: "org/manual.pdf", externalUrl: null });
  expect(page.pastYearGroups[0]?.documents[0]).toMatchObject({
    externalUrl: "https://example.com/old",
    htmlContent: null,
    eventId: "ev-2025",
    eventName: "Burn 2025",
  });
});

it("fails closed before reading documents when membership cannot be resolved", async () => {
  requireMember.mockRejectedValue(new Error("Unauthenticated"));
  await expect(loadMemberDocumentPage()).rejects.toThrow("Unauthenticated");
  expect(getMemberPage).not.toHaveBeenCalled();
});

it("keeps unavailable document reads as errors instead of empty successful pages", async () => {
  getMemberPage.mockRejectedValue(new Error("API unavailable"));
  await expect(loadMemberDocumentPage()).rejects.toThrow("API unavailable");
});
