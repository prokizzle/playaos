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
  loadMemberDocumentPage: vi.fn(),
}));

import { MemberDocumentHub } from "@playaos/ui-kit";

import { logError } from "@/lib/errors/logger";

import { loadMemberDocumentPage, signDocument } from "./actions";
import { DocumentHub } from "./document-hub";

beforeEach(() => vi.clearAllMocks());

it("wires the shared hub to authenticated document actions and host gate refresh", () => {
  const page: MemberDocumentPage = { defaultLegalName: "Ada Member", documents: [], pastYearGroups: [] };
  render(<DocumentHub page={page} />);
  const props = vi.mocked(MemberDocumentHub).mock.calls.at(-1)?.[0];
  expect(props?.page).toBe(page);
  expect(props?.loadPage).toBe(loadMemberDocumentPage);
  expect(props?.actions.sign).toBe(signDocument);
  expect(props?.onError).toBe(logError);
  props?.onRefresh?.();
  expect(refresh).toHaveBeenCalledOnce();
});
