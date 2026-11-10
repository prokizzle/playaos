// @vitest-environment jsdom
import { setImmediate as nextSchedulerTurn } from "node:timers/promises";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MemberDocumentHubProps } from "@playaos/ui-kit";
const { hub, load, refresh, sign, source, attachment, receipt } = vi.hoisted(() => ({
  hub: vi.fn(),
  load: vi.fn(),
  refresh: vi.fn(),
  sign: vi.fn(),
  source: vi.fn(),
  attachment: vi.fn(),
  receipt: vi.fn(),
}));
vi.mock("@playaos/ui-kit", () => ({
  MemberDocumentHub: (props: unknown) => {
    hub(props);
    return null;
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("../actions", () => ({
  loadDocuments: load,
  signDocument: sign,
  getDocumentSourceUrl: source,
  getDocumentAttachmentUrl: attachment,
  getSignedDocumentUrl: receipt,
}));
import { MemberDocuments } from "./MemberDocuments";
const page = { defaultLegalName: "Ada", documents: [], pastYearGroups: [], eventId: null };
beforeEach(() => {
  vi.clearAllMocks();
});
// This app disables Vitest globals, so RTL cannot register its automatic cleanup.
afterEach(async () => {
  await act(async () => {
    cleanup();
    await nextSchedulerTurn();
  });
});

it("wires shared signing and receipt actions while preserving canonical data and local refresh", async () => {
  render(<MemberDocuments page={page} />);
  const props = hub.mock.calls.at(-1)?.[0] as MemberDocumentHubProps;
  expect(props.page).toBe(page);
  expect(props.actions).toEqual({
    sign,
    getDownloadUrl: source,
    getDownloadAttachmentUrl: attachment,
    getSignedCopyUrl: receipt,
  });
  load.mockResolvedValue({ success: true, data: page });
  expect(await props.loadPage()).toBe(page);
  props.onRefresh?.();
  expect(refresh).toHaveBeenCalledOnce();
});
it("rejects canonical read failures instead of resolving unsigned data or repeating a signature write", async () => {
  render(<MemberDocuments page={page} />);
  const props = hub.mock.calls.at(-1)?.[0] as MemberDocumentHubProps;
  load.mockResolvedValue({ success: false, error: "Status unavailable" });
  await expect(props.loadPage()).rejects.toThrow("Status unavailable");
  expect(sign).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});
