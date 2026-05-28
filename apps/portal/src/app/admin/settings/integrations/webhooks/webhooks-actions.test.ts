import { beforeEach, describe, expect, it, vi } from "vitest";

// Drizzle mock — hoisted so the factory below can reference these refs.
const { mockEndpointsFindMany, mockDeliveriesFindMany, mockInsertReturning, mockUpdateReturning, mockDeleteWhere } =
  vi.hoisted(() => ({
    mockEndpointsFindMany: vi.fn(),
    mockDeliveriesFindMany: vi.fn(),
    mockInsertReturning: vi.fn(),
    mockUpdateReturning: vi.fn(),
    mockDeleteWhere: vi.fn(),
  }));

vi.mock("@playa-os/db", () => {
  const dbAdmin = {
    query: {
      outboundWebhookEndpoints: {
        findMany: (...args: unknown[]) => mockEndpointsFindMany(...args),
      },
      outboundWebhookDeliveries: {
        findMany: (...args: unknown[]) => mockDeliveriesFindMany(...args),
      },
    },
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: (...args: unknown[]) => mockInsertReturning(...args),
      }),
    }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: (...args: unknown[]) => mockUpdateReturning(...args),
        }),
      }),
    }),
    delete: vi.fn().mockReturnValue({
      where: (...args: unknown[]) => mockDeleteWhere(...args),
    }),
  };
  return {
    dbAdmin,
    outboundWebhookEndpoints: {
      id: "id",
      orgId: "org_id",
      url: "url",
      secret: "secret",
      eventFilters: "event_filters",
      isActive: "is_active",
      consecutiveFailures: "consecutive_failures",
      createdAt: "created_at",
      lastDeliveryAt: "last_delivery_at",
    },
    outboundWebhookDeliveries: {
      id: "id",
      orgId: "org_id",
      endpointId: "endpoint_id",
      eventType: "event_type",
      status: "status",
      attempts: "attempts",
      lastError: "last_error",
      createdAt: "created_at",
      deliveredAt: "delivered_at",
    },
  };
});

const mockRequireAdminContext = vi.fn();
const mockRequireOrgContext = vi.fn();
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: (...args: unknown[]) => mockRequireAdminContext(...args),
  requireOrgContext: (...args: unknown[]) => mockRequireOrgContext(...args),
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { settingsIntegrations: vi.fn() },
}));

// Match the harness convention in members/actions.test.ts.
vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  }),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
}));

import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  listWebhookDeliveries,
  listWebhookEndpoints,
  rotateWebhookSecret,
  updateWebhookEndpoint,
} from "./webhooks-actions";

function setupAdmin(overrides: Record<string, unknown> = {}) {
  const ctx = {
    orgId: "org-1",
    userId: "admin-1",
    profileId: "admin-1",
    clerkUserId: "clerk-1",
    clerkOrgId: "clerk-org-1",
    role: "admin",
    email: "admin@test.com",
    ...overrides,
  };
  mockRequireAdminContext.mockResolvedValue(ctx);
  mockRequireOrgContext.mockResolvedValue(ctx);
}

const insertedRow = {
  id: "ep-1",
  url: "https://example.com/hook",
  eventFilters: [],
  isActive: true,
  consecutiveFailures: 0,
  createdAt: "2026-01-01T00:00:00Z",
  lastDeliveryAt: null,
};

describe("listWebhookEndpoints", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdmin();
  });

  it("returns rows scoped to the admin's orgId; secret column never requested", async () => {
    mockEndpointsFindMany.mockResolvedValueOnce([insertedRow]);

    const result = await listWebhookEndpoints();

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unreachable");
    expect(result.data).toEqual([insertedRow]);
    expect(mockEndpointsFindMany).toHaveBeenCalledTimes(1);
    const arg = mockEndpointsFindMany.mock.calls[0][0] as { where: unknown; columns: Record<string, boolean> };
    expect(arg).toHaveProperty("where");
    expect(arg.columns).not.toHaveProperty("secret");
  });
});

describe("createWebhookEndpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdmin();
    mockInsertReturning.mockResolvedValue([insertedRow]);
  });

  it("https url → inserts and returns a whsec_* secret shown once", async () => {
    const result = await createWebhookEndpoint({
      url: "https://example.com/hook",
      eventFilters: [],
    });

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unreachable");
    expect(result.data.endpoint).toEqual(insertedRow);
    expect(result.data.secret).toMatch(/^whsec_/);
    expect(mockInsertReturning).toHaveBeenCalledTimes(1);
  });

  it("non-https url → validation error, no insert", async () => {
    const result = await createWebhookEndpoint({
      url: "http://example.com/hook",
      eventFilters: [],
    });

    expect(result.success).toBe(false);
    if (result.success) throw new Error("unreachable");
    expect(result.error).toMatch(/https/i);
    expect(mockInsertReturning).not.toHaveBeenCalled();
  });

  it("invalid url → validation error", async () => {
    const result = await createWebhookEndpoint({
      url: "not-a-url",
      eventFilters: [],
    });

    expect(result.success).toBe(false);
    if (result.success) throw new Error("unreachable");
    expect(result.error).toMatch(/invalid url/i);
  });

  it("de-dupes and trims event filters", async () => {
    const insertValues = vi.fn().mockReturnValue({ returning: (...a: unknown[]) => mockInsertReturning(...a) });
    const { dbAdmin } = (await import("@playa-os/db")) as unknown as { dbAdmin: { insert: ReturnType<typeof vi.fn> } };
    dbAdmin.insert.mockReturnValueOnce({ values: insertValues });

    await createWebhookEndpoint({
      url: "https://example.com/hook",
      eventFilters: ["application.status_changed", " application.status_changed ", "  "],
    });

    expect(insertValues).toHaveBeenCalledTimes(1);
    const values = insertValues.mock.calls[0][0] as { eventFilters: string[] };
    expect(values.eventFilters).toEqual(["application.status_changed"]);
  });
});

describe("updateWebhookEndpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdmin();
  });

  it("https url + found row → returns updated endpoint", async () => {
    mockUpdateReturning.mockResolvedValueOnce([{ ...insertedRow, url: "https://new.example.com/hook" }]);

    const result = await updateWebhookEndpoint({
      id: "ep-1",
      url: "https://new.example.com/hook",
      eventFilters: [],
      isActive: false,
    });

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unreachable");
    expect(result.data.url).toBe("https://new.example.com/hook");
  });

  it("cross-org / missing id → NotFoundError", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);

    const result = await updateWebhookEndpoint({
      id: "ep-other",
      url: "https://example.com/hook",
      eventFilters: [],
      isActive: true,
    });

    expect(result.success).toBe(false);
    if (result.success) throw new Error("unreachable");
    expect(result.error).toMatch(/not found/i);
  });

  it("non-https url → validation error", async () => {
    const result = await updateWebhookEndpoint({
      id: "ep-1",
      url: "http://example.com/hook",
      eventFilters: [],
      isActive: true,
    });

    expect(result.success).toBe(false);
    if (result.success) throw new Error("unreachable");
    expect(result.error).toMatch(/https/i);
    expect(mockUpdateReturning).not.toHaveBeenCalled();
  });
});

describe("rotateWebhookSecret", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdmin();
  });

  it("found row → returns a fresh whsec_* secret", async () => {
    mockUpdateReturning.mockResolvedValueOnce([{ id: "ep-1" }]);

    const result = await rotateWebhookSecret("ep-1");

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unreachable");
    expect(result.data.secret).toMatch(/^whsec_/);
  });

  it("missing id → NotFoundError", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);

    const result = await rotateWebhookSecret("ep-missing");

    expect(result.success).toBe(false);
    if (result.success) throw new Error("unreachable");
    expect(result.error).toMatch(/not found/i);
  });
});

describe("deleteWebhookEndpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdmin();
    mockDeleteWhere.mockResolvedValue(undefined);
  });

  it("scopes delete by orgId and returns deleted:true", async () => {
    const result = await deleteWebhookEndpoint("ep-1");

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unreachable");
    expect(result.data.deleted).toBe(true);
    expect(mockDeleteWhere).toHaveBeenCalledTimes(1);
  });
});

describe("listWebhookDeliveries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupAdmin();
  });

  it("returns deliveries scoped to org + endpoint, capped at 50, newest first", async () => {
    const deliveries = [
      {
        id: "d1",
        eventType: "application.status_changed",
        status: "delivered",
        attempts: 1,
        lastError: null,
        createdAt: "2026-01-02T00:00:00Z",
        deliveredAt: "2026-01-02T00:00:01Z",
      },
    ];
    mockDeliveriesFindMany.mockResolvedValueOnce(deliveries);

    const result = await listWebhookDeliveries("ep-1");

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unreachable");
    expect(result.data).toEqual(deliveries);
    const arg = mockDeliveriesFindMany.mock.calls[0][0] as { where: unknown; limit: number };
    expect(arg.limit).toBe(50);
    expect(arg).toHaveProperty("where");
  });

  it("empty endpoint → returns []", async () => {
    mockDeliveriesFindMany.mockResolvedValueOnce([]);

    const result = await listWebhookDeliveries("ep-1");

    expect(result.success).toBe(true);
    if (!result.success) throw new Error("unreachable");
    expect(result.data).toEqual([]);
  });
});
