import type { MemberDocumentPage } from "@playaos/api-client";
import { render } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@playaos/ui-kit", () => ({ MemberDocumentHub: vi.fn(() => <div>Shared documents</div>) }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("./document-file-preview", () => ({ DocumentFilePreview: () => <div>Camp file renderer</div> }));
vi.mock("./actions", () => ({
  getDocumentDownloadUrl: vi.fn(),
  getDocumentAttachmentUrl: vi.fn(),
  getSignedCopyUrl: vi.fn(),
  signDocument: vi.fn(),
}));

import { MemberDocumentHub } from "@playaos/ui-kit";

import { logError } from "@/lib/errors/logger";

import { signDocument } from "./actions";
import { DocumentHub } from "./document-hub";

beforeEach(() => vi.clearAllMocks());

it("wires the shared hub to authenticated document actions and host gate refresh", () => {
  const page: MemberDocumentPage = { defaultLegalName: "Ada Member", documents: [], pastYearGroups: [], eventId: null };
  // The page binds the reload to the scope it rendered for; the hub passes it through unchanged.
  const loadPage = vi.fn();
  render(<DocumentHub page={page} loadPage={loadPage} />);
  const props = vi.mocked(MemberDocumentHub).mock.calls.at(-1)?.[0];
  expect(props?.page).toBe(page);
  expect(props?.loadPage).toBe(loadPage);
  expect(props?.onError).toBe(logError);
  props?.onRefresh?.();
  expect(refresh).toHaveBeenCalledOnce();
});

it("signs in the event the page resolved to (#2364 review)", async () => {
  const page: MemberDocumentPage = {
    defaultLegalName: "Ada Member",
    documents: [],
    pastYearGroups: [],
    eventId: "11111111-1111-4111-8111-111111111111",
  };
  render(<DocumentHub page={page} loadPage={vi.fn()} />);
  const props = vi.mocked(MemberDocumentHub).mock.calls.at(-1)?.[0];
  await props?.actions.sign("doc-1", "data:image/png;base64,aA==", "Ada Member");
  expect(signDocument).toHaveBeenCalledWith(
    "doc-1",
    "data:image/png;base64,aA==",
    "Ada Member",
    "11111111-1111-4111-8111-111111111111",
  );
});
