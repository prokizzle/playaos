import type { ReactElement, ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockHasAllScopes, mockGetToken, mockListFiles, mockGetFilePath } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAllScopes: vi.fn(),
  mockGetToken: vi.fn(),
  mockListFiles: vi.fn(),
  mockGetFilePath: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/portal-data/google/scopes", () => ({ hasAllScopes: mockHasAllScopes }));

vi.mock("@playa-os/portal-data/google/tokens", () => ({ getValidGoogleAccessToken: mockGetToken }));

vi.mock("@playa-os/portal-data/google/drive", () => ({
  listFiles: mockListFiles,
  getFilePath: mockGetFilePath,
}));

const BROWSER_TAG = Symbol("drive-browser");

vi.mock("./drive-browser", () => ({
  DriveBrowser: Object.assign(() => null, { __tag: BROWSER_TAG }),
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

const { default: AdminDrivePage } = await import("./page");

function findByTag(node: unknown, tag: symbol): ReactElement | null {
  if (!node || typeof node !== "object") return null;
  const el = node as ReactElement & { type?: { __tag?: symbol } };
  if (el.type && (el.type as { __tag?: symbol }).__tag === tag) return el;
  const children = (el.props as { children?: unknown })?.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      const hit = findByTag(child, tag);
      if (hit) return hit;
    }
  } else if (children) {
    return findByTag(children, tag);
  }
  return null;
}

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") {
    const el = node as { props?: { children?: unknown } };
    return collectText(el.props?.children);
  }
  return "";
}

describe("admin drive page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ userId: "user-1", orgId: "org-1" });
    mockHasAllScopes.mockResolvedValue(true);
    mockGetToken.mockResolvedValue("token-1");
    mockListFiles.mockResolvedValue([]);
    mockGetFilePath.mockResolvedValue([]);
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await AdminDrivePage({ searchParams: Promise.resolve({}) });
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("calls requireAdminContext BEFORE hasAllScopes (ordering)", async () => {
    await AdminDrivePage({ searchParams: Promise.resolve({}) });
    const ctxOrder = mockRequireAdminContext.mock.invocationCallOrder[0];
    const scopesOrder = mockHasAllScopes.mock.invocationCallOrder[0];
    expect(ctxOrder).toBeLessThan(scopesOrder);
  });

  it("renders DriveBrowser when Drive scopes are connected", async () => {
    mockHasAllScopes.mockResolvedValueOnce(true);
    const tree = await AdminDrivePage({ searchParams: Promise.resolve({}) });
    expect(findByTag(tree, BROWSER_TAG)).not.toBeNull();
  });

  it("renders not-connected branch when scopes are missing", async () => {
    mockHasAllScopes.mockResolvedValueOnce(false);
    const tree = await AdminDrivePage({ searchParams: Promise.resolve({}) });
    expect(findByTag(tree, BROWSER_TAG)).toBeNull();
    expect(collectText(tree)).toContain("Google Drive is not connected.");
    expect(mockGetToken).not.toHaveBeenCalled();
  });

  it("fetches breadcrumbs only when a folder param is present", async () => {
    await AdminDrivePage({ searchParams: Promise.resolve({}) });
    expect(mockGetFilePath).not.toHaveBeenCalled();

    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ userId: "user-1", orgId: "org-1" });
    mockHasAllScopes.mockResolvedValue(true);
    mockGetToken.mockResolvedValue("token-1");
    mockListFiles.mockResolvedValue([]);
    mockGetFilePath.mockResolvedValue([{ id: "f1", name: "Subfolder" }]);

    await AdminDrivePage({ searchParams: Promise.resolve({ folder: "f1" }) });
    expect(mockGetFilePath).toHaveBeenCalledWith("token-1", "f1");
  });
});
