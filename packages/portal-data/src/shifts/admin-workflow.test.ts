import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  shift: vi.fn(),
  profile: vi.fn(),
  shelter: vi.fn(),
  org: vi.fn(),
  select: vi.fn(),
  where: vi.fn(),
  values: vi.fn(),
  returning: vi.fn(),
  email: vi.fn(),
  push: vi.fn(),
  active: vi.fn(),
  props: vi.fn(),
  update: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => {
  const db = {
    query: {
      shifts: { findFirst: m.shift },
      profiles: { findFirst: m.profile },
      shelters: { findFirst: m.shelter },
      organizations: { findFirst: m.org },
    },
    select: m.select,
    insert: () => ({ values: m.values }),
    update: m.update,
  };
  return { dbAdmin: { ...db, transaction: async (fn: (tx: unknown) => unknown) => fn(db) } };
});
vi.mock("../email/client", () => ({ sendBulkEmails: m.email }));
vi.mock("../email/email-content", () => ({ getEmailSendProps: m.props }));
vi.mock("../email/templates/shift-assignment-notification", () => ({ ShiftAssignmentNotificationEmail: () => null }));
vi.mock("../notifications/push", () => ({ sendPush: m.push }));
vi.mock("../queries/active-year", () => ({ getActiveYear: m.active }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
const { runShiftAdminWorkflow } = await import("./admin-workflow");
beforeEach(() => {
  vi.resetAllMocks();
  m.shift.mockResolvedValue({ id: "shift", shiftDate: "2030-08-28" });
  m.profile.mockResolvedValue({ id: "member" });
  m.shelter.mockResolvedValue({ id: "shelter" });
  m.values.mockReturnValue({ onConflictDoNothing: () => ({ returning: m.returning }) });
  m.returning.mockResolvedValue([{ userId: "member" }]);
  const chain = { from: () => chain, innerJoin: () => chain, where: m.where };
  m.select.mockReturnValue(chain);
  m.where.mockResolvedValue([]);
  m.org.mockResolvedValue(undefined);
  m.update.mockReturnValue({ set: () => ({ where: vi.fn().mockResolvedValue(undefined) }) });
});
it("rejects missing shift before writes", async () => {
  m.shift.mockResolvedValue(undefined);
  await expect(
    runShiftAdminWorkflow("org", "actor", { action: "assign_member", shiftId: "foreign", memberId: "member" }),
  ).rejects.toMatchObject({ code: "not_found" });
  expect(m.values).not.toHaveBeenCalled();
});
it("enforces attendance before insertion", async () => {
  m.where.mockResolvedValue([{ userId: "member", arrivalDate: "2030-08-29", departureDate: "2030-09-01" }]);
  await expect(
    runShiftAdminWorkflow("org", "actor", { action: "assign_member", shiftId: "shift", memberId: "member" }),
  ).rejects.toMatchObject({ code: "validation" });
  expect(m.values).not.toHaveBeenCalled();
});
it("records force override and actor, preserving success after notification failure", async () => {
  m.org.mockRejectedValue(new Error("mail unavailable"));
  await expect(
    runShiftAdminWorkflow("org", "actor", {
      action: "assign_member",
      shiftId: "shift",
      memberId: "member",
      forceAssign: true,
    }),
  ).resolves.toEqual({ assignedCount: 1, skippedCount: 0 });
  expect(m.values).toHaveBeenCalledWith([
    {
      orgId: "org",
      shiftId: "shift",
      userId: "member",
      signedUpByUserId: "actor",
      status: "confirmed",
      forceAssigned: true,
    },
  ]);
});
it("force does not bypass member lookup", async () => {
  m.profile.mockResolvedValue(undefined);
  await expect(
    runShiftAdminWorkflow("org", "actor", {
      action: "assign_member",
      shiftId: "shift",
      memberId: "foreign",
      forceAssign: true,
    }),
  ).rejects.toMatchObject({ code: "not_found" });
});
it("duplicate does not send again", async () => {
  m.returning.mockResolvedValue([]);
  await expect(
    runShiftAdminWorkflow("org", "actor", {
      action: "assign_member",
      shiftId: "shift",
      memberId: "member",
      forceAssign: true,
    }),
  ).rejects.toMatchObject({ code: "conflict" });
  expect(m.email).not.toHaveBeenCalled();
});
it("requires active data year for publish", async () => {
  m.active.mockResolvedValue(null);
  await expect(runShiftAdminWorkflow("org", "actor", { action: "publish" })).rejects.toMatchObject({
    code: "conflict",
  });
  expect(m.update).not.toHaveBeenCalled();
});
it("publishes ICS and reports delivery failure", async () => {
  m.active.mockResolvedValue({ year: 2030 });
  m.org.mockResolvedValue({ id: "org", slug: "waffles", name: "Waffles" });
  m.where.mockResolvedValue([
    {
      shiftId: "shift",
      shiftDate: "2030-08-28",
      startTime: "09:00",
      endTime: "11:00",
      typeName: "Waffle",
      memberId: "member",
      email: "m@example.com",
      name: "Member",
      role: "volunteer",
    },
  ]);
  m.props.mockResolvedValue({ subject: "Assignments", baseContent: {}, templateContent: {} });
  m.email.mockRejectedValue(new Error("provider unavailable"));
  await expect(runShiftAdminWorkflow("org", "actor", { action: "publish" })).resolves.toEqual({
    notificationsSent: 0,
    notificationsFailed: 1,
    totalMembers: 1,
  });
  expect(m.email).toHaveBeenCalledWith(
    [expect.objectContaining({ attachments: [expect.objectContaining({ filename: "shifts.ics" })] })],
    "shift_assignment_notification",
    "org",
  );
});
