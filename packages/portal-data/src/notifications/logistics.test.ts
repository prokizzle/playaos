import { adminNotificationPayloadSchema } from "@playa-os/queue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  enqueue: vi.fn(),
  isQueueEnabled: vi.fn(),
  findMany: vi.fn(),
  sendPush: vi.fn(),
}));

vi.mock("@playa-os/queue", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/queue")>("@playa-os/queue")),
  enqueue: mocks.enqueue,
  isQueueEnabled: mocks.isQueueEnabled,
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { query: { profiles: { findMany: mocks.findMany } } } }));
vi.mock("./push", () => ({ sendPush: mocks.sendPush }));

import { notifyAdminsOfMemberChange } from "./logistics";

const ORG = "11111111-1111-4111-8111-111111111111";
const EVENT = "22222222-2222-4222-8222-222222222222";
const change = {
  memberName: "Ada",
  memberId: "33333333-3333-4333-8333-333333333333",
  changeType: "Shelter",
  changeDetails: ["Tent → RV"],
  orgId: ORG,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.enqueue.mockResolvedValue(undefined);
  mocks.sendPush.mockResolvedValue(undefined);
});

describe("notifyAdminsOfMemberChange (playa-0i3qp.11.4.10)", () => {
  it("queues the change with its event, as a valid admin_notification payload", () => {
    mocks.isQueueEnabled.mockReturnValue(true);

    notifyAdminsOfMemberChange({ ...change, eventId: EVENT });

    const [queue, payload] = mocks.enqueue.mock.calls[0] ?? [];
    expect(queue).toBe("admin_notification");
    expect(payload).toMatchObject({ type: "admin_notification", orgId: ORG, eventId: EVENT });
    expect(adminNotificationPayloadSchema.safeParse(payload).success).toBe(true);
  });

  it("queues an org-wide change without an eventId", () => {
    mocks.isQueueEnabled.mockReturnValue(true);

    notifyAdminsOfMemberChange(change);

    expect(mocks.enqueue.mock.calls[0]?.[1]).not.toHaveProperty("eventId");
  });

  it("names the event in the direct push's data", async () => {
    mocks.isQueueEnabled.mockReturnValue(false);
    mocks.findMany.mockResolvedValue([{ id: "admin-1", adminNotificationPrefs: { logistics: true } }]);

    notifyAdminsOfMemberChange({ ...change, eventId: EVENT });

    await vi.waitFor(() => expect(mocks.sendPush).toHaveBeenCalled());
    expect(mocks.sendPush).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: ["admin-1"], orgId: ORG, data: { eventId: EVENT } }),
    );
  });

  it("sends the direct push with no data when the change is org-wide", async () => {
    mocks.isQueueEnabled.mockReturnValue(false);
    mocks.findMany.mockResolvedValue([{ id: "admin-1", adminNotificationPrefs: { logistics: true } }]);

    notifyAdminsOfMemberChange(change);

    await vi.waitFor(() => expect(mocks.sendPush).toHaveBeenCalled());
    expect(mocks.sendPush.mock.calls[0]?.[0]).not.toHaveProperty("data");
  });
});
