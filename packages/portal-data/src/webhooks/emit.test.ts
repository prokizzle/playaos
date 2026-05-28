import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock chains for dbAdmin: select().from().where() and
// insert().values().onConflictDoNothing().returning().
const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockInsertValues = vi.hoisted(() => vi.fn());
const mockOnConflict = vi.hoisted(() => vi.fn());
const mockReturning = vi.hoisted(() => vi.fn());
const mockEnqueue = vi.hoisted(() => vi.fn());
const mockLogError = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({ from: () => ({ where: mockSelectWhere }) }),
    insert: () => ({ values: mockInsertValues }),
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  outboundWebhookEndpoints: { id: "id", orgId: "org_id", isActive: "is_active", eventFilters: "event_filters" },
  outboundWebhookDeliveries: { id: "id", endpointId: "endpoint_id", eventId: "event_id" },
}));

vi.mock("@playa-os/portal-infra/queue/producer", () => ({
  enqueue: mockEnqueue,
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: mockLogError,
}));

import { emitWebhookEvent } from "./emit";

describe("emitWebhookEvent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // insert().values().onConflictDoNothing().returning()
    mockInsertValues.mockReturnValue({ onConflictDoNothing: mockOnConflict });
    mockOnConflict.mockReturnValue({ returning: mockReturning });
    mockReturning.mockResolvedValue([{ id: "delivery-1" }]);
    mockEnqueue.mockResolvedValue({ msgId: 1 });
  });

  const baseArgs = {
    orgId: "org-1",
    eventType: "application.status_changed",
    eventId: "appl_app-1_approved_2026-05-27T00:00:00.000Z",
    payload: { applicationId: "app-1", status: "approved" },
  };

  it("does nothing when there are no active endpoints", async () => {
    mockSelectWhere.mockResolvedValue([]);
    await emitWebhookEvent(baseArgs);
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("matches endpoints with an empty eventFilters (all events)", async () => {
    mockSelectWhere.mockResolvedValue([{ id: "ep-all", eventFilters: [] }]);
    await emitWebhookEvent(baseArgs);
    expect(mockInsertValues).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
  });

  it("matches endpoints whose eventFilters include the eventType", async () => {
    mockSelectWhere.mockResolvedValue([
      { id: "ep-1", eventFilters: ["application.status_changed", "payment.received"] },
    ]);
    await emitWebhookEvent(baseArgs);
    expect(mockInsertValues).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
  });

  it("skips endpoints whose eventFilters do not include the eventType", async () => {
    mockSelectWhere.mockResolvedValue([{ id: "ep-other", eventFilters: ["payment.received"] }]);
    await emitWebhookEvent(baseArgs);
    expect(mockInsertValues).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("upserts a pending delivery and enqueues per matching endpoint", async () => {
    mockSelectWhere.mockResolvedValue([
      { id: "ep-1", eventFilters: [] },
      { id: "ep-2", eventFilters: ["application.status_changed"] },
    ]);
    await emitWebhookEvent(baseArgs);

    expect(mockInsertValues).toHaveBeenCalledTimes(2);
    const firstRow = mockInsertValues.mock.calls[0][0];
    expect(firstRow).toMatchObject({
      orgId: "org-1",
      endpointId: "ep-1",
      eventId: baseArgs.eventId,
      eventType: "application.status_changed",
      status: "pending",
      attempts: 0,
    });
    // payloadHash is a 64-char sha256 hex digest of the body.
    expect(firstRow.payloadHash).toMatch(/^[0-9a-f]{64}$/);

    expect(mockEnqueue).toHaveBeenCalledTimes(2);
    expect(mockEnqueue).toHaveBeenCalledWith(
      "outbound_webhook",
      expect.objectContaining({
        type: "outbound_webhook",
        deliveryId: "delivery-1",
        endpointId: "ep-1",
        orgId: "org-1",
        eventType: "application.status_changed",
        eventId: baseArgs.eventId,
        retryCount: 0,
      }),
    );
    // body is the serialized event JSON string.
    const enqueued = mockEnqueue.mock.calls[0][1];
    expect(typeof enqueued.body).toBe("string");
    expect(JSON.parse(enqueued.body)).toMatchObject({
      event: "application.status_changed",
      eventId: baseArgs.eventId,
      orgId: "org-1",
      data: { applicationId: "app-1", status: "approved" },
    });
  });

  it("does not enqueue when the delivery already exists (idempotent skip)", async () => {
    mockSelectWhere.mockResolvedValue([{ id: "ep-1", eventFilters: [] }]);
    // onConflictDoNothing returned no row => existing delivery.
    mockReturning.mockResolvedValue([]);
    await emitWebhookEvent(baseArgs);
    expect(mockInsertValues).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("isolates a per-endpoint enqueue failure and still enqueues the rest", async () => {
    mockSelectWhere.mockResolvedValue([
      { id: "ep-1", eventFilters: [] },
      { id: "ep-2", eventFilters: [] },
    ]);
    mockReturning.mockResolvedValueOnce([{ id: "delivery-1" }]).mockResolvedValueOnce([{ id: "delivery-2" }]);
    // First endpoint's enqueue throws; the loop must continue to the second.
    mockEnqueue.mockRejectedValueOnce(new Error("queue down")).mockResolvedValueOnce({ msgId: 2 });

    await expect(emitWebhookEvent(baseArgs)).resolves.toBeUndefined();

    // Both deliveries were inserted (pending rows remain for recovery).
    expect(mockInsertValues).toHaveBeenCalledTimes(2);
    // Both endpoints were attempted; the failure did not abort the loop.
    expect(mockEnqueue).toHaveBeenCalledTimes(2);
    expect(mockLogError).toHaveBeenCalledTimes(1);
    expect(mockLogError.mock.calls[0][1]).toMatchObject({
      action: "webhooks.emit.enqueue",
      extra: { endpointId: "ep-1", deliveryId: "delivery-1" },
    });
  });
});
