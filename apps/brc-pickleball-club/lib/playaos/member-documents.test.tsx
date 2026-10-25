// @vitest-environment jsdom
import { setImmediate as nextSchedulerTurn } from "node:timers/promises";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemberDocumentHub } from "@playaos/ui-kit";
import type { PlayaOSClient } from "@playaos/api-client";
import { afterEach, expect, it, vi } from "vitest";
import { readMemberDocuments } from "./member-documents";

// This app disables Vitest globals, so RTL cannot register its automatic cleanup.
afterEach(async () => {
  await act(async () => {
    cleanup();
    await nextSchedulerTurn();
  });
});

it("projects published legacy waivers into visible agreements without changing canonical signature data", async () => {
  const waiver = {
    id: "waiver",
    name: "Club waiver",
    description: null,
    documentType: "waiver",
    deadline: null,
    filePath: null,
    externalUrl: null,
    htmlContent: "<p>Camp agreement</p>",
    isSigned: false,
    signatureId: null,
    signedAt: null,
  };
  const signedWaiver = {
    ...waiver,
    id: "signed-waiver",
    name: "Signed club waiver",
    isSigned: true,
    signatureId: "receipt",
    signedAt: "2026-01-01",
  };
  const memberPage = vi
    .fn()
    .mockResolvedValue({ defaultLegalName: "Ada", documents: [waiver, signedWaiver], pastYearGroups: [] });
  const page = await readMemberDocuments(
    { documents: { memberPage } } as unknown as Pick<PlayaOSClient, "documents">,
    2031,
  );
  expect(memberPage).toHaveBeenCalledWith({ year: 2031 });
  expect(page.documents[0]).toEqual({ ...waiver, documentType: "required" });
  expect(page.documents[1]).toEqual({ ...signedWaiver, documentType: "required" });
  expect(waiver.documentType).toBe("waiver");
  render(
    <MemberDocumentHub
      page={page}
      loadPage={vi.fn()}
      actions={{ sign: vi.fn(), getDownloadUrl: vi.fn(), getDownloadAttachmentUrl: vi.fn(), getSignedCopyUrl: vi.fn() }}
    />,
  );
  expect(screen.getByRole("heading", { name: "Club waiver" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Sign Now" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Download signed copy of Signed club waiver" })).toBeTruthy();
});
