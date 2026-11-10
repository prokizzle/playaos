import type { ReactNode } from "react";

import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The admin documents page lists, uploads and creates in the request's event scope, never the
 * clock year (ADR-132, playa-0i3qp.11.14). Two events in one year are the case a year cannot
 * tell apart: the page must ask for an event, and a selected one keeps its own documents.
 */
const h = vi.hoisted(() => ({
  getRequestEventScope: vi.fn(),
  scopeUnavailable: vi.fn(() => null),
  uploadDialog: vi.fn(() => null),
  createDocument: vi.fn(),
  requireFeature: vi.fn(),
  where: [] as unknown[],
}));

vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.requireFeature }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
vi.mock("@/lib/delegated-event-scope", () => ({ delegatedScopeActor: (context: unknown) => context }));
// The real eventScopeToken binds the create action; only the scope lookup is mocked.
vi.mock("@/lib/request-event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/request-event-scope")>()),
  getRequestEventScope: h.getRequestEventScope,
}));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: h.scopeUnavailable }));
vi.mock("./actions", () => ({
  createDocument: h.createDocument,
  deleteDocument: vi.fn(),
  getDocumentDownloadUrl: vi.fn(),
  toggleDocumentActive: vi.fn(),
}));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));
vi.mock("./documents-table", () => ({ DocumentsTable: () => null }));
vi.mock("./upload-document-dialog", () => ({ UploadDocumentDialog: h.uploadDialog }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn((condition: unknown) => {
          h.where.push(condition);
          // The documents query orders; the member count resolves directly.
          return Object.assign(Promise.resolve([{ count: 0 }]), { orderBy: vi.fn().mockResolvedValue([]) });
        }),
      })),
    })),
  },
}));

const { default: AdminDocumentsPage } = await import("./page");

const dialect = new PgDialect();

type Node = { type: unknown; props: { children?: unknown; [key: string]: unknown } };

/** The props of the first element of `type` in a rendered server-component tree. */
function propsOf(tree: unknown, type: unknown): Record<string, unknown> | undefined {
  if (!tree || typeof tree !== "object") return undefined;
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = propsOf(child, type);
      if (found) return found;
    }
    return undefined;
  }
  const node = tree as Node;
  if (node.type === type) return node.props;
  return propsOf(node.props?.children, type);
}

function documentsFilter() {
  return dialect.sqlToQuery(h.where[0] as SQL);
}

function dialogProps(tree: unknown) {
  return propsOf(tree, h.uploadDialog) as { year: number; actions: { create: (data: unknown) => unknown } };
}

describe("AdminDocumentsPage event scope (playa-0i3qp.11.14)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.requireFeature.mockReset().mockResolvedValue(undefined);
    h.where = [];
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // A clock year that matches no scope below: any clock read would show up in an assertion.
    vi.setSystemTime(new Date("2041-03-01T00:00:00Z"));
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("asks for an event when two events share the year, and reads no documents", async () => {
    const scope = { kind: "event_required", year: 2030, candidates: [{ id: "burn" }, { id: "regional" }] };
    h.getRequestEventScope.mockResolvedValue(scope);

    const tree = await AdminDocumentsPage();

    expect(h.getRequestEventScope).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1" }), "manage");
    expect(propsOf(tree, h.scopeUnavailable)).toMatchObject({ scope, action: "/admin/documents" });
    expect(h.where).toHaveLength(0);
    expect(propsOf(tree, h.uploadDialog)).toBeUndefined();
  });

  it.each([
    ["burn", 2030],
    ["regional", 2030],
  ])("lists, uploads and creates in the selected same-year event %s", async (eventId, year) => {
    h.getRequestEventScope.mockResolvedValue({ kind: "event", event: { id: eventId }, year });

    const tree = await AdminDocumentsPage();

    const { sql, params } = documentsFilter();
    expect(sql).toMatch(/"event_id" = \$\d+/);
    expect(sql).not.toMatch(/"year"/);
    expect(params).toContain(eventId);
    const dialog = dialogProps(tree);
    expect(dialog.year).toBe(year);
    dialog.actions.create({ name: "Waiver" });
    expect(h.createDocument).toHaveBeenCalledWith(eventId, { name: "Waiver" });
  });

  it("404s an implicitly resolved event with document management off, before reading documents", async () => {
    // The year's only event, resolved with no selection made; it disables DocumentManagement.
    h.getRequestEventScope.mockResolvedValue({ kind: "event", event: { id: "solo" }, year: 2030 });
    const notFound = new Error("NEXT_NOT_FOUND");
    h.requireFeature.mockRejectedValue(notFound);

    await expect(AdminDocumentsPage()).rejects.toBe(notFound);

    expect(h.requireFeature).toHaveBeenCalledWith("DocumentManagement", "org-1", "solo");
    expect(h.where).toHaveLength(0);
    expect(h.uploadDialog).not.toHaveBeenCalled();
  });

  it("guards the annual scope with the org's own features", async () => {
    h.getRequestEventScope.mockResolvedValue({ kind: "annual", year: 2030 });

    await AdminDocumentsPage();

    expect(h.requireFeature).toHaveBeenCalledWith("DocumentManagement", "org-1", null);
  });

  it("uses the annual scope's year, not the clock, when the year has no event", async () => {
    h.getRequestEventScope.mockResolvedValue({ kind: "annual", year: 2030 });

    const tree = await AdminDocumentsPage();

    const { sql, params } = documentsFilter();
    expect(sql).toMatch(/"year" = \$\d+ and "documents"\."event_id" is null/);
    expect(params).toContain(2030);
    const dialog = dialogProps(tree);
    expect(dialog.year).toBe(2030);
    dialog.actions.create({ name: "Guide" });
    expect(h.createDocument).toHaveBeenCalledWith("annual:2030", { name: "Guide" });
  });
});
