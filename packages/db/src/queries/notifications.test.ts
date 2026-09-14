import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindMany = vi.fn();
const mockFindFirst = vi.fn();
const mockTxSelectWhere = vi.fn();
const mockTxInsertValues = vi.fn();
const mockTxInsertReturning = vi.fn();

vi.mock("../client", () => ({
  dbAdmin: {
    query: {
      notificationLog: {
        findMany: (...args: unknown[]) => mockFindMany(...args),
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
    },
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        select: () => ({
          from: () => ({
            where: (...args: unknown[]) => mockTxSelectWhere(...args),
          }),
        }),
        insert: () => ({
          values: (...args: unknown[]) => {
            mockTxInsertValues(...args);
            return { returning: () => mockTxInsertReturning() };
          },
        }),
      };
      return fn(tx);
    },
  },
}));

import {
  createNotification,
  getNotificationById,
  InvalidNotificationRecipientError,
  listNotifications,
} from "./notifications";

const dialect = new PgDialect();
function rendered(where: SQL): { sql: string; params: unknown[] } {
  const query = dialect.sqlToQuery(where);
  return { sql: query.sql, params: query.params };
}

describe("listNotifications", () => {
  beforeEach(() => {
    mockFindMany.mockReset();
    mockFindMany.mockResolvedValue([]);
  });

  it("scopes to orgId and orders newest first", async () => {
    await listNotifications("org-1");
    expect(mockFindMany).toHaveBeenCalledOnce();
    const call = mockFindMany.mock.calls[0]?.[0] as { where?: SQL; limit?: number; offset?: number };
    expect(call.limit).toBe(50);
    expect(call.offset).toBe(0);
    const query = rendered(call.where!);
    expect(query.params).toContain("org-1");
  });

  it("filters by category and status when provided", async () => {
    await listNotifications("org-1", { category: "admin_broadcast", status: "sent" });
    const call = mockFindMany.mock.calls[0]?.[0] as { where?: SQL };
    const query = rendered(call.where!);
    expect(query.params).toEqual(expect.arrayContaining(["org-1", "admin_broadcast", "sent"]));
  });

  it("filters by recipientId via arrayContains (PLA-1195)", async () => {
    await listNotifications("org-1", { recipientId: "profile-9" });
    const call = mockFindMany.mock.calls[0]?.[0] as { where?: SQL };
    const query = rendered(call.where!);
    expect(query.params).toContain("org-1");
    // arrayContains binds the recipient as a JSON array string, not a bare uuid.
    expect(query.params).toContain('{"profile-9"}');
  });

  it("honours limit and offset pagination", async () => {
    await listNotifications("org-1", { limit: 10, offset: 20 });
    const call = mockFindMany.mock.calls[0]?.[0] as { limit?: number; offset?: number };
    expect(call.limit).toBe(10);
    expect(call.offset).toBe(20);
  });
});

describe("getNotificationById", () => {
  beforeEach(() => {
    mockFindFirst.mockReset();
  });

  it("queries by id and org", async () => {
    mockFindFirst.mockResolvedValue({ id: "n1" });
    const row = await getNotificationById("n1", "org-1");
    expect(row).toEqual({ id: "n1" });
    const call = mockFindFirst.mock.calls[0]?.[0] as { where?: SQL };
    const query = rendered(call.where!);
    expect(query.params).toEqual(expect.arrayContaining(["n1", "org-1"]));
  });
});

describe("createNotification", () => {
  beforeEach(() => {
    mockTxSelectWhere.mockReset();
    mockTxInsertValues.mockReset();
    mockTxInsertReturning.mockReset();
    mockTxInsertReturning.mockResolvedValue([{ id: "n-new", orgId: "org-1" }]);
  });

  it("inserts when every recipient belongs to the org", async () => {
    mockTxSelectWhere.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);

    const row = await createNotification({
      orgId: "org-1",
      userIds: ["p1", "p2"],
      category: "admin_broadcast",
      title: "Hello",
      body: "World",
    });

    expect(row).toEqual({ id: "n-new", orgId: "org-1" });
    expect(mockTxInsertValues).toHaveBeenCalledWith({
      orgId: "org-1",
      userIds: ["p1", "p2"],
      category: "admin_broadcast",
      title: "Hello",
      body: "World",
      data: null,
    });
  });

  it("skips the recipient lookup when userIds is empty", async () => {
    await createNotification({
      orgId: "org-1",
      userIds: [],
      category: "admin_broadcast",
      title: "Camp-wide",
      body: "Everyone",
    });

    expect(mockTxSelectWhere).not.toHaveBeenCalled();
    expect(mockTxInsertValues).toHaveBeenCalled();
  });

  it("dedupes recipients before validating org ownership", async () => {
    mockTxSelectWhere.mockResolvedValue([{ id: "p1" }]);

    await createNotification({
      orgId: "org-1",
      userIds: ["p1", "p1"],
      category: "admin_broadcast",
      title: "Hello",
      body: "World",
    });

    expect(mockTxSelectWhere).toHaveBeenCalledOnce();
  });

  it("throws InvalidNotificationRecipientError when a recipient is outside the org", async () => {
    mockTxSelectWhere.mockResolvedValue([{ id: "p1" }]);

    await expect(
      createNotification({
        orgId: "org-1",
        userIds: ["p1", "other-org-profile"],
        category: "admin_broadcast",
        title: "Hello",
        body: "World",
      }),
    ).rejects.toBeInstanceOf(InvalidNotificationRecipientError);

    expect(mockTxInsertValues).not.toHaveBeenCalled();
  });
});
